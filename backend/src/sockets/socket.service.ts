import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { verifyAdminToken, SESSION_COOKIE_NAME } from '../middleware/auth.middleware';
import { prisma } from '../utils/prisma';
import { sha256 } from '../utils/normalize';

let io: SocketIOServer | null = null;

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(v.join('='));
  }
  return out;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const corsOrigin = process.env.CORS_ORIGIN || '*';
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    },
    path: '/socket.io',
  });

  io.use(async (socket: Socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const adminToken = cookies[SESSION_COOKIE_NAME] || (socket.handshake.auth?.token as string | undefined);
      const deviceToken =
        (socket.handshake.auth?.deviceToken as string | undefined) ||
        (socket.handshake.headers['x-device-token'] as string | undefined);

      if (adminToken) {
        const payload = verifyAdminToken(adminToken);
        if (payload) {
          socket.data.role = 'ADMIN';
          socket.data.adminId = payload.sub;
          return next();
        }
      }

      if (deviceToken) {
        const device = await prisma.device.findUnique({
          where: { tokenHash: sha256(deviceToken) },
        });
        if (device && device.isActive) {
          socket.data.role = 'DEVICE';
          socket.data.deviceId = device.id;
          socket.data.deviceName = device.name;
          return next();
        }
      }

      return next(new Error('Unauthorized socket connection'));
    } catch {
      return next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    if (socket.data.role === 'ADMIN') {
      socket.join('admin');
    } else if (socket.data.role === 'DEVICE' && socket.data.deviceId) {
      socket.join(`device:${socket.data.deviceId}`);
      await prisma.device.update({
        where: { id: socket.data.deviceId },
        data: { lastSeen: new Date() },
      }).catch(() => {});
      io?.to('admin').emit('device:online', {
        deviceId: socket.data.deviceId,
        name: socket.data.deviceName,
        timestamp: new Date().toISOString(),
      });
    }

    socket.on('join:session', (sessionId: string) => {
      if (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length < 64) {
        socket.join(`session:${sessionId}`);
      }
    });

    socket.on('leave:session', (sessionId: string) => {
      if (typeof sessionId === 'string') {
        socket.leave(`session:${sessionId}`);
      }
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'DEVICE' && socket.data.deviceId) {
        io?.to('admin').emit('device:offline', {
          deviceId: socket.data.deviceId,
          name: socket.data.deviceName,
          timestamp: new Date().toISOString(),
        });
      }
    });
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

export function emitToAdmin(event: string, payload: unknown): void {
  io?.to('admin').emit(event, payload);
}

export function emitToSession(sessionId: string, event: string, payload: unknown): void {
  io?.to(`session:${sessionId}`).emit(event, payload);
  io?.to('admin').emit(event, payload);
}
