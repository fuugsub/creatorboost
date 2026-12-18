import 'dotenv/config';
import { startStage5RenderWorker } from './src/server/stage5-worker.ts';
import {
  getStage6WorkerIdentity,
  registerStage6ReportHooks,
  startStage6BackgroundWorker,
  stopStage6BackgroundWorker,
} from './src/server/stage6-worker.ts';
import { generateDailyGrowthReport, generateWeeklyGrowthReport } from './src/server/stage6-reports.ts';

async function main() {
  registerStage6ReportHooks({
    daily: generateDailyGrowthReport,
    weekly: generateWeeklyGrowthReport,
  });

  startStage5RenderWorker();
  startStage6BackgroundWorker();

  const id = getStage6WorkerIdentity();
  console.log(`[CreatorBoost Worker] Started persistent background worker ${id.workerId} (PID ${id.pid}).`);
  console.log('[CreatorBoost Worker] Processing Stage 6 autonomous jobs, schedules, and Stage 5 FFmpeg renders.');
  console.log('[CreatorBoost Worker] Note: On a local computer, background automation runs only while this process and computer remain powered on.');

  const shutdown = async (signal: string) => {
    console.log(`[CreatorBoost Worker] Received ${signal}. Shutting down cleanly...`);
    await stopStage6BackgroundWorker();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[CreatorBoost Worker] Fatal error:', err);
  process.exit(1);
});
