import 'express-async-errors';
import 'dotenv/config';
import http from 'http';
import { createApp } from './app';
import { initSocketServer } from './sockets/socket.service';
import { startAttendanceSessionScheduler } from './services/session-scheduler.service';
import { prisma } from './utils/prisma';

const PORT = Number(process.env.PORT || 3000);

const app = createApp();
const server = http.createServer(app);
initSocketServer(server);
startAttendanceSessionScheduler();

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[HCMUE MS] Backend server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
});

process.on('unhandledRejection', (reason) => {
  console.error('[HCMUE MS] Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[HCMUE MS] Uncaught Exception:', err);
  // Exit with non-zero so systemd restarts cleanly in a known good state
  setTimeout(() => process.exit(1), 500).unref();
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[HCMUE MS] Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    try {
      await prisma.$disconnect();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
