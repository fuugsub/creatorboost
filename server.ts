import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { db } from './src/db/index.ts';
import {
  campaignProgress,
  videoAnalytics,
  youtubeVideos,
} from './src/db/schema.ts';
import {
  createGrowthCampaign,
  deleteGrowthCampaign,
  getActiveUserChannel,
  getApiQuotaSummary,
  getCachedAudienceSnapshot,
  getCachedVideoAnalytics,
  getChannelAnalyticsRange,
  getOrCreateUser,
  getUserByUid,
  getUserWorkspaceData,
  saveVideoAnalysis,
  switchActiveChannel,
  updateChannelSyncFrequency,
  updateGrowthCampaignStatus,
  upsertYoutubeChannelHandle,
} from './src/db/users.ts';
import {
  extractYouTubeVideoId,
  fetchYouTubeVideoMetadata,
  generateVideoGrowthStrategy,
} from './src/server/ai-growth.ts';
import { signOAuthState, verifyOAuthState } from './src/server/crypto.ts';
import {
  computeDateRange,
  disconnectChannelAndRevoke,
  exchangeCodeForYouTubeTokens,
  fetchAudienceIntelligence,
  fetchOwnedVideoPerformanceReport,
  getValidAccessToken,
  importOwnedChannelsFromOAuth,
  YOUTUBE_OAUTH_SCOPES,
  YouTubeApiError,
} from './src/server/youtube-service.ts';
import {
  runManualChannelSync,
  startBackgroundSyncScheduler,
} from './src/server/sync-scheduler.ts';
import { stage3Router } from './src/server/stage3-routes.ts';
import { stage4Router } from './src/server/stage4-routes.ts';
import { stage4PublicRouter } from './src/server/stage4-public-routes.ts';
import { startStage4AutomationWorker } from './src/server/stage4-worker.ts';
import { stage5Router } from './src/server/stage5-routes.ts';
import { startStage5RenderWorker } from './src/server/stage5-worker.ts';
import { getFfmpegCapabilities } from './src/server/stage5-ffmpeg.ts';
import { stage6Router } from './src/server/stage6-routes.ts';
import {
  registerStage6ReportHooks,
  startStage6BackgroundWorker,
} from './src/server/stage6-worker.ts';
import {
  generateDailyGrowthReport,
  generateWeeklyGrowthReport,
} from './src/server/stage6-reports.ts';
import { stage9Router } from './src/server/stage9-routes.ts';
import { startStage9BrowserWorker } from './src/server/stage9-worker.ts';
import { stage10Router, stage10StripeWebhookHandler } from './src/server/stage10-routes.ts';
import { stage11Router } from './src/server/stage11-routes.ts';
import { stage12Router } from './src/server/stage12-routes.ts';
import { generateAdvancedVideoAnalysis } from './src/server/growth-engine.ts';
import {
  listUserAgentConfigs,
  listUserAiProviders,
  saveAnalysisReportAndScore,
} from './src/db/stage3.ts';
import type {
  VideoGrowthStrategy,
  VideoPerformanceReport,
} from './src/types/creatorboost.ts';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.set('trust proxy', 1);
// Stage 10: Stripe Connect webhook MUST receive raw body bytes for HMAC signature verification
app.post(
  '/api/stage10/webhooks/stripe',
  express.raw({ type: 'application/json', limit: '2mb' }),
  stage10StripeWebhookHandler
);
app.use(express.json({ limit: '1mb' }));

// Security headers (iframe-safe for AI Studio preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const analyzeVideoSchema = z.object({
  videoUrl: z.string().trim().min(5, 'Please enter a valid YouTube video URL.'),
  niche: z.string().trim().max(180).optional(),
  goal: z.string().trim().max(180).optional(),
  nicheTemplateSlug: z.string().trim().max(80).optional(),
  userTranscript: z.string().trim().max(16000).optional(),
  uploadedVideoMeta: z
    .object({
      fileName: z.string().trim().max(180),
      fileSizeMb: z.number().min(0).max(50000).optional(),
      durationSec: z.number().min(0).max(86400).optional(),
    })
    .nullable()
    .optional(),
});

const createCampaignSchema = z.object({
  channelDbId: z.number().int().positive().nullable().optional(),
  youtubeVideoId: z.string().trim().max(32).optional().default(''),
  name: z.string().trim().min(2).max(120),
  videoUrl: z.string().trim().max(300).optional().default(''),
  videoTitle: z.string().trim().max(180).optional().default(''),
  strategyMode: z.enum(['organic', 'hybrid_paid']),
  baselineSubscribers: z.number().int().min(0).max(500000000).optional().default(0),
  subscriberTarget: z.number().int().min(10).max(10000000),
  durationDays: z.number().int().min(7).max(365),
  targetAudience: z.string().trim().min(2).max(240),
  regions: z.array(z.string().trim().min(2).max(60)).min(1).max(15),
  adBudgetUsd: z.number().int().min(0).max(500000),
  currency: z.enum(['GBP', 'USD']).optional().default('GBP'),
  complianceVerified: z.literal(true),
});

const updateCampaignStatusSchema = z.object({
  status: z.enum(['active', 'draft', 'paused', 'archived', 'completed']),
});

const connectHandleSchema = z.object({
  channelInput: z.string().trim().min(2).max(180),
});

const syncScheduleSchema = z.object({
  syncFrequency: z.enum(['daily', 'every_12h', 'every_6h', 'manual']),
});

function getAppBaseUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  return `http://localhost:${PORT}`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function serializeChannel(ch: {
  id: number;
  connectionId: number | null;
  channelId: string;
  channelTitle: string;
  channelHandle: string;
  description: string;
  thumbnailUrl: string;
  bannerUrl: string;
  channelUrl: string;
  uploadsPlaylistId: string;
  publishedAt: string;
  connectionStatus: string;
  hiddenSubscriberCount: boolean;
  subscriberCount: number;
  totalViews: number;
  videoCount: number;
  isActive: boolean;
  syncFrequency: string;
  nextSyncAt: Date | null;
  lastSyncedAt: Date | null;
  connectionEmail?: string;
  connectionError?: string;
}) {
  return {
    id: ch.id,
    connectionId: ch.connectionId,
    channelId: ch.channelId,
    channelTitle: ch.channelTitle,
    channelHandle: ch.channelHandle,
    description: ch.description,
    thumbnailUrl: ch.thumbnailUrl,
    bannerUrl: ch.bannerUrl,
    channelUrl:
      ch.channelUrl ||
      (ch.channelId ? `https://www.youtube.com/channel/${ch.channelId}` : ''),
    uploadsPlaylistId: ch.uploadsPlaylistId,
    publishedAt: ch.publishedAt,
    connectionStatus: ch.connectionStatus,
    hiddenSubscriberCount: ch.hiddenSubscriberCount,
    subscriberCount: ch.subscriberCount,
    totalViews: ch.totalViews,
    videoCount: ch.videoCount,
    isActive: ch.isActive,
    syncFrequency: ch.syncFrequency,
    nextSyncAt: ch.nextSyncAt ? ch.nextSyncAt.toISOString() : null,
    lastSyncedAt: ch.lastSyncedAt ? ch.lastSyncedAt.toISOString() : null,
    connectionEmail: ch.connectionEmail || '',
    connectionError: ch.connectionError || '',
  };
}

function serializeCampaignRow(
  row: {
    id: number;
    channelDbId: number | null;
    youtubeVideoId: string;
    name: string;
    videoUrl: string;
    videoTitle: string;
    strategyMode: string;
    baselineSubscribers: number;
    currentSubscribers: number;
    videoAttributedSubs: number;
    subscriberTarget: number;
    durationDays: number;
    targetAudience: string;
    regionsJson: string;
    adBudgetUsd: number;
    currency: string;
    status: string;
    complianceVerified: boolean;
    archivedAt: Date | null;
    createdAt: Date;
  },
  progressLogs: Array<{
    recordedDate: string;
    channelSubscribers: number;
    channelNetDelta: number;
    videoAttributedSubs: number;
  }> = []
) {
  let regions: string[] = ['United Kingdom'];
  try {
    const parsed = JSON.parse(row.regionsJson);
    if (Array.isArray(parsed)) regions = parsed.map(String);
  } catch {
    // keep default
  }

  return {
    id: row.id,
    channelDbId: row.channelDbId,
    youtubeVideoId: row.youtubeVideoId,
    name: row.name,
    videoUrl: row.videoUrl,
    videoTitle: row.videoTitle,
    strategyMode: row.strategyMode === 'hybrid_paid' ? 'hybrid_paid' : 'organic',
    baselineSubscribers: row.baselineSubscribers,
    currentSubscribers: row.currentSubscribers,
    videoAttributedSubs: row.videoAttributedSubs,
    subscriberTarget: row.subscriberTarget,
    durationDays: row.durationDays,
    targetAudience: row.targetAudience,
    regions,
    adBudgetUsd: row.adBudgetUsd,
    currency: row.currency === 'USD' ? 'USD' : 'GBP',
    status: row.status as 'active' | 'draft' | 'paused' | 'archived' | 'completed',
    complianceVerified: row.complianceVerified,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    progressLogs,
  };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'CreatorBoost AI',
    stage: 12,
    config: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      database: Boolean(process.env.SQL_HOST && process.env.SQL_DB_NAME),
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      youtubeOAuth: Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET),
    },
  });
});

// Mount Stage 3 AI Subscriber Growth Engine APIs
app.use('/api/stage3', stage3Router);

// Mount Stage 4 Automatic Video Promotion & Subscriber Acquisition APIs
app.use('/api/stage4', stage4Router);

// Mount Stage 5 AI Video Studio, Shorts, Editor & Thumbnail Studio APIs
// Allow up to 16MB JSON payload for high-res 1280x720 / 2560x1440 Canvas PNG exports
app.use('/api/stage5', express.json({ limit: '16mb' }), stage5Router);

// Mount Stage 6 Fully Autonomous AI Growth Agents APIs
app.use('/api/stage6', stage6Router);

// Mount Stage 9 AI Browser Agent & Computer Automation APIs
app.use('/api/stage9', stage9Router);

// Mount Stage 10 Digital Creator Marketplace APIs
app.use('/api/stage10', stage10Router);

// Mount Stage 11 Android, iPhone & PWA Mobile Companion APIs
app.use('/api/stage11', stage11Router);

// Mount Stage 12 Fully Automated AI Content Factory APIs
app.use('/api/stage12', stage12Router);

// Server integration status + own API quota telemetry. Authenticated only:
// it reveals which server credentials are configured, and quota figures are
// scoped to the signed-in account (never global totals).
app.get('/api/integrations/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const appUrl = getAppBaseUrl();
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const quotaSummary = await getApiQuotaSummary(dbUser.id);
    const clientIdConfigured = Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID?.trim());
    const clientSecretConfigured = Boolean(process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim());

    return res.json({
      appUrl,
      youtubeOAuthCallbackUrl: `${appUrl}/api/youtube/oauth/callback`,
      providers: {
        gemini: {
          configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
          model: 'gemini-4-hydrogen',
        },
        youtubeDataApi: {
          configured: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
        },
        youtubeOAuth: {
          configured: clientIdConfigured && clientSecretConfigured,
          clientIdConfigured,
          clientSecretConfigured,
        },
        youtubeAnalyticsApi: {
          ready: clientIdConfigured && clientSecretConfigured,
          requiresOAuth: true,
        },
        tokenEncryption: {
          configured: (process.env.TOKEN_ENCRYPTION_KEY?.trim().length ?? 0) >= 16,
        },
        nineRouter: {
          configured: Boolean(process.env.NINEROUTER_API_KEY?.trim()),
        },
        ollama: {
          configured: Boolean(process.env.OLLAMA_BASE_URL?.trim()),
        },
        stripe: {
          configured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
          stage: 'Stage 10 Live (Test Mode)',
        },
        ffmpeg: {
          configured: (await getFfmpegCapabilities()).ffmpegAvailable,
          stage: 'Stage 5 Live',
        },
      },
      quotaSummary,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load integration status.' });
  }
});

// Genuine live Test Connection check (never returns fake success!)
app.post('/api/integrations/test-connection', requireAuth, async (req: AuthRequest, res) => {
  const checks: Array<{
    name: string;
    ok: boolean;
    message: string;
  }> = [];

  // 1. Check active OAuth YouTube connection if signed in
  let testedOAuth = false;
  if (req.user) {
    try {
      const dbUser = await getOrCreateUser(
        req.user.uid,
        req.user.email || 'creator@unknown.local',
        req.user.name || '',
        req.user.picture || ''
      );
      const activeChannel = await getActiveUserChannel(dbUser.id);
      if (activeChannel?.connectionId) {
        testedOAuth = true;
        const accessToken = await getValidAccessToken(
          activeChannel.connectionId,
          dbUser.id
        );
        const testUrl =
          'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true';
        const ytRes = await fetch(testUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(10000),
        });
        if (ytRes.ok) {
          checks.push({
            name: 'YouTube OAuth & Data API v3',
            ok: true,
            message: `Verified live OAuth token for channel "${activeChannel.channelTitle}".`,
          });
        } else {
          checks.push({
            name: 'YouTube OAuth & Data API v3',
            ok: false,
            message: `Google returned HTTP ${ytRes.status}. Reconnect your YouTube account or verify API permissions.`,
          });
        }
      }
    } catch (err) {
      checks.push({
        name: 'YouTube OAuth & Data API v3',
        ok: false,
        message:
          'Unable to verify the active YouTube OAuth connection. Reconnect your YouTube account and try again.',
      });
    }
  }

  // 2. Check server YOUTUBE_API_KEY if configured
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (apiKey) {
    try {
      const u = new URL('https://www.googleapis.com/youtube/v3/videos');
      u.searchParams.set('part', 'snippet');
      u.searchParams.set('id', 'M7lc1UVf-VE');
      u.searchParams.set('key', apiKey);
      const r = await fetch(u.toString(), { signal: AbortSignal.timeout(9000) });
      if (r.ok) {
        checks.push({
          name: 'YouTube Data API v3 Key',
          ok: true,
          message: 'Verified live response from googleapis.com/youtube/v3/videos.',
        });
      } else {
        const body = await r.text().catch(() => '');
        checks.push({
          name: 'YouTube Data API v3 Key',
          ok: false,
          message: body.includes('quotaExceeded')
            ? 'API quota exceeded for YOUTUBE_API_KEY.'
            : `Invalid API credentials or disabled YouTube Data API v3 (HTTP ${r.status}).`,
        });
      }
    } catch {
      checks.push({
        name: 'YouTube Data API v3 Key',
        ok: false,
        message: 'Internet connection failure while testing googleapis.com.',
      });
    }
  } else if (!testedOAuth) {
    checks.push({
      name: 'YouTube Data API v3 Key',
      ok: false,
      message:
        'Neither an active YouTube OAuth connection nor a server YOUTUBE_API_KEY is configured yet.',
    });
  }

  // 3. Check Google OAuth server env configuration
  const hasOAuthEnv = Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
  );
  checks.push({
    name: 'Google OAuth 2.0 Credentials',
    ok: hasOAuthEnv,
    message: hasOAuthEnv
      ? 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are present on the server.'
      : 'Missing GOOGLE_OAUTH_CLIENT_ID or GOOGLE_OAUTH_CLIENT_SECRET in server environment secrets.',
  });

  // Verified only when every check that ran passed — a working server API
  // key must not mask a broken channel OAuth connection.
  const overallOk = checks.length > 0 && checks.every((c) => c.ok);
  return res.status(overallOk ? 200 : 400).json({
    ok: overallOk,
    testedAt: new Date().toISOString(),
    checks,
  });
});

// Authenticated workspace bootstrap
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authUser = req.user!;
    const dbUser = await getOrCreateUser(
      authUser.uid,
      authUser.email || 'creator@unknown.local',
      authUser.name || '',
      authUser.picture || ''
    );

    const workspace = await getUserWorkspaceData(dbUser.id);

    // Fetch recent progress logs for campaigns
    const progressRows = await db
      .select()
      .from(campaignProgress)
      .where(eq(campaignProgress.userId, dbUser.id))
      .orderBy(desc(campaignProgress.recordedDate))
      .limit(120);

    const progressByCampaign = new Map<
      number,
      Array<{
        recordedDate: string;
        channelSubscribers: number;
        channelNetDelta: number;
        videoAttributedSubs: number;
      }>
    >();
    for (const p of progressRows) {
      const list = progressByCampaign.get(p.campaignId) ?? [];
      list.push({
        recordedDate: p.recordedDate,
        channelSubscribers: p.channelSubscribers,
        channelNetDelta: p.channelNetDelta,
        videoAttributedSubs: p.videoAttributedSubs,
      });
      progressByCampaign.set(p.campaignId, list);
    }

    const parsedAnalyses = workspace.analyses
      .map((item) => {
        try {
          const strategy = JSON.parse(item.strategyJson) as VideoGrowthStrategy;
          return {
            id: item.id,
            youtubeVideoId: item.youtubeVideoId,
            videoUrl: item.videoUrl,
            videoTitle: item.videoTitle,
            channelName: item.channelName,
            thumbnailUrl: item.thumbnailUrl,
            metadataSource: item.metadataSource,
            aiProvider: item.aiProvider,
            modelUsed: item.modelUsed,
            strategy,
            createdAt: item.createdAt.toISOString(),
            persisted: true,
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    const channelNameMap = new Map<number, string>();
    for (const ch of workspace.channels) {
      channelNameMap.set(ch.id, ch.channelTitle);
    }

    res.json({
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        photoUrl: dbUser.photoUrl,
        planTier: dbUser.planTier,
        createdAt: dbUser.createdAt.toISOString(),
      },
      channel: workspace.activeChannel
        ? serializeChannel(workspace.activeChannel)
        : null,
      channels: workspace.channels.map(serializeChannel),
      videos: workspace.videos.map((v) => ({
        id: v.id,
        youtubeVideoId: v.youtubeVideoId,
        title: v.title,
        description: v.description,
        thumbnailUrl: v.thumbnailUrl,
        durationIso: v.durationIso,
        durationSeconds: v.durationSeconds,
        publishedAt: v.publishedAt,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        privacyStatus: v.privacyStatus,
        videoUrl: v.videoUrl,
        isShort: v.isShort,
        lastSyncedAt: v.lastSyncedAt.toISOString(),
      })),
      campaigns: workspace.campaigns.map((c) =>
        serializeCampaignRow(c, progressByCampaign.get(c.id) ?? [])
      ),
      analyses: parsedAnalyses,
      syncHistory: workspace.syncHistory.map((s) => ({
        id: s.id,
        channelDbId: s.channelDbId,
        channelTitle: s.channelDbId
          ? channelNameMap.get(s.channelDbId) || 'Connected Channel'
          : 'Channel',
        triggerType: s.triggerType,
        status: s.status,
        videosSynced: s.videosSynced,
        analyticsDaysSynced: s.analyticsDaysSynced,
        quotaUnitsUsed: s.quotaUnitsUsed,
        errorMessage: s.errorMessage,
        startedAt: s.startedAt.toISOString(),
        completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      })),
      providerConfig: workspace.providerConfig
        ? {
            activeAiProvider: workspace.providerConfig.activeAiProvider,
            nineRouterBaseUrl: workspace.providerConfig.nineRouterBaseUrl,
            nineRouterModel: workspace.providerConfig.nineRouterModel,
            ollamaBaseUrl: workspace.providerConfig.ollamaBaseUrl,
            ollamaModel: workspace.providerConfig.ollamaModel,
            updatedAt: workspace.providerConfig.updatedAt.toISOString(),
          }
        : {
            activeAiProvider: 'gemini',
            nineRouterBaseUrl: '',
            nineRouterModel: 'auto',
            ollamaBaseUrl: '',
            ollamaModel: 'llama3.2',
          },
    });
  } catch (error) {
    console.error('Failed to load workspace:', error);
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Database connection failure while loading your workspace.',
    });
  }
});

// Google OAuth URL generator for YouTube Data API v3 & YouTube Analytics API
app.get('/api/youtube/oauth/url', requireAuth, async (req: AuthRequest, res) => {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri = `${getAppBaseUrl()}/api/youtube/oauth/callback`;

  if (!clientId || !clientSecret) {
    return res.status(503).json({
      configured: false,
      redirectUri,
      error:
        'Google OAuth configuration error: GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not configured in server secrets yet. Follow STAGE-2-SETUP.md to add them.',
    });
  }

  const modeRaw = String(req.query.mode || 'connect');
  const mode: 'connect' | 'add' | 'reconnect' =
    modeRaw === 'add' || modeRaw === 'reconnect' ? modeRaw : 'connect';

  const authUser = req.user!;
  await getOrCreateUser(
    authUser.uid,
    authUser.email || 'creator@unknown.local',
    authUser.name || '',
    authUser.picture || ''
  );

  const state = signOAuthState(authUser.uid, mode);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent select_account',
    scope: YOUTUBE_OAUTH_SCOPES.join(' '),
    state,
  });

  return res.json({
    configured: true,
    redirectUri,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  });
});

// OAuth popup callback handler (verifies HMAC state, exchanges encrypted tokens, imports channels, triggers sync)
app.get(
  ['/api/youtube/oauth/callback', '/api/youtube/oauth/callback/'],
  async (req, res) => {
    const oauthError = String(req.query.error || '');
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');

    const renderPopupResult = (ok: boolean, message: string) => {
      const safeMsg = escapeHtml(message);
      const safeJsonMsg = JSON.stringify(message).replaceAll('<', '\\u003c');
      const eventType = ok ? 'YOUTUBE_OAUTH_SUCCESS' : 'YOUTUBE_OAUTH_ERROR';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
  <body style="background:#0B0B0F;color:#F4F4F7;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;padding:24px;text-align:center;">
    <div>
      <h2 style="margin:0 0 8px 0;font-size:18px;">${ok ? 'YouTube Channel Connected' : 'YouTube Authorisation Failed'}</h2>
      <p style="margin:0;color:#9696AA;font-size:14px;">${safeMsg}</p>
    </div>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: '${eventType}', message: ${safeJsonMsg} }, window.location.origin);
        setTimeout(() => window.close(), 900);
      }
    </script>
  </body>
</html>`);
    };

    if (oauthError) {
      return renderPopupResult(
        false,
        oauthError === 'access_denied'
          ? 'YouTube permissions were declined. Please grant read-only access to connect your channel.'
          : `Google OAuth returned an error: ${oauthError}`
      );
    }

    const verifiedState = verifyOAuthState(state);
    if (!verifiedState || !code) {
      return renderPopupResult(
        false,
        'Invalid or expired OAuth session state. Please close this window and try connecting again.'
      );
    }

    try {
      const dbUser = await getUserByUid(verifiedState.uid);
      if (!dbUser) {
        return renderPopupResult(
          false,
          'Creator account not found. Please sign in to CreatorBoost AI first.'
        );
      }

      const redirectUri = `${getAppBaseUrl()}/api/youtube/oauth/callback`;
      const { connection, accessToken } = await exchangeCodeForYouTubeTokens(
        code,
        redirectUri,
        dbUser.id
      );

      const importedChannels = await importOwnedChannelsFromOAuth(
        dbUser.id,
        connection.id,
        accessToken
      );

      // Kick off initial sync for primary imported channel
      if (importedChannels[0]) {
        try {
          await runManualChannelSync(
            dbUser.id,
            importedChannels[0].id,
            'oauth_connect'
          );
        } catch (syncErr) {
          console.warn('Initial post-OAuth sync warning:', syncErr);
        }
      }

      return renderPopupResult(
        true,
        `Connected ${importedChannels.length} YouTube channel${importedChannels.length === 1 ? '' : 's'} successfully. Closing window...`
      );
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Unable to complete YouTube OAuth exchange.';
      return renderPopupResult(false, msg);
    }
  }
);

// Switch active channel
app.post('/api/youtube/channels/:id/switch', requireAuth, async (req: AuthRequest, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isInteger(channelId) || channelId <= 0) {
    return res.status(400).json({ error: 'Invalid channel ID.' });
  }
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const updated = await switchActiveChannel(dbUser.id, channelId);
    if (!updated) {
      return res.status(404).json({ error: 'Channel not found for your account.' });
    }
    return res.json({ activeChannelId: updated.id });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to switch channel.',
    });
  }
});

// Manual Synchronise Channel (or Retry failed sync)
app.post('/api/youtube/channels/:id/sync', requireAuth, async (req: AuthRequest, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isInteger(channelId) || channelId <= 0) {
    return res.status(400).json({ error: 'Invalid channel ID.' });
  }
  const trigger = req.body?.retry ? 'retry' : 'manual';
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const result = await runManualChannelSync(dbUser.id, channelId, trigger);
    return res.json(result);
  } catch (error) {
    const status = error instanceof YouTubeApiError ? error.status : 500;
    return res.status(status).json({
      error:
        error instanceof Error ? error.message : 'Channel synchronisation failed.',
    });
  }
});

// Configure scheduled sync frequency
app.patch('/api/youtube/channels/:id/schedule', requireAuth, async (req: AuthRequest, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isInteger(channelId) || channelId <= 0) {
    return res.status(400).json({ error: 'Invalid channel ID.' });
  }
  const parsed = syncScheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid sync frequency value.' });
  }
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const updated = await updateChannelSyncFrequency(
      dbUser.id,
      channelId,
      parsed.data.syncFrequency
    );
    if (!updated) {
      return res.status(404).json({ error: 'Channel not found.' });
    }
    return res.json({
      id: updated.id,
      syncFrequency: updated.syncFrequency,
      nextSyncAt: updated.nextSyncAt ? updated.nextSyncAt.toISOString() : null,
    });
  } catch (error) {
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Unable to save schedule.',
    });
  }
});

// Disconnect Channel (revokes Google OAuth token & deletes cached data)
app.delete('/api/youtube/channels/:id', requireAuth, async (req: AuthRequest, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isInteger(channelId) || channelId <= 0) {
    return res.status(400).json({ error: 'Invalid channel ID.' });
  }
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const result = await disconnectChannelAndRevoke(dbUser.id, channelId);
    return res.json(result);
  } catch (error) {
    const status = error instanceof YouTubeApiError ? error.status : 500;
    return res.status(status).json({
      error:
        error instanceof Error ? error.message : 'Unable to disconnect channel.',
    });
  }
});

// Real Channel Subscriber Growth Analytics (with 7d/28d/30d/90d/365d/custom range)
app.get('/api/youtube/analytics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const activeChannel = await getActiveUserChannel(dbUser.id);
    const preset = String(req.query.range || '28d');
    const customStart = req.query.startDate ? String(req.query.startDate) : undefined;
    const customEnd = req.query.endDate ? String(req.query.endDate) : undefined;
    if (!['7d', '28d', '30d', '90d', '365d', 'custom'].includes(preset)) {
      return res.status(400).json({ error: 'Invalid analytics date range.' });
    }
    if (preset === 'custom') {
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      const real = (v?: string) =>
        Boolean(v && iso.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v);
      const today = new Date().toISOString().slice(0, 10);
      if (
        !real(customStart) ||
        !real(customEnd) ||
        customStart! > customEnd! ||
        customEnd! > today
      ) {
        return res.status(400).json({
          error: 'Custom range needs a real start date on or before a real end date that is not in the future.',
        });
      }
    }
    const { startDate, endDate, rangeKey } = computeDateRange(preset, customStart, customEnd);

    if (!activeChannel || activeChannel.connectionStatus !== 'oauth_connected') {
      return res.json({
        isLive: false,
        channelDbId: activeChannel?.id ?? null,
        startDate,
        endDate,
        lastSyncedAt: activeChannel?.lastSyncedAt
          ? activeChannel.lastSyncedAt.toISOString()
          : null,
        analyticsDelayNote:
          'YouTube Analytics data typically takes 24 to 48 hours to finalise. Connect a YouTube channel via Google OAuth to replace demonstration metrics.',
        totals: {
          totalSubscribers: null,
          hiddenSubscriberCount: false,
          subscribersGained: 0,
          subscribersLost: 0,
          netSubscribers: 0,
          views: 0,
          watchHours: 0,
          averageViewDurationSec: 0,
          averageViewPercentage: 0,
        },
        series: [],
        topVideosByViews: [],
        topVideosBySubscribers: [],
      });
    }

    const dailyRows = await getChannelAnalyticsRange(
      dbUser.id,
      activeChannel.id,
      startDate,
      endDate
    );

    let views = 0;
    let totalMinutes = 0;
    let subsGained = 0;
    let subsLost = 0;
    let weightedDur = 0;
    let weightedPct = 0;
    let weightTotal = 0;

    const series = dailyRows.map((r) => {
      views += r.views;
      totalMinutes += r.estimatedMinutesWatched;
      subsGained += r.subscribersGained;
      subsLost += r.subscribersLost;
      weightedDur += r.averageViewDurationSec * r.views;
      weightedPct += r.averageViewPercentage * r.views;
      weightTotal += r.views;
      return {
        date: r.date,
        views: r.views,
        estimatedMinutesWatched: r.estimatedMinutesWatched,
        watchHours: Math.round((r.estimatedMinutesWatched / 60) * 10) / 10,
        averageViewDurationSec: r.averageViewDurationSec,
        averageViewPercentage: Math.round(r.averageViewPercentage * 10) / 10,
        subscribersGained: r.subscribersGained,
        subscribersLost: r.subscribersLost,
        netSubscribers: r.netSubscribers,
      };
    });

    const weightBase = Math.max(1, weightTotal);

    const topVideosRows = await db
      .select()
      .from(youtubeVideos)
      .where(
        and(
          eq(youtubeVideos.userId, dbUser.id),
          eq(youtubeVideos.channelDbId, activeChannel.id)
        )
      )
      .orderBy(desc(youtubeVideos.viewCount))
      .limit(6);

    // Per-video subscriber figures only for the requested range — rows from
    // other ranges are stale for this view and must not be mixed in.
    const videoReportRows = await db
      .select()
      .from(videoAnalytics)
      .where(
        and(
          eq(videoAnalytics.userId, dbUser.id),
          eq(videoAnalytics.channelDbId, activeChannel.id),
          eq(videoAnalytics.rangeKey, rangeKey)
        )
      )
      .orderBy(desc(videoAnalytics.subscribersGained), desc(videoAnalytics.views))
      .limit(6);

    const videoTitleMap = new Map<string, { title: string; thumb: string }>();
    for (const v of topVideosRows) {
      videoTitleMap.set(v.youtubeVideoId, {
        title: v.title,
        thumb: v.thumbnailUrl,
      });
    }
    const missingTitleIds = videoReportRows
      .map((vr) => vr.youtubeVideoId)
      .filter((id) => !videoTitleMap.has(id));
    if (missingTitleIds.length > 0) {
      const titleRows = await db
        .select()
        .from(youtubeVideos)
        .where(
          and(
            eq(youtubeVideos.userId, dbUser.id),
            eq(youtubeVideos.channelDbId, activeChannel.id),
            inArray(youtubeVideos.youtubeVideoId, missingTitleIds)
          )
        );
      for (const v of titleRows) {
        videoTitleMap.set(v.youtubeVideoId, { title: v.title, thumb: v.thumbnailUrl });
      }
    }

    return res.json({
      isLive: true,
      channelDbId: activeChannel.id,
      startDate,
      endDate,
      lastSyncedAt: activeChannel.lastSyncedAt
        ? activeChannel.lastSyncedAt.toISOString()
        : null,
      analyticsDelayNote:
        series.length === 0
          ? 'No synced YouTube Analytics rows for this range yet. Sync the channel, then check again (YouTube data can lag 24–48 hours).'
          : 'YouTube Analytics figures may be delayed by up to 48 hours while Google validates watch time and subscriber events.',
      totals: {
        totalSubscribers: activeChannel.hiddenSubscriberCount
          ? null
          : activeChannel.subscriberCount,
        hiddenSubscriberCount: activeChannel.hiddenSubscriberCount,
        subscribersGained: subsGained,
        subscribersLost: subsLost,
        netSubscribers: subsGained - subsLost,
        views,
        watchHours: Math.round((totalMinutes / 60) * 10) / 10,
        averageViewDurationSec: weightTotal > 0
          ? Math.round(weightedDur / weightBase)
          : 0,
        averageViewPercentage: weightTotal > 0
          ? Math.round((weightedPct / weightBase) * 10) / 10
          : 0,
      },
      series,
      topVideosByViews: topVideosRows.map((v) => ({
        youtubeVideoId: v.youtubeVideoId,
        title: v.title,
        thumbnailUrl: v.thumbnailUrl,
        views: v.viewCount,
        subscribersGained: 0,
        watchHours: 0,
      })),
      topVideosBySubscribers: videoReportRows.map((vr) => ({
        youtubeVideoId: vr.youtubeVideoId,
        title:
          videoTitleMap.get(vr.youtubeVideoId)?.title ||
          `Video ${vr.youtubeVideoId}`,
        thumbnailUrl:
          videoTitleMap.get(vr.youtubeVideoId)?.thumb ||
          `https://i.ytimg.com/vi/${vr.youtubeVideoId}/hqdefault.jpg`,
        views: vr.views,
        subscribersGained: vr.subscribersGained,
        subscribersLost: vr.subscribersLost,
        watchHours: Math.round((vr.estimatedMinutesWatched / 60) * 10) / 10,
      })),
    });
  } catch (error) {
    console.error('Channel analytics error:', error);
    return res.status(500).json({ error: 'Unable to load channel analytics.' });
  }
});

// Individual owned video subscriber & retention performance report
app.get('/api/youtube/videos/:videoId/report', requireAuth, async (req: AuthRequest, res) => {
  const youtubeVideoId = extractYouTubeVideoId(String(req.params.videoId || ''));
  if (!youtubeVideoId) {
    return res.status(400).json({ error: 'Invalid YouTube video ID.' });
  }
  const rangePreset = String(req.query.range || '28d');
  const forceRefresh = req.query.refresh === 'true';

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const activeChannel = await getActiveUserChannel(dbUser.id);
    if (!activeChannel || !activeChannel.connectionId) {
      return res.status(400).json({
        error:
          'Connect a YouTube channel via Google OAuth to retrieve authorised video-level analytics.',
      });
    }

    // Serve fresh cache (< 6 hours) unless forceRefresh
    if (!forceRefresh) {
      const cached = await getCachedVideoAnalytics(
        dbUser.id,
        activeChannel.id,
        youtubeVideoId,
        rangePreset
      );
      if (
        cached &&
        Date.now() - cached.fetchedAt.getTime() < 6 * 60 * 60 * 1000
      ) {
        const [vid] = await db
          .select()
          .from(youtubeVideos)
          .where(
            and(
              eq(youtubeVideos.channelDbId, activeChannel.id),
              eq(youtubeVideos.youtubeVideoId, youtubeVideoId)
            )
          )
          .limit(1);

        return res.json({
          isLive: true,
          youtubeVideoId,
          title: vid?.title || `Video ${youtubeVideoId}`,
          thumbnailUrl:
            vid?.thumbnailUrl ||
            `https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`,
          videoUrl: `https://www.youtube.com/watch?v=${youtubeVideoId}`,
          rangeKey: cached.rangeKey,
          fetchedAt: cached.fetchedAt.toISOString(),
          attributionNotice:
            'YouTube attributes video-level subscribers only when viewers click Subscribe directly on the watch page or Shorts player. Channel-page subscriptions appear in channel totals.',
          metrics: {
            views: cached.views,
            estimatedMinutesWatched: cached.estimatedMinutesWatched,
            watchHours: Math.round((cached.estimatedMinutesWatched / 60) * 10) / 10,
            averageViewDurationSec: cached.averageViewDurationSec,
            averageViewPercentage: Math.round(cached.averageViewPercentage * 10) / 10,
            subscribersGained: cached.subscribersGained,
            subscribersLost: cached.subscribersLost,
            netSubscribers: cached.subscribersGained - cached.subscribersLost,
          },
          retentionCurve: JSON.parse(cached.retentionJson || '[]'),
          trafficSources: JSON.parse(cached.trafficSourcesJson || '[]'),
          countries: JSON.parse(cached.countriesJson || '[]'),
        });
      }
    }

    const liveReport = await fetchOwnedVideoPerformanceReport(
      dbUser.id,
      activeChannel.id,
      youtubeVideoId,
      rangePreset
    );
    return res.json(liveReport);
  } catch (error) {
    const status = error instanceof YouTubeApiError ? error.status : 500;
    return res.status(status).json({
      error:
        error instanceof Error
          ? error.message
          : 'Unable to load video performance report.',
    });
  }
});

// Aggregate Audience Intelligence (respecting YouTube privacy thresholds, zero PII)
app.get('/api/youtube/audience', requireAuth, async (req: AuthRequest, res) => {
  const rangePreset = String(req.query.range || '28d');
  const forceRefresh = req.query.refresh === 'true';

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const activeChannel = await getActiveUserChannel(dbUser.id);
    if (!activeChannel || !activeChannel.connectionId) {
      return res.json({
        isLive: false,
        rangeKey: rangePreset,
        fetchedAt: null,
        privacyNotice:
          'Connect a YouTube channel via Google OAuth to load aggregate YouTube Analytics audience reports. Small segments are withheld automatically by YouTube privacy thresholds.',
        countries: [],
        demographics: [],
        trafficSources: [],
        deviceTypes: [],
        viewerStatus: [],
      });
    }

    if (!forceRefresh) {
      const cached = await getCachedAudienceSnapshot(
        dbUser.id,
        activeChannel.id,
        rangePreset
      );
      if (
        cached &&
        Date.now() - cached.fetchedAt.getTime() < 12 * 60 * 60 * 1000
      ) {
        return res.json({
          isLive: true,
          rangeKey: cached.rangeKey,
          fetchedAt: cached.fetchedAt.toISOString(),
          privacyNotice:
            'All audience breakdowns are aggregate-only from the YouTube Analytics API. Small viewer segments are automatically withheld by YouTube privacy thresholds. CreatorBoost AI never collects personal viewer identities.',
          countries: JSON.parse(cached.countriesJson || '[]'),
          demographics: JSON.parse(cached.demographicsJson || '[]'),
          trafficSources: JSON.parse(cached.trafficSourcesJson || '[]'),
          deviceTypes: JSON.parse(cached.deviceTypesJson || '[]'),
          viewerStatus: JSON.parse(cached.viewerStatusJson || '[]'),
        });
      }
    }

    const report = await fetchAudienceIntelligence(
      dbUser.id,
      activeChannel.id,
      rangePreset
    );
    return res.json(report);
  } catch (error) {
    const status = error instanceof YouTubeApiError ? error.status : 500;
    return res.status(status).json({
      error:
        error instanceof Error
          ? error.message
          : 'Unable to load audience intelligence.',
    });
  }
});

// Live AI Video Growth Analysis (supports Watch, Shorts, youtu.be, Live; attaches owned analytics when owned)
app.post('/api/analyze-video', optionalAuth, async (req: AuthRequest, res) => {
  const parsed = analyzeVideoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid video URL payload.',
    });
  }

  const videoId = extractYouTubeVideoId(parsed.data.videoUrl);
  if (!videoId) {
    return res.status(400).json({
      error:
        'Invalid video URL. Paste a standard YouTube video, Shorts, youtu.be, or YouTube Live link.',
    });
  }

  try {
    let oauthToken: string | null = null;
    let activeChannel = null;
    let dbUser = null;

    if (req.user) {
      dbUser = await getOrCreateUser(
        req.user.uid,
        req.user.email || 'creator@unknown.local',
        req.user.name || '',
        req.user.picture || ''
      );
      activeChannel = await getActiveUserChannel(dbUser.id);
      if (activeChannel?.connectionId) {
        try {
          oauthToken = await getValidAccessToken(
            activeChannel.connectionId,
            dbUser.id
          );
        } catch {
          oauthToken = null;
        }
      }
    }

    const metadata = await fetchYouTubeVideoMetadata(videoId, oauthToken);

    // Determine if this video belongs to the user's connected channel
    let isOwnedByConnectedChannel = false;
    let ownedAnalytics: VideoPerformanceReport | null = null;

    if (dbUser && activeChannel) {
      if (
        metadata.channelId &&
        activeChannel.channelId &&
        metadata.channelId === activeChannel.channelId
      ) {
        isOwnedByConnectedChannel = true;
      } else {
        const [ownedVid] = await db
          .select()
          .from(youtubeVideos)
          .where(
            and(
              eq(youtubeVideos.channelDbId, activeChannel.id),
              eq(youtubeVideos.youtubeVideoId, videoId)
            )
          )
          .limit(1);
        if (ownedVid) isOwnedByConnectedChannel = true;
      }

      if (isOwnedByConnectedChannel && activeChannel.connectionId) {
        try {
          ownedAnalytics = await fetchOwnedVideoPerformanceReport(
            dbUser.id,
            activeChannel.id,
            videoId,
            '28d'
          );
        } catch {
          ownedAnalytics = null;
        }
      }
    }

    let ownedDescription = '';
    if (dbUser && activeChannel) {
      const [ownedVid] = await db
        .select()
        .from(youtubeVideos)
        .where(
          and(
            eq(youtubeVideos.channelDbId, activeChannel.id),
            eq(youtubeVideos.youtubeVideoId, videoId)
          )
        )
        .limit(1);
      if (ownedVid) ownedDescription = ownedVid.description || '';
    }

    const { strategy, growthScore, advancedDiagnostics, aiProvider, modelUsed } =
      await generateAdvancedVideoAnalysis({
        userId: dbUser?.id,
        metadata,
        description: ownedDescription,
        niche: parsed.data.niche,
        goal: parsed.data.goal,
        nicheTemplateSlug: parsed.data.nicheTemplateSlug,
        userTranscript: parsed.data.userTranscript,
        uploadedVideoMeta: parsed.data.uploadedVideoMeta ?? null,
        ownedAnalytics,
      });

    let savedId: number | string = `session-${Date.now()}`;
    let persisted = false;

    if (dbUser) {
      const saved = await saveVideoAnalysis(dbUser.id, {
        youtubeVideoId: metadata.youtubeVideoId,
        videoUrl: metadata.videoUrl,
        videoTitle: metadata.videoTitle,
        channelName: metadata.channelName,
        thumbnailUrl: metadata.thumbnailUrl,
        metadataSource: metadata.metadataSource,
        aiProvider,
        modelUsed,
        strategyJson: JSON.stringify(strategy),
      });
      savedId = saved.id;
      persisted = true;

      await saveAnalysisReportAndScore(dbUser.id, {
        channelDbId: activeChannel?.id ?? null,
        youtubeVideoId: metadata.youtubeVideoId,
        videoUrl: metadata.videoUrl,
        videoTitle: metadata.videoTitle,
        reportType: 'advanced_video',
        analysisScope: advancedDiagnostics.analysisScope,
        nicheTemplate: parsed.data.nicheTemplateSlug || parsed.data.niche || '',
        providerUsed: aiProvider,
        modelUsed,
        reportPayload: { strategy, advancedDiagnostics },
        growthScore,
      });
    }

    return res.json({
      id: savedId,
      ...metadata,
      isOwnedByConnectedChannel,
      ownedAnalytics,
      aiProvider,
      modelUsed,
      strategy,
      growthScore,
      advancedDiagnostics,
      nicheTemplateUsed: parsed.data.nicheTemplateSlug || parsed.data.niche || '',
      createdAt: new Date().toISOString(),
      persisted,
    });
  } catch (error) {
    const rawMessage =
      error instanceof Error
        ? error.message
        : 'Video analysis failed. Please try again.';
    let message = rawMessage;
    if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
      message =
        'The AI analysis service is experiencing temporary high demand. Please retry in a few seconds.';
    } else if (rawMessage.trim().startsWith('{')) {
      try {
        const parsedErr = JSON.parse(rawMessage);
        if (parsedErr?.error?.message) {
          message = String(parsedErr.error.message);
        }
      } catch {
        message = 'Video analysis could not be completed right now. Please try again.';
      }
    }
    const status = message.startsWith('Video unavailable') ? 404 : 502;
    console.error('Analyze video error:', error);
    return res.status(status).json({ error: message });
  }
});

// Create growth campaign (supports £0 GBP organic or legitimate paid promotion)
app.post('/api/campaigns', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid campaign configuration.',
    });
  }

  const data = parsed.data;
  if (data.strategyMode === 'organic' && data.adBudgetUsd > 0) {
    return res.status(400).json({
      error: 'Organic growth campaigns must have a £0 advertising budget.',
    });
  }

  let extractedVidId = data.youtubeVideoId || '';
  if (data.videoUrl) {
    const validId = extractYouTubeVideoId(data.videoUrl);
    if (!validId) {
      return res.status(400).json({
        error: 'Campaign video URL must be a valid YouTube video link.',
      });
    }
    extractedVidId = validId;
  }

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const activeChannel = await getActiveUserChannel(dbUser.id);
    const baselineSubs =
      data.baselineSubscribers > 0
        ? data.baselineSubscribers
        : activeChannel && !activeChannel.hiddenSubscriberCount
          ? activeChannel.subscriberCount
          : 0;

    const created = await createGrowthCampaign(dbUser.id, {
      ...data,
      channelDbId: data.channelDbId ?? activeChannel?.id ?? null,
      youtubeVideoId: extractedVidId,
      baselineSubscribers: baselineSubs,
    });

    return res.status(201).json(serializeCampaignRow(created));
  } catch (error) {
    console.error('Create campaign error:', error);
    return res.status(500).json({ error: 'Unable to save campaign.' });
  }
});

// Update campaign status (pause / resume / archive / complete)
app.patch('/api/campaigns/:id', requireAuth, async (req: AuthRequest, res) => {
  const campaignId = Number(req.params.id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return res.status(400).json({ error: 'Invalid campaign ID.' });
  }

  const parsed = updateCampaignStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid status value.' });
  }

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const updated = await updateGrowthCampaignStatus(
      dbUser.id,
      campaignId,
      parsed.data.status
    );
    if (!updated) {
      return res.status(404).json({ error: 'Campaign not found.' });
    }
    return res.json(serializeCampaignRow(updated));
  } catch (error) {
    console.error('Update campaign error:', error);
    return res.status(500).json({ error: 'Unable to update campaign.' });
  }
});

// Delete campaign
app.delete('/api/campaigns/:id', requireAuth, async (req: AuthRequest, res) => {
  const campaignId = Number(req.params.id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return res.status(400).json({ error: 'Invalid campaign ID.' });
  }

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const deleted = await deleteGrowthCampaign(dbUser.id, campaignId);
    if (!deleted) {
      return res.status(404).json({ error: 'Campaign not found.' });
    }
    return res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('Delete campaign error:', error);
    return res.status(500).json({ error: 'Unable to delete campaign.' });
  }
});

// Legacy provider routing preferences were stored but never enforced by the
// AI router, so saving them reported fake success. AI providers are now
// configured in AI Agent Manager (/api/stage3/providers).
app.put('/api/settings/providers', requireAuth, (_req: AuthRequest, res) => {
  return res.status(410).json({
    error:
      'This legacy provider-settings endpoint is retired and no longer saves anything. Configure AI providers in AI Agent Manager instead.',
  });
});

// Account data export (core workspace records for the signed-in account).
// Secrets are never included: no OAuth tokens and no API keys (only whether
// a key is stored). This covers core workspace data, not every module table.
app.get('/api/account/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );
    const [workspace, aiProviders, agentConfigs] = await Promise.all([
      getUserWorkspaceData(dbUser.id),
      listUserAiProviders(dbUser.id),
      listUserAgentConfigs(dbUser.id),
    ]);
    res.setHeader('Content-Disposition', 'attachment; filename="creatorboost-account-export.json"');
    return res.json({
      exportedAt: new Date().toISOString(),
      scopeNote:
        'Core workspace export: profile, connected channels (no OAuth tokens), imported videos for the active channel, growth campaigns, recent video analyses, sync history, AI provider settings (no API keys) and agent configs. Marketplace orders, media library files and other module data are not included.',
      profile: {
        email: dbUser.email,
        displayName: dbUser.displayName,
        photoUrl: dbUser.photoUrl,
        planTier: dbUser.planTier,
        createdAt: dbUser.createdAt.toISOString(),
      },
      channels: workspace.channels.map(serializeChannel),
      videos: workspace.videos.map((v) => ({
        youtubeVideoId: v.youtubeVideoId,
        title: v.title,
        description: v.description,
        durationSeconds: v.durationSeconds,
        publishedAt: v.publishedAt,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        privacyStatus: v.privacyStatus,
        videoUrl: v.videoUrl,
        isShort: v.isShort,
        lastSyncedAt: v.lastSyncedAt.toISOString(),
      })),
      campaigns: workspace.campaigns.map((c) => serializeCampaignRow(c)),
      analyses: workspace.analyses.map((a) => ({
        youtubeVideoId: a.youtubeVideoId,
        videoUrl: a.videoUrl,
        videoTitle: a.videoTitle,
        channelName: a.channelName,
        aiProvider: a.aiProvider,
        modelUsed: a.modelUsed,
        createdAt: a.createdAt.toISOString(),
      })),
      syncHistory: workspace.syncHistory.map((row) => ({
        channelDbId: row.channelDbId,
        triggerType: row.triggerType,
        status: row.status,
        videosSynced: row.videosSynced,
        analyticsDaysSynced: row.analyticsDaysSynced,
        startedAt: row.startedAt.toISOString(),
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      })),
      aiProviders,
      agentConfigs,
    });
  } catch (error) {
    console.error('Account export error:', error);
    return res.status(500).json({ error: 'Unable to export your account data.' });
  }
});

// Link a public YouTube channel handle (uses YOUTUBE_API_KEY if configured)
app.post('/api/youtube/connect-handle', requireAuth, async (req: AuthRequest, res) => {
  const parsed = connectHandleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a YouTube channel handle or URL.' });
  }

  const raw = parsed.data.channelInput.trim();
  const handleMatch = raw.match(/@([a-zA-Z0-9._-]{2,40})/);
  const cleanHandle = handleMatch
    ? `@${handleMatch[1]}`
    : raw.startsWith('@')
      ? raw
      : `@${raw.replace(/[^a-zA-Z0-9._-]/g, '')}`;

  let channelTitle = cleanHandle.replace(/^@/, '');
  let channelId = '';
  let description = '';
  let thumbnailUrl = '';
  let bannerUrl = '';
  let publishedAt = '';
  let hiddenSubscriberCount = false;
  let subscriberCount = 0;
  let totalViews = 0;
  let videoCount = 0;

  const youtubeApiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (youtubeApiKey) {
    try {
      const apiUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
      apiUrl.searchParams.set('part', 'snippet,statistics,brandingSettings');
      apiUrl.searchParams.set('forHandle', cleanHandle);
      apiUrl.searchParams.set('key', youtubeApiKey);

      const apiRes = await fetch(apiUrl.toString(), {
        signal: AbortSignal.timeout(8000),
      });

      if (apiRes.ok) {
        const json = (await apiRes.json()) as {
          items?: Array<{
            id?: string;
            snippet?: {
              title?: string;
              description?: string;
              publishedAt?: string;
              thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
            };
            statistics?: {
              subscriberCount?: string;
              hiddenSubscriberCount?: boolean;
              viewCount?: string;
              videoCount?: string;
            };
            brandingSettings?: {
              image?: { bannerExternalUrl?: string };
            };
          }>;
        };
        const item = json.items?.[0];
        if (!item) {
          return res.status(404).json({
            error: `No YouTube channel found matching ${cleanHandle}. Check the handle spelling and try again.`,
          });
        }
        channelId = item.id || '';
        channelTitle = item.snippet?.title || channelTitle;
        description = item.snippet?.description || '';
        publishedAt = item.snippet?.publishedAt || '';
        thumbnailUrl =
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          '';
        bannerUrl = item.brandingSettings?.image?.bannerExternalUrl || '';
        hiddenSubscriberCount = Boolean(item.statistics?.hiddenSubscriberCount);
        subscriberCount = hiddenSubscriberCount
          ? 0
          : Number(item.statistics?.subscriberCount || 0);
        totalViews = Number(item.statistics?.viewCount || 0);
        videoCount = Number(item.statistics?.videoCount || 0);
      }
    } catch (err) {
      console.warn('YouTube channel handle API lookup failed:', err);
    }
  }

  try {
    const dbUser = await getOrCreateUser(
      req.user!.uid,
      req.user!.email || 'creator@unknown.local',
      req.user!.name || '',
      req.user!.picture || ''
    );

    const saved = await upsertYoutubeChannelHandle(dbUser.id, {
      channelId,
      channelTitle,
      channelHandle: cleanHandle,
      description,
      thumbnailUrl,
      bannerUrl,
      channelUrl: `https://www.youtube.com/${cleanHandle}`,
      publishedAt,
      hiddenSubscriberCount,
      connectionStatus: 'handle_linked',
      subscriberCount,
      totalViews,
      videoCount,
    });

    return res.json(serializeChannel(saved));
  } catch (error) {
    console.error('Connect YouTube handle error:', error);
    return res.status(500).json({ error: 'Unable to link YouTube channel handle.' });
  }
});

async function startServer() {
  startBackgroundSyncScheduler();
  startStage4AutomationWorker();
  startStage5RenderWorker();
  registerStage6ReportHooks({
    daily: generateDailyGrowthReport,
    weekly: generateWeeklyGrowthReport,
  });
  startStage6BackgroundWorker();
  startStage9BrowserWorker(process.platform === 'win32' ? 'windows_local' : 'embedded_server');

  // Mount public Smart Video Landing Pages (/p/:slug) and Smart Tracking Links (/r/:code)
  // before Vite SPA middleware / static catch-all so public visitors receive server-rendered pages.
  app.use(stage4PublicRouter);

  // Unknown API routes must return JSON 404, not the SPA index.html (which clients parse as empty success).
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CreatorBoost AI Stage 12 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
