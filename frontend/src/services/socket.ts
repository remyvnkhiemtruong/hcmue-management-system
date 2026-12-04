import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    const deviceToken = localStorage.getItem('hcmue_device_token') || undefined;
    socket = io('/', {
      path: '/socket.io',
      withCredentials: true,
      auth: deviceToken ? { deviceToken } : undefined,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
    });
  }
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
