import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Bot, LogIn, Menu, MessageSquare, ShieldAlert, Sparkles, Youtube } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { VideoAnalyzerPanel } from './components/VideoAnalyzerPanel';
import { AudienceFinderView } from './components/AudienceFinderView';
import { VideoPerformanceModal } from './components/VideoPerformanceModal';
import { AiGrowthManagerView } from './components/AiGrowthManagerView';
import { AiGrowthAssistantPanel } from './components/AiGrowthAssistantPanel';
import { AiProviderSettingsView } from './components/AiProviderSettingsView';
import {
  CompetitorResearchView,
  SeoAndKeywordStudioView,
  ViralTrendsView,
} from './components/DiscoveryStudioViews';
import { SubscriberConversionView } from './components/SubscriberConversionView';
import { AiCampaignPlanPanel } from './components/AiCampaignPlanPanel';
import {
  AiAutoPromotionView,
  PromotionCampaignsView,
  SocialConnectionsView,
} from './components/Stage4AutoPromoViews';
import {
  CampaignCalendarView,
  PromotionalContentStudioView,
} from './components/Stage4ContentCalendarViews';
import {
  CommunityResearchView,
  CreatorCollaborationsView,
  SmartLandingPagesView,
  SubscriptionLinksView,
} from './components/Stage4AcquisitionViews';
import {
  AutomationControlsView,
  CampaignAnalyticsFunnelView,
  NotificationCentreView,
  OrganicGrowthModeView,
  PaidPromotionView,
} from './components/Stage4GrowthControlViews';
import {
  AiShortsCreatorView,
  AiVideoStudioHubView,
  MovieTrailerCreatorView,
} from './components/Stage5VideoStudioViews';
import { CapCutVideoEditorView } from './components/Stage5CapCutEditor';
import {
  AudioStudioView,
  BrandKitsView,
  SubtitleGeneratorView,
  ThumbnailStudioView,
  VoiceoverStudioView,
} from './components/Stage5ThumbAudioViews';
import {
  ExportManagerView,
  MediaLibraryView,
  RenderingManagerView,
} from './components/Stage5LibraryRenderViews';
import {
  AgentControlCentreView,
  MasterGrowthManagerView,
  OneClickCampaignView,
  OrganicAutopilotView,
} from './components/Stage6CommandViews';
import { VisualWorkflowBuilderView } from './components/Stage6WorkflowBuilder';
import {
  AgentActivityView,
  AiCostMonitorView,
  ApprovalCentreView,
  AutomationSettingsView,
  BackgroundJobsView,
  CampaignMemoryView,
  DailyReportsView,
  Stage6ContentCalendarView,
  SubscriberGoalsView,
  WeeklyReportsView,
} from './components/Stage6OpsViews';
import { Stage9BrowserWorkspaceView } from './components/Stage9BrowserWorkspace';
import {
  AdminBrowserControlView,
  BrowserActivityAndDownloadsView,
  BrowserSchedulesAndMemoryView,
  BrowserWorkflowsView,
  ConnectedWebsitesView,
  CreativeBrowserHubView,
} from './components/Stage9OpsViews';
import { Stage10MarketplaceCustomer } from './components/Stage10MarketplaceCustomer';
import { Stage10SellerCentre } from './components/Stage10SellerCentre';
import { Stage10AdminMarketplace } from './components/Stage10AdminMarketplace';
import { Stage11MobileCompanionHub } from './components/Stage11MobileCompanionHub';
import { Stage12ContentFactory } from './components/Stage12ContentFactory';
import { Stage12AdminControlCentre } from './components/Stage12ProductionOps';
import { OfflineAndUpdateBanner, PWAInstallButton } from './components/PWAControls';
import {
  AccountSettingsView,
  ApiSettingsView,
  ChannelGrowthAnalyticsView,
  ConnectYouTubeView,
  GrowthCampaignsView,
  MyVideosView,
  RoadmapModuleView,
} from './components/SecondaryViews';
import type { CreateCampaignPayload } from './components/CampaignCreatorSection';
import { Button } from './components/ui/primitives';
import {
  buildDemoAnalyticsResponse,
  buildDemoVideoPerformanceReport,
  DEMO_AUDIENCE_INTELLIGENCE,
  DEMO_CREATOR_AVATAR,
  DEMO_IMPORTED_VIDEOS,
  DEMO_STARTER_CAMPAIGNS,
  SIDEBAR_NAVIGATION,
} from './data/demoData';
import type {
  AudienceIntelligenceResponse,
  ChannelAnalyticsResponse,
  ConnectedChannelRecord,
  DateRangePreset,
  GrowthCampaignRecord,
  ImportedVideoRecord,
  IntegrationStatusResponse,
  NavSectionId,
  Stage3VideoAnalysisPayload,
  SyncFrequency,
  SyncHistoryRecord,
  VideoPerformanceReport,
} from './types/creatorboost';
import { cn } from './lib/utils';

function findNavLabel(id: NavSectionId): { group: string; label: string } {
  for (const group of SIDEBAR_NAVIGATION) {
    const match = group.items.find((i) => i.id === id);
    if (match) return { group: group.groupLabel, label: match.label };
  }
  return { group: 'Core Workspace', label: 'Dashboard' };
}

function defaultIsoDate(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

function CreatorBoostShell() {
  const { user, loading: authLoading, authError, signInWithGoogle, signOutUser, getIdToken } =
    useAuth();

  const [initialStorefrontSlug] = useState<string>(() => {
    const match = window.location.pathname.match(/^\/marketplace\/store\/([^/]+)/i);
    return match ? decodeURIComponent(match[1]) : '';
  });
  const [activeSection, setActiveSection] = useState<NavSectionId>(() => {
    if (window.location.pathname.match(/^\/marketplace\/store\/([^/]+)/i)) {
      return 'marketplace-storefront';
    }
    const qsSection = new URLSearchParams(window.location.search).get('section');
    if (qsSection && (qsSection.startsWith('marketplace-') || qsSection.startsWith('seller-') || qsSection.startsWith('admin-marketplace-'))) {
      return qsSection as NavSectionId;
    }
    return 'dashboard';
  });
  const [aiHubTab, setAiHubTab] = useState<'analyzer' | 'manager' | 'assistant'>('analyzer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [integrations, setIntegrations] = useState<IntegrationStatusResponse | null>(null);
  const [integrationsError, setIntegrationsError] = useState<string | null>(null);
  const [channels, setChannels] = useState<ConnectedChannelRecord[]>([]);
  const [activeChannel, setActiveChannel] = useState<ConnectedChannelRecord | null>(null);
  const [videos, setVideos] = useState<ImportedVideoRecord[]>(DEMO_IMPORTED_VIDEOS);
  const [campaigns, setCampaigns] = useState<GrowthCampaignRecord[]>(DEMO_STARTER_CAMPAIGNS);
  const [syncHistory, setSyncHistory] = useState<SyncHistoryRecord[]>([]);
  const [analysisHistory, setAnalysisHistory] = useState<Stage3VideoAnalysisPayload[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<Stage3VideoAnalysisPayload | null>(null);

  // Analytics & date filtering state
  const [dateRange, setDateRange] = useState<DateRangePreset>('28d');
  const [customStartDate, setCustomStartDate] = useState(defaultIsoDate(28));
  const [customEndDate, setCustomEndDate] = useState(defaultIsoDate(0));
  const [analytics, setAnalytics] = useState<ChannelAnalyticsResponse>(() =>
    buildDemoAnalyticsResponse('28d')
  );
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Audience Intelligence state
  const [audienceRange, setAudienceRange] = useState('28d');
  const [audienceData, setAudienceData] = useState<AudienceIntelligenceResponse>(
    DEMO_AUDIENCE_INTELLIGENCE
  );
  const [audienceLoading, setAudienceLoading] = useState(false);

  // Video Performance Report Modal state
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [activeVideoReport, setActiveVideoReport] =
    useState<VideoPerformanceReport | null>(null);
  const [selectedReportVideo, setSelectedReportVideo] =
    useState<ImportedVideoRecord | null>(null);

  // Analyzer & Sync UI state
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [syncingChannelId, setSyncingChannelId] = useState<number | null>(null);
  const [oauthToast, setOauthToast] = useState<string | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const loadIntegrationsStatus = useCallback(async () => {
    try {
      const token = await getIdToken();
      if (!token) {
        setIntegrations(null);
        setIntegrationsError(null);
        return;
      }
      const res = await fetch('/api/integrations/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Unable to load integration status.');
      }
      setIntegrations(data as IntegrationStatusResponse);
      setIntegrationsError(null);
    } catch (err) {
      setIntegrationsError(
        err instanceof Error ? err.message : 'Unable to load integration status.'
      );
    }
  }, [getIdToken]);

  const loadAnalytics = useCallback(
    async (
      preset: DateRangePreset,
      start?: string,
      end?: string,
      isOAuthConnected?: boolean
    ) => {
      if (!user || !isOAuthConnected) {
        setAnalyticsError(null);
        setAnalytics(buildDemoAnalyticsResponse(preset, start, end));
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setAnalyticsError('Sign in again to load live YouTube analytics. Showing demonstration data.');
        setAnalytics(buildDemoAnalyticsResponse(preset, start, end));
        return;
      }

      setAnalyticsLoading(true);
      try {
        const params = new URLSearchParams({ range: preset });
        if (preset === 'custom' && start && end) {
          params.set('startDate', start);
          params.set('endDate', end);
        }
        const res = await fetch(`/api/youtube/analytics?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Unable to load live YouTube analytics.');
        }
        if (data?.isLive) {
          setAnalyticsError(null);
          setAnalytics(data as ChannelAnalyticsResponse);
        } else {
          setAnalyticsError('YouTube is not connected for live analytics. Showing demonstration data.');
          setAnalytics(buildDemoAnalyticsResponse(preset, start, end));
        }
      } catch (err) {
        setAnalyticsError(
          `${err instanceof Error ? err.message : 'Unable to load live YouTube analytics.'} Figures below may be from the previous range.`
        );
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [user, getIdToken]
  );

  const loadAudience = useCallback(
    async (rangeKey: string, forceRefresh = false, isOAuthConnected?: boolean) => {
      if (!user || !isOAuthConnected) {
        setAudienceData(DEMO_AUDIENCE_INTELLIGENCE);
        return;
      }

      const token = await getIdToken();
      if (!token) {
        setAudienceData(DEMO_AUDIENCE_INTELLIGENCE);
        return;
      }

      setAudienceLoading(true);
      try {
        const params = new URLSearchParams({ range: rangeKey });
        if (forceRefresh) params.set('refresh', 'true');
        const res = await fetch(`/api/youtube/audience?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as AudienceIntelligenceResponse;
          if (data.isLive) {
            setAudienceData(data);
          } else {
            setAudienceData(DEMO_AUDIENCE_INTELLIGENCE);
          }
        }
      } catch {
        // retain previous state
      } finally {
        setAudienceLoading(false);
      }
    },
    [user, getIdToken]
  );

  // Refs so changing the Dashboard date range does not reload the whole workspace
  const dateRangeRef = useRef(dateRange);
  dateRangeRef.current = dateRange;
  const customStartRef = useRef(customStartDate);
  customStartRef.current = customStartDate;
  const customEndRef = useRef(customEndDate);
  customEndRef.current = customEndDate;
  const audienceRangeRef = useRef(audienceRange);
  audienceRangeRef.current = audienceRange;

  // Load authenticated PostgreSQL workspace when signed in
  const loadWorkspace = useCallback(async () => {
    await loadIntegrationsStatus();

    if (!user) {
      setChannels([]);
      setActiveChannel(null);
      setVideos(DEMO_IMPORTED_VIDEOS);
      setCampaigns(DEMO_STARTER_CAMPAIGNS);
      setSyncHistory([]);
      setAnalytics(buildDemoAnalyticsResponse(dateRangeRef.current, customStartRef.current, customEndRef.current));
      setAudienceData(DEMO_AUDIENCE_INTELLIGENCE);
      return;
    }

    const token = await getIdToken();
    if (!token) return;

    try {
      const res = await fetch('/api/workspace', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        setAnalyticsError(errData?.error || 'Unable to load your workspace. Dashboard figures may be demonstration data.');
        return;
      }
      const data = await res.json();

      const chList: ConnectedChannelRecord[] = Array.isArray(data.channels)
        ? data.channels
        : [];
      const currentCh: ConnectedChannelRecord | null = data.channel ?? null;

      setChannels(chList);
      setActiveChannel(currentCh);

      const isOAuthConnected = currentCh?.connectionStatus === 'oauth_connected';
      if (isOAuthConnected && Array.isArray(data.videos)) {
        setVideos(data.videos);
      } else {
        setVideos(DEMO_IMPORTED_VIDEOS);
      }

      setCampaigns(Array.isArray(data.campaigns) ? data.campaigns : []);
      setSyncHistory(Array.isArray(data.syncHistory) ? data.syncHistory : []);

      if (Array.isArray(data.analyses)) {
        setAnalysisHistory(data.analyses);
        if (data.analyses.length > 0) {
          setActiveAnalysis((prev) => prev ?? data.analyses[0]);
        }
      }

      await loadAnalytics(dateRangeRef.current, customStartRef.current, customEndRef.current, isOAuthConnected);
      await loadAudience(audienceRangeRef.current, false, isOAuthConnected);
    } catch (err) {
      console.error('Failed to sync workspace:', err);
    }
  }, [
    user,
    getIdToken,
    loadIntegrationsStatus,
    loadAnalytics,
    loadAudience,
  ]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Load unread Stage 4 notification count when signed in
  useEffect(() => {
    if (!user) {
      setUnreadNotifications(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await fetch('/api/stage4/notifications', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && !cancelled) {
          const d = await res.json();
          setUnreadNotifications(Number(d.unreadCount || 0));
        }
      } catch {
        // ignore transient fetch failure
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, getIdToken, activeSection]);

  // Listen for YouTube & Stage 4 Social OAuth popup completion
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) return;
      if (event.data?.type === 'YOUTUBE_OAUTH_SUCCESS') {
        setOauthToast(event.data.message || 'YouTube channel connected!');
        void loadWorkspace();
        setTimeout(() => setOauthToast(null), 5000);
      } else if (event.data?.type === 'YOUTUBE_OAUTH_ERROR') {
        setOauthToast(event.data.message || 'YouTube authorisation failed.');
        setTimeout(() => setOauthToast(null), 6000);
      } else if (event.data?.type === 'SOCIAL_OAUTH_SUCCESS') {
        setOauthToast(event.data.message || 'Social platform connected!');
        setTimeout(() => setOauthToast(null), 5000);
      } else if (event.data?.type === 'SOCIAL_OAUTH_ERROR') {
        setOauthToast(event.data.message || 'Social platform authorisation failed.');
        setTimeout(() => setOauthToast(null), 6000);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadWorkspace]);

  const handleDateRangeChange = useCallback(
    (preset: DateRangePreset, start?: string, end?: string) => {
      setDateRange(preset);
      if (start) setCustomStartDate(start);
      if (end) setCustomEndDate(end);
      const isOAuthConnected = activeChannel?.connectionStatus === 'oauth_connected';
      void loadAnalytics(
        preset,
        start ?? customStartDate,
        end ?? customEndDate,
        isOAuthConnected
      );
    },
    [activeChannel, customStartDate, customEndDate, loadAnalytics]
  );

  const handleOpenVideoReport = useCallback(
    async (
      video:
        | ImportedVideoRecord
        | { youtubeVideoId: string; title: string; thumbnailUrl: string },
      forceRefresh = false
    ) => {
      const matched =
        videos.find((v) => v.youtubeVideoId === video.youtubeVideoId) ||
        ({
          id: video.youtubeVideoId,
          youtubeVideoId: video.youtubeVideoId,
          title: video.title,
          description: '',
          thumbnailUrl: video.thumbnailUrl,
          durationIso: '',
          durationSeconds: 0,
          publishedAt: '',
          viewCount: 0,
          likeCount: 0,
          commentCount: 0,
          privacyStatus: 'public',
          videoUrl: `https://www.youtube.com/watch?v=${video.youtubeVideoId}`,
          isShort: false,
          lastSyncedAt: new Date().toISOString(),
          isDemo: activeChannel?.connectionStatus !== 'oauth_connected',
        } as ImportedVideoRecord);

      setSelectedReportVideo(matched);
      setReportModalOpen(true);
      setReportError(null);

      if (!user || activeChannel?.connectionStatus !== 'oauth_connected' || matched.isDemo) {
        setReportLoading(false);
        setActiveVideoReport(buildDemoVideoPerformanceReport(matched));
        return;
      }

      setReportLoading(true);
      try {
        const token = await getIdToken();
        if (!token) throw new Error('Sign in required to load live video report.');
        const params = new URLSearchParams({ range: '28d' });
        if (forceRefresh) params.set('refresh', 'true');

        const res = await fetch(
          `/api/youtube/videos/${encodeURIComponent(matched.youtubeVideoId)}/report?${params.toString()}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || 'Failed to load video report.');
        }
        setActiveVideoReport(payload as VideoPerformanceReport);
      } catch (err) {
        setReportError(
          err instanceof Error ? err.message : 'Unable to fetch video performance report.'
        );
      } finally {
        setReportLoading(false);
      }
    },
    [user, activeChannel, videos, getIdToken]
  );

  const handleAnalyzeVideo = useCallback(
    async (params: {
      videoUrl: string;
      niche?: string;
      goal?: string;
      nicheTemplateSlug?: string;
      userTranscript?: string;
      uploadedVideoMeta?: { fileName: string; fileSizeMb?: number } | null;
    }) => {
      setAnalyzing(true);
      setAnalyzeError(null);
      try {
        const token = await getIdToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch('/api/analyze-video', {
          method: 'POST',
          headers,
          body: JSON.stringify(params),
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || 'Video analysis failed.');
        }

        const record = payload as Stage3VideoAnalysisPayload;
        setActiveAnalysis(record);
        setAnalysisHistory((prev) => [
          record,
          ...prev.filter((item) => item.id !== record.id),
        ]);
      } catch (err) {
        setAnalyzeError(
          err instanceof Error ? err.message : 'Unable to analyse video.'
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [getIdToken]
  );

  const handleCreateCampaign = useCallback(
    async (payload: CreateCampaignPayload): Promise<GrowthCampaignRecord | null> => {
      if (!user) {
        const localCampaign: GrowthCampaignRecord = {
          id: `session-${Date.now()}`,
          ...payload,
          currentSubscribers: payload.baselineSubscribers,
          videoAttributedSubs: 0,
          status: 'active',
          createdAt: new Date().toISOString(),
          isDemo: false,
        };
        setCampaigns((prev) => [localCampaign, ...prev]);
        return localCampaign;
      }

      const token = await getIdToken();
      if (!token) throw new Error('Please sign in again to save campaigns.');

      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save growth campaign.');
      }
      const created = data as GrowthCampaignRecord;
      setCampaigns((prev) => [created, ...prev]);
      return created;
    },
    [user, getIdToken]
  );

  const handleUpdateCampaignStatus = useCallback(
    async (
      campaign: GrowthCampaignRecord,
      nextStatus: 'active' | 'paused' | 'archived'
    ) => {
      if (!user || typeof campaign.id !== 'number') {
        setCampaigns((prev) =>
          prev.map((c) => (c.id === campaign.id ? { ...c, status: nextStatus } : c))
        );
        return;
      }

      const token = await getIdToken();
      if (!token) throw new Error('Please sign in again to update campaigns.');

      const res = await fetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Unable to update campaign.');
      const updated = data as GrowthCampaignRecord;
      setCampaigns((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    },
    [user, getIdToken]
  );

  const handleDeleteCampaign = useCallback(
    async (campaign: GrowthCampaignRecord) => {
      if (!user || typeof campaign.id !== 'number') {
        setCampaigns((prev) => prev.filter((c) => c.id !== campaign.id));
        return;
      }

      const token = await getIdToken();
      if (!token) throw new Error('Please sign in again to delete campaigns.');

      const res = await fetch(`/api/campaigns/${campaign.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Unable to delete campaign.');
      }
      setCampaigns((prev) => prev.filter((c) => c.id !== campaign.id));
    },
    [user, getIdToken]
  );

  const handleConnectHandle = useCallback(
    async (channelInput: string) => {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in with Google first.');
      const res = await fetch('/api/youtube/connect-handle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ channelInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save handle.');
      await loadWorkspace();
    },
    [getIdToken, loadWorkspace]
  );

  const handleStartYouTubeOAuth = useCallback(
    async (mode: 'connect' | 'add' | 'reconnect'): Promise<string | null> => {
      const token = await getIdToken();
      if (!token) return 'Sign in with Google first to authorise your YouTube channel.';
      const res = await fetch(`/api/youtube/oauth/url?mode=${mode}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        return (
          data.error ||
          'Google OAuth credentials are not configured on the server yet. See STAGE-2-SETUP.md.'
        );
      }
      const popup = window.open(data.url, 'youtube_oauth_popup', 'width=620,height=720');
      if (!popup) {
        return 'Popup was blocked by your browser. Allow popups for this site to authorise YouTube.';
      }
      return null;
    },
    [getIdToken]
  );

  const handleSwitchChannel = useCallback(
    async (channelDbId: number) => {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(`/api/youtube/channels/${channelDbId}/switch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await loadWorkspace();
      }
    },
    [getIdToken, loadWorkspace]
  );

  const handleSyncChannel = useCallback(
    async (channelDbId: number, retry = false): Promise<string | null> => {
      const token = await getIdToken();
      if (!token) return 'Sign in with Google to synchronise your channel.';
      setSyncingChannelId(channelDbId);
      try {
        const res = await fetch(`/api/youtube/channels/${channelDbId}/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ retry }),
        });
        const data = await res.json();
        if (!res.ok) {
          return data.error || 'Synchronisation failed.';
        }
        await loadWorkspace();
        return null;
      } catch {
        return 'Internet connection failure while contacting the server.';
      } finally {
        setSyncingChannelId(null);
      }
    },
    [getIdToken, loadWorkspace]
  );

  const handleDisconnectChannel = useCallback(
    async (channelDbId: number) => {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(`/api/youtube/channels/${channelDbId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await loadWorkspace();
      }
    },
    [getIdToken, loadWorkspace]
  );

  const handleUpdateSchedule = useCallback(
    async (channelDbId: number, syncFrequency: SyncFrequency) => {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(`/api/youtube/channels/${channelDbId}/schedule`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ syncFrequency }),
      });
      if (res.ok) {
        await loadWorkspace();
      }
    },
    [getIdToken, loadWorkspace]
  );

  const handleTestConnection = useCallback(async () => {
    const token = await getIdToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/integrations/test-connection', {
      method: 'POST',
      headers,
    });
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.checks)) {
      throw new Error(
        res.status === 401
          ? 'Sign in again to run the connection test.'
          : 'Connection test returned an unreadable response.'
      );
    }
    await loadIntegrationsStatus();
    return data;
  }, [getIdToken, loadIntegrationsStatus]);

  const handleOpenAiHubTab = useCallback((tab: 'analyzer' | 'manager' | 'assistant') => {
    setAiHubTab(tab);
    setActiveSection('ai-growth-agent');
  }, []);

  const breadcrumb = findNavLabel(activeSection);
  const isOAuthLive = activeChannel?.connectionStatus === 'oauth_connected';

  const renderMainContent = () => {
    switch (activeSection) {
      case 'dashboard':
        return (
          <DashboardView
            channel={activeChannel}
            analytics={analytics}
            analyticsLoading={analyticsLoading}
            analyticsError={analyticsError}
            dateRange={dateRange}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            onDateRangeChange={handleDateRangeChange}
            videos={videos}
            syncingChannel={syncingChannelId === activeChannel?.id}
            onSyncActiveChannel={async () => {
              if (!activeChannel) return 'No active channel to synchronise.';
              return handleSyncChannel(activeChannel.id);
            }}
            videoUrlInput={videoUrlInput}
            onVideoUrlChange={setVideoUrlInput}
            analyzing={analyzing}
            analyzeError={analyzeError}
            activeAnalysis={activeAnalysis}
            analysisHistory={analysisHistory}
            onAnalyzeVideo={handleAnalyzeVideo}
            onSelectAnalysis={setActiveAnalysis}
            onOpenAiHubTab={handleOpenAiHubTab}
            onOpenVideoReport={(v) => void handleOpenVideoReport(v)}
            campaigns={campaigns}
            isSignedIn={Boolean(user)}
            onCreateCampaign={handleCreateCampaign}
            onUpdateCampaignStatus={handleUpdateCampaignStatus}
            onDeleteCampaign={handleDeleteCampaign}
            onNavigate={setActiveSection}
            onRequireSignIn={() => void signInWithGoogle()}
          />
        );
      case 'ai-growth-agent':
        return (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#F4F4F7]">
                  AI Growth Engine
                </h1>
                <p className="mt-1 text-sm text-[#9696AA]">
                  Advanced video scoring, 8 coordinated specialist agents, 13 niche templates, and your channel-aware AI Growth Assistant.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#242432] bg-[#0F0F16] p-1 self-start">
                {(
                  [
                    { id: 'analyzer', label: 'Video Analyser & Score', icon: Sparkles },
                    { id: 'manager', label: 'AI Growth Manager', icon: Bot },
                    { id: 'assistant', label: 'AI Assistant Chat', icon: MessageSquare },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAiHubTab(t.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        aiHubTab === t.id
                          ? 'bg-violet-600 text-white'
                          : 'text-[#9696AA] hover:text-white'
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {aiHubTab === 'analyzer' && (
              <VideoAnalyzerPanel
                videoUrlInput={videoUrlInput}
                onVideoUrlChange={setVideoUrlInput}
                analyzing={analyzing}
                error={analyzeError}
                activeAnalysis={activeAnalysis}
                history={analysisHistory}
                onAnalyze={handleAnalyzeVideo}
                onSelectHistory={setActiveAnalysis}
                onOpenOwnedReport={(vidId) =>
                  void handleOpenVideoReport({
                    youtubeVideoId: vidId,
                    title: activeAnalysis?.videoTitle || `Video ${vidId}`,
                    thumbnailUrl: activeAnalysis?.thumbnailUrl || '',
                  })
                }
                onCreateCampaignFromVideo={() => setActiveSection('growth-campaigns')}
                compactHeader
              />
            )}

            {aiHubTab === 'manager' && (
              <AiGrowthManagerView
                isSignedIn={Boolean(user)}
                activeChannel={activeChannel}
                getIdToken={getIdToken}
                onSignIn={() => void signInWithGoogle()}
              />
            )}

            {aiHubTab === 'assistant' && (
              <AiGrowthAssistantPanel
                isSignedIn={Boolean(user)}
                activeChannel={activeChannel}
                getIdToken={getIdToken}
                onNavigate={setActiveSection}
              />
            )}
          </div>
        );
      case 'connect-youtube':
        return (
          <ConnectYouTubeView
            activeChannel={activeChannel}
            channels={channels}
            syncHistory={syncHistory}
            integrations={integrations}
            isSignedIn={Boolean(user)}
            syncingChannelId={syncingChannelId}
            onSignIn={() => void signInWithGoogle()}
            onConnectHandle={handleConnectHandle}
            onStartOAuth={handleStartYouTubeOAuth}
            onSwitchChannel={handleSwitchChannel}
            onSyncChannel={handleSyncChannel}
            onDisconnectChannel={handleDisconnectChannel}
            onUpdateSchedule={handleUpdateSchedule}
          />
        );
      case 'my-videos':
        return (
          <MyVideosView
            videos={videos}
            isLive={isOAuthLive}
            onOpenReport={(v) => void handleOpenVideoReport(v)}
            onAnalyzeVideoUrl={(url) => {
              setVideoUrlInput(url);
              setAiHubTab('analyzer');
              setActiveSection('ai-growth-agent');
              void handleAnalyzeVideo({ videoUrl: url });
            }}
            onNavigate={setActiveSection}
          />
        );
      case 'subscriber-growth':
        return (
          <div className="space-y-8">
            <ChannelGrowthAnalyticsView
              mode="subscriber-growth"
              analytics={analytics}
              analyticsLoading={analyticsLoading}
              analyticsError={analyticsError}
              dateRange={dateRange}
              customStartDate={customStartDate}
              customEndDate={customEndDate}
              onDateRangeChange={handleDateRangeChange}
              onOpenVideoReport={(v) => void handleOpenVideoReport(v)}
              onNavigate={setActiveSection}
            />
            <SubscriberConversionView getIdToken={getIdToken} />
          </div>
        );
      case 'analytics':
        return (
          <ChannelGrowthAnalyticsView
            mode="analytics"
            analytics={analytics}
            analyticsLoading={analyticsLoading}
            analyticsError={analyticsError}
            dateRange={dateRange}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            onDateRangeChange={handleDateRangeChange}
            onOpenVideoReport={(v) => void handleOpenVideoReport(v)}
            onNavigate={setActiveSection}
          />
        );
      case 'audience-finder':
        return (
          <AudienceFinderView
            data={audienceData}
            range={audienceRange}
            loading={audienceLoading}
            onRangeChange={(next) => {
              setAudienceRange(next);
              void loadAudience(next, false, isOAuthLive);
            }}
            onRefresh={() => void loadAudience(audienceRange, true, isOAuthLive)}
            onNavigate={setActiveSection}
            getIdToken={getIdToken}
          />
        );
      case 'viral-trends':
        return <ViralTrendsView getIdToken={getIdToken} />;
      case 'competitor-analysis':
        return (
          <CompetitorResearchView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
          />
        );
      case 'seo-studio':
        return (
          <SeoAndKeywordStudioView
            isSignedIn={Boolean(user)}
            videos={videos}
            getIdToken={getIdToken}
          />
        );
      case 'growth-campaigns':
        return (
          <div className="space-y-8">
            <GrowthCampaignsView
              channel={activeChannel}
              importedVideos={videos}
              campaigns={campaigns}
              isSignedIn={Boolean(user)}
              onCreateCampaign={handleCreateCampaign}
              onUpdateStatus={handleUpdateCampaignStatus}
              onDeleteCampaign={handleDeleteCampaign}
              onRequireSignIn={() => void signInWithGoogle()}
            />
            <AiCampaignPlanPanel
              campaigns={campaigns}
              videos={videos}
              isSignedIn={Boolean(user)}
              getIdToken={getIdToken}
            />
          </div>
        );
      case 'ai-agent-manager':
        return (
          <AiProviderSettingsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'api-settings':
        return (
          <ApiSettingsView
            integrations={integrations}
            integrationsError={integrationsError}
            isSignedIn={Boolean(user)}
            onSignIn={() => void signInWithGoogle()}
            activeChannel={activeChannel}
            onTestConnection={handleTestConnection}
          />
        );
      case 'ai-auto-promotion':
        return (
          <AiAutoPromotionView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            videos={videos}
            activeChannel={activeChannel}
            onNavigate={(sec) => setActiveSection(sec)}
          />
        );
      case 'promotion-campaigns':
        return (
          <PromotionCampaignsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'social-connections':
        return (
          <SocialConnectionsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'social-media-promotion':
        return (
          <PromotionalContentStudioView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            videos={videos}
            onOpenCalendar={() => setActiveSection('content-calendar')}
          />
        );
      case 'content-calendar':
        return (
          <CampaignCalendarView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'community-research':
        return (
          <CommunityResearchView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'smart-landing-pages':
        return (
          <SmartLandingPagesView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            videos={videos}
            activeChannel={activeChannel}
          />
        );
      case 'subscription-links':
        return (
          <SubscriptionLinksView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            activeChannel={activeChannel}
          />
        );
      case 'creator-collaborations':
        return (
          <CreatorCollaborationsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'organic-growth':
        return <OrganicGrowthModeView onNavigate={setActiveSection} />;
      case 'paid-promotion':
        return (
          <PaidPromotionView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            videos={videos}
          />
        );
      case 'campaign-analytics':
        return (
          <CampaignAnalyticsFunnelView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'automation-controls':
        return (
          <AutomationControlsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'notifications':
        return (
          <NotificationCentreView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onUnreadCountChange={setUnreadNotifications}
          />
        );
      case 'ai-video-studio':
        return (
          <AiVideoStudioHubView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            youtubeVideos={videos}
            onNavigate={setActiveSection}
          />
        );
      case 'ai-shorts-creator':
        return (
          <AiShortsCreatorView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            youtubeVideos={videos}
            onNavigate={setActiveSection}
          />
        );
      case 'video-editor':
        return (
          <CapCutVideoEditorView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'movie-trailer-creator':
        return (
          <MovieTrailerCreatorView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
          />
        );
      case 'thumbnail-studio':
        return (
          <ThumbnailStudioView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'subtitle-generator':
        return (
          <SubtitleGeneratorView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'voiceover-studio':
        return (
          <VoiceoverStudioView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'audio-studio':
        return (
          <AudioStudioView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'brand-kits':
        return (
          <BrandKitsView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'media-library':
        return (
          <MediaLibraryView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
            videos={videos}
          />
        );
      case 'rendering-manager':
        return (
          <RenderingManagerView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'export-manager':
        return (
          <ExportManagerView
            isSignedIn={Boolean(user)}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      // Stage 6: Fully Autonomous AI Growth Agents (15 Views)
      case 'master-growth-manager':
        return (
          <MasterGrowthManagerView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'agent-control-centre':
        return (
          <AgentControlCentreView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'one-click-campaign':
        return (
          <OneClickCampaignView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'organic-autopilot':
        return (
          <OrganicAutopilotView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'workflow-builder':
        return (
          <VisualWorkflowBuilderView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'campaign-memory':
        return (
          <CampaignMemoryView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'background-jobs':
        return (
          <BackgroundJobsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'subscriber-goals':
        return (
          <SubscriberGoalsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'stage6-content-calendar':
        return (
          <Stage6ContentCalendarView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'approval-centre':
        return (
          <ApprovalCentreView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'daily-reports':
        return (
          <DailyReportsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'weekly-reports':
        return (
          <WeeklyReportsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'agent-activity':
        return (
          <AgentActivityView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'ai-cost-monitor':
        return (
          <AiCostMonitorView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'automation-settings':
        return (
          <AutomationSettingsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'ai-browser-agent':
        return (
          <Stage9BrowserWorkspaceView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'connected-websites':
        return (
          <ConnectedWebsitesView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'browser-workflows':
        return (
          <BrowserWorkflowsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'browser-schedules':
        return (
          <BrowserSchedulesAndMemoryView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'browser-activity':
        return (
          <BrowserActivityAndDownloadsView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'creative-browser-hub':
        return (
          <CreativeBrowserHubView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'admin-browser-control':
        return (
          <AdminBrowserControlView
            isAuthenticated={Boolean(user)}
            getAuthToken={getIdToken}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'marketplace-home':
      case 'marketplace-browse':
      case 'marketplace-categories':
      case 'marketplace-ai-apps':
      case 'marketplace-courses':
      case 'marketplace-bundles':
      case 'marketplace-free':
      case 'marketplace-purchases':
      case 'marketplace-wishlist':
      case 'marketplace-cart':
      case 'marketplace-become-seller':
      case 'marketplace-storefront':
        return (
          <Stage10MarketplaceCustomer
            activeSection={activeSection}
            isSignedIn={Boolean(user)}
            userEmail={user?.email ?? undefined}
            initialStorefrontSlug={initialStorefrontSlug}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'seller-dashboard':
      case 'seller-products':
      case 'seller-create-product':
      case 'seller-bundles':
      case 'seller-courses':
      case 'seller-subscriptions':
      case 'seller-orders':
      case 'seller-customers':
      case 'seller-earnings':
      case 'seller-payouts':
      case 'seller-discounts':
      case 'seller-affiliates':
      case 'seller-promotion':
      case 'seller-messages':
      case 'seller-storefront-settings':
        return (
          <Stage10SellerCentre
            activeSection={activeSection}
            isSignedIn={Boolean(user)}
            onRequireSignIn={() => void signInWithGoogle()}
            onNavigate={setActiveSection}
          />
        );
      case 'admin-marketplace-overview':
      case 'admin-marketplace-sellers':
      case 'admin-marketplace-applications':
      case 'admin-marketplace-moderation':
      case 'admin-marketplace-categories':
      case 'admin-marketplace-transactions':
      case 'admin-marketplace-commissions':
      case 'admin-marketplace-payouts':
      case 'admin-marketplace-refunds':
      case 'admin-marketplace-reports':
      case 'admin-marketplace-settings':
        return (
          <Stage10AdminMarketplace
            activeSection={activeSection}
            isSignedIn={Boolean(user)}
            onRequireSignIn={() => void signInWithGoogle()}
          />
        );
      case 'mobile-companion-hub':
        return (
          <Stage11MobileCompanionHub
            isSignedIn={Boolean(user)}
            onRequireSignIn={() => void signInWithGoogle()}
          />
        );
      case 'content-factory-hub':
        return (
          <Stage12ContentFactory
            isSignedIn={Boolean(user)}
            onRequireSignIn={() => void signInWithGoogle()}
          />
        );
      case 'admin-content-factory':
        return (
          <Stage12AdminControlCentre
            getIdToken={getIdToken}
            isSignedIn={Boolean(user)}
            onRequireSignIn={() => void signInWithGoogle()}
          />
        );
      case 'account-settings':
        return (
          <AccountSettingsView
            userEmail={user?.email ?? null}
            userDisplayName={user?.displayName ?? null}
            userPhotoUrl={user?.photoURL ?? null}
            isSignedIn={Boolean(user)}
            authError={authError}
            getIdToken={getIdToken}
            onSignIn={() => void signInWithGoogle()}
            onSignOut={() => void signOutUser()}
          />
        );
      default:
        return (
          <RoadmapModuleView
            moduleId={activeSection}
            onNavigate={setActiveSection}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0B0F] text-[#F4F4F7] flex">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        channelTitle={activeChannel?.channelTitle ?? null}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual SaaS Top Header */}
        <header className="sticky top-0 z-30 h-16 border-b border-[#21212F] bg-[#0B0B0F]/95 backdrop-blur-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#242432] bg-[#13131A] text-[#D4D4E0] hover:text-white cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-[#7D7D94] whitespace-nowrap">
                {breadcrumb.group}
              </span>
              <span className="hidden sm:inline text-[#4A4A60]" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-[#F4F4F7] truncate">
                {breadcrumb.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />

            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveSection('automation-settings')}
              className="hidden xl:inline-flex border-red-500/35 text-red-200 hover:bg-red-950/40"
              title="Stage 6 Safety Controls & Global Emergency Stop"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
              <span>Safety Stop</span>
            </Button>

            <button
              type="button"
              onClick={() => setActiveSection('notifications')}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#262636] bg-[#13131A] text-[#C8C8DA] hover:text-white hover:border-[#3A3A52] transition-colors cursor-pointer"
              aria-label="Open Notification Centre"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-semibold text-white">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleOpenAiHubTab('assistant')}
              className="hidden md:inline-flex"
            >
              <MessageSquare className="h-3.5 w-3.5 text-violet-400" />
              <span>AI Assistant</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveSection('connect-youtube')}
              className="hidden sm:inline-flex"
            >
              <Youtube className="h-3.5 w-3.5 text-violet-400" />
              <span className="max-w-[160px] truncate">
                {activeChannel
                  ? activeChannel.channelTitle
                  : 'Connect YouTube'}
              </span>
            </Button>

            {authLoading ? (
              <div className="h-9 w-24 rounded-lg bg-[#161620] animate-pulse" />
            ) : user ? (
              <button
                type="button"
                onClick={() => setActiveSection('account-settings')}
                className="flex items-center gap-2.5 rounded-lg border border-[#262636] bg-[#13131A] px-2.5 py-1.5 hover:border-[#3A3A52] transition-colors cursor-pointer"
              >
                <img
                  src={user.photoURL || DEMO_CREATOR_AVATAR}
                  alt={user.displayName || 'Creator'}
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 rounded-full object-cover"
                />
                <span className="hidden md:inline text-xs font-medium text-[#E4E4EC] max-w-[120px] truncate">
                  {user.displayName || user.email}
                </span>
              </button>
            ) : (
              <Button size="sm" onClick={() => void signInWithGoogle()}>
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Button>
            )}
          </div>
        </header>

        <OfflineAndUpdateBanner />

        {oauthToast && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl border border-violet-500/40 bg-violet-600/15 px-4 py-3 text-sm text-violet-100">
            {oauthToast}
          </div>
        )}

        {/* Main Studio Viewport */}
        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-7">
          {renderMainContent()}
        </main>
      </div>

      {/* Individual Video Performance Report Modal */}
      <VideoPerformanceModal
        open={reportModalOpen}
        loading={reportLoading}
        error={reportError}
        report={activeVideoReport}
        onClose={() => setReportModalOpen(false)}
        onRefresh={() => {
          if (selectedReportVideo) {
            void handleOpenVideoReport(selectedReportVideo, true);
          }
        }}
        onAnalyzeWithAI={(url) => {
          setVideoUrlInput(url);
          setActiveSection('ai-growth-agent');
          void handleAnalyzeVideo({ videoUrl: url });
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <CreatorBoostShell />
    </AuthProvider>
  );
}
