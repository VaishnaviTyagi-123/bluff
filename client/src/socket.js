import { io } from 'socket.io-client';

const URL = import.meta.env.VITE_SERVER_URL || undefined; // undefined = same origin (dev proxy)
export const socket = io(URL, { transports: ['websocket', 'polling'] });

export const send = (event, data) =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false, error: 'Server did not respond. Check your connection.' }), 8000);
    socket.emit(event, data, (res) => {
      clearTimeout(t);
      resolve(res || { ok: true });
    });
  });

const KEY = 'blindcard.session';
export const session = {
  get() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
  },
  set(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {}
  },
  clear() {
    try { localStorage.removeItem(KEY); } catch {}
  },
};
