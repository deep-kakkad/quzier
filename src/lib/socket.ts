import { io } from 'socket.io-client';

/** Server for live connections. Empty = same origin (local dev, single-server hosting). */
const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL as string | undefined) || undefined;

export function connectSocket(auth?: Record<string, string>) {
  return io(SOCKET_URL, { transports: ['websocket', 'polling'], auth });
}
