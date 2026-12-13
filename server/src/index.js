import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { connectStore } from './store.js';
import { initRooms, restoreRooms, stats } from './rooms.js';

const PORT = process.env.PORT || 4000;
// Comma-separated list of allowed frontend origins, e.g. https://blind-card.vercel.app
const ORIGINS = (process.env.CLIENT_ORIGIN || '*').split(',').map((s) => s.trim());
const origin = ORIGINS.includes('*') ? true : ORIGINS;

const app = express();
app.use(cors({ origin }));
app.get('/health', (_req, res) => res.json({ ok: true, ...stats() }));

// If the client has been built (client/dist), serve it too, so one Render service can host everything.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const server = http.createServer(app);
const io = new Server(server, { cors: { origin }, pingInterval: 10000, pingTimeout: 8000 });

await connectStore(process.env.MONGODB_URI);
initRooms(io);
await restoreRooms();

server.listen(PORT, () => console.log(`Blind Card server on http://localhost:${PORT}`));
