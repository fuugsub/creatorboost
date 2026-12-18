import 'dotenv/config';
import { detectChromiumExecutablePath, getBrowserWorkerId } from './src/server/stage9-playwright.ts';
import { startStage9BrowserWorker, stopStage9BrowserWorker } from './src/server/stage9-worker.ts';

const workerType = process.platform === 'win32' ? 'windows_local' : 'embedded_server';
const chromiumInfo = detectChromiumExecutablePath();

console.log('===============================================================');
console.log(' CreatorBoost AI — Stage 9 Dedicated Browser Automation Worker');
console.log('===============================================================');
console.log(`Worker ID : ${getBrowserWorkerId()}`);
console.log(`Platform  : ${process.platform} (${workerType})`);
console.log(`Chromium  : ${chromiumInfo.available ? chromiumInfo.path : chromiumInfo.note}`);
console.log('Mode      : CPU-only isolated sessions (no public debug ports)');
console.log('Stop      : Press Ctrl + C to shut down safely.');
console.log('===============================================================');

startStage9BrowserWorker(workerType);

async function shutdown(signal: string) {
  console.log(`\nReceived ${signal}. Closing browser sessions safely...`);
  await stopStage9BrowserWorker();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
