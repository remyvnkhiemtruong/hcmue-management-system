import 'dotenv/config';
import http from 'http';
import { createApp } from './app';
import { initSocketServer } from './sockets/socket.service';
import { startAttendanceSessionScheduler } from './services/session-scheduler.service';

const PORT = Number(process.env.PORT || 3000);

const app = createApp();
const server = http.createServer(app);
initSocketServer(server);
startAttendanceSessionScheduler();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[HCMUE MS] Backend server listening on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
});
