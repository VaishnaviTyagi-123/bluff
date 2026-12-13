// Room manager: lobby, seats, timers, autoplay and reconnects. All state lives in memory;
// store.js mirrors active rooms to MongoDB when it is configured.
import crypto from 'node:crypto';
import * as engine from './game/engine.js';
import { saveRoom, removeRoom, loadRooms } from './store.js';

const LOBBY_GRACE_MS = 60_000; // a disconnected lobby member is removed after this
const IDLE_ROOM_MS = 10 * 60_000; // a room where nobody is connected is closed after this
const BOT_DELAY_MS = Number(process.env.BOT_DELAY_MS || 1200); // autoplay thinking time

const rooms = new Map(); // code -> room
const names = new Map(); // lowercased username -> room code (unique across all live games)
let io = null;

const clean = (u) => String(u || '').trim().replace(/\s+/g, ' ');
const key = (u) => clean(u).toLowerCase();

function newCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do code = Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join('');
  while (rooms.has(code));
  return code;
}

function validName(u) {
  const n = clean(u);
  if (n.length < 2 || n.length > 16) return 'Username must be 2–16 characters.';
  if (!/^[\p{L}\p{N} _.-]+$/u.test(n)) return 'Use letters, numbers, spaces, _ . - only.';
  return null;
}

function settingsOf(o = {}) {
  const decks = [1, 2, 3].includes(Number(o.decks)) ? Number(o.decks) : 1;
  return { decks, jokers: !!o.jokers };
}

// ---------- broadcasting ----------
function payload(room, member) {
  const g = room.game;
  const seat = g ? g.players.findIndex((p) => p.username === member.username) : null;
  return {
    code: room.code,
    host: room.host,
    settings: room.settings,
    me: member.username,
    members: room.members.map((m) => ({ username: m.username, connected: m.connected })),
    game: g ? engine.viewFor(g, seat === -1 ? null : seat) : null,
    serverNow: Date.now(),
  };
}

function broadcast(room) {
  for (const m of room.members) if (m.socketId) io.to(m.socketId).emit('room', payload(room, m));
}

function persist(room) {
  if (room.game && room.game.phase === 'ended') {
    removeRoom(room.code); // game over: its data is deleted
    return;
  }
  saveRoom(room.code, {
    code: room.code,
    host: room.host,
    settings: room.settings,
    members: room.members.map((m) => ({ username: m.username, token: m.token })),
    game: room.game,
  });
}

function update(room) {
  broadcast(room);
  schedule(room);
  persist(room);
}

// ---------- timers & autoplay ----------
function schedule(room) {
  clearTimeout(room.timer);
  const g = room.game;
  if (!g || g.phase === 'ended') return;
  // Turns have no time limit; only a disconnected player is auto-played after a short pause.
  if (g.phase === 'turn') {
    const m = member(room, g.players[g.turn].username);
    if (m && m.connected) return;
    room.timer = setTimeout(() => {
      if (rooms.get(room.code) !== room || room.game !== g) return;
      engine.botAction(g, g.turn);
      update(room);
    }, BOT_DELAY_MS);
    return;
  }
  if (!g.deadline) return;
  room.timer = setTimeout(() => {
    if (rooms.get(room.code) !== room || room.game !== g) return;
    engine.onTimeout(g);
    update(room);
  }, Math.max(0, g.deadline - Date.now()));
}

// ---------- room lifecycle ----------
const member = (room, username) => room.members.find((m) => key(m.username) === key(username));

function closeRoom(room) {
  clearTimeout(room.timer);
  for (const m of room.members) {
    clearTimeout(m.dropTimer);
    if (names.get(key(m.username)) === room.code) names.delete(key(m.username));
  }
  rooms.delete(room.code);
  removeRoom(room.code);
}

function removeMember(room, username) {
  const m = member(room, username);
  if (!m) return;
  clearTimeout(m.dropTimer);
  room.members = room.members.filter((x) => x !== m);
  if (names.get(key(m.username)) === room.code) names.delete(key(m.username));
  if (!room.members.length) return closeRoom(room);
  if (key(room.host) === key(m.username)) room.host = room.members[0].username;
  update(room);
}

function attach(socket, room, m) {
  m.socketId = socket.id;
  m.connected = true;
  clearTimeout(m.dropTimer);
  room.idleSince = null;
  socket.data.code = room.code;
  socket.data.username = m.username;
  socket.join(room.code);
}

function inRoom(socket) {
  const room = rooms.get(socket.data.code);
  if (!room) return {};
  const m = member(room, socket.data.username);
  if (!m || m.socketId !== socket.id) return {};
  return { room, m };
}

// ---------- socket handlers ----------
export function initRooms(server) {
  io = server;

  io.on('connection', (socket) => {
    const reply = (cb, data) => typeof cb === 'function' && cb(data);

    // Step 1 of the home screen: is this name valid and free? (Join/create check again.)
    socket.on('checkName', ({ username } = {}, cb) => {
      const err = validName(username);
      if (err) return reply(cb, { ok: false, error: err });
      const u = clean(username);
      const cur = inRoom(socket);
      if (names.has(key(u)) && !(cur.m && key(cur.m.username) === key(u))) {
        return reply(cb, { ok: false, error: `“${u}” is already taken by someone playing now. Pick another name.` });
      }
      reply(cb, { ok: true, username: u });
    });

    socket.on('create', ({ username, decks, jokers } = {}, cb) => {
      const err = validName(username);
      if (err) return reply(cb, { ok: false, error: err });
      const u = clean(username);
      leaveCurrent(socket);
      if (names.has(key(u))) return reply(cb, { ok: false, error: 'That username is already playing. Pick another.' });
      const code = newCode();
      const m = { username: u, token: crypto.randomUUID(), socketId: null, connected: false };
      const room = { code, host: u, settings: settingsOf({ decks, jokers }), members: [m], game: null, timer: null };
      rooms.set(code, room);
      names.set(key(u), code);
      attach(socket, room, m);
      reply(cb, { ok: true, code, username: u, token: m.token });
      update(room);
    });

    socket.on('join', ({ code, username } = {}, cb) => {
      const room = rooms.get(String(code || '').trim().toUpperCase());
      if (!room) return reply(cb, { ok: false, error: 'No room with that code.' });
      const err = validName(username);
      if (err) return reply(cb, { ok: false, error: err });
      const u = clean(username);
      const cur = inRoom(socket);
      if (cur.room === room && key(cur.m.username) === key(u)) return reply(cb, { ok: true, code: room.code, username: cur.m.username, token: cur.m.token });
      leaveCurrent(socket);
      if (!rooms.has(room.code)) return reply(cb, { ok: false, error: 'That room has closed.' });
      let m = member(room, u);
      if (m) {
        // Rejoining from another browser: reclaim the seat if it is not in use.
        if (m.connected) return reply(cb, { ok: false, error: 'That username is already connected in this room.' });
      } else {
        if (names.has(key(u))) return reply(cb, { ok: false, error: 'That username is already playing. Pick another.' });
        if (room.game && room.game.phase !== 'ended') return reply(cb, { ok: false, error: 'This game has already started.' });
        if (room.members.length >= engine.MAX_PLAYERS) return reply(cb, { ok: false, error: 'Room is full (8 players).' });
        m = { username: u, token: crypto.randomUUID(), socketId: null, connected: false };
        room.members.push(m);
        names.set(key(u), room.code);
      }
      attach(socket, room, m);
      reply(cb, { ok: true, code: room.code, username: m.username, token: m.token });
      update(room);
    });

    // Same browser coming back: the token saved in localStorage proves who they are.
    socket.on('resume', ({ code, token } = {}, cb) => {
      const room = rooms.get(String(code || '').toUpperCase());
      const m = room && room.members.find((x) => x.token === token);
      if (!m) return reply(cb, { ok: false });
      if (m.socketId && m.socketId !== socket.id) io.to(m.socketId).emit('replaced');
      leaveCurrent(socket);
      attach(socket, room, m);
      reply(cb, { ok: true, code: room.code, username: m.username, token: m.token });
      update(room);
    });

    socket.on('leave', () => {
      const { room, m } = inRoom(socket);
      if (!room) return;
      socket.leave(room.code);
      socket.data.code = null;
      if (room.game && room.game.phase !== 'ended') {
        // Mid-game: autoplay takes the seat; the player can come back with code + username.
        m.socketId = null;
        m.connected = false;
        return update(room);
      }
      removeMember(room, m.username);
    });

    socket.on('settings', (s = {}) => {
      const { room, m } = inRoom(socket);
      if (!room || room.host !== m.username || (room.game && room.game.phase !== 'ended')) return;
      room.settings = settingsOf(s);
      update(room);
    });

    socket.on('kick', ({ username } = {}) => {
      const { room, m } = inRoom(socket);
      if (!room || room.host !== m.username || (room.game && room.game.phase !== 'ended')) return;
      const target = member(room, username);
      if (!target || target === m) return;
      if (target.socketId) {
        io.to(target.socketId).emit('kicked');
        io.sockets.sockets.get(target.socketId)?.leave(room.code);
      }
      removeMember(room, target.username);
    });

    socket.on('start', (_, cb) => {
      const { room, m } = inRoom(socket);
      if (!room) return reply(cb, { ok: false, error: 'Not in a room.' });
      if (room.host !== m.username) return reply(cb, { ok: false, error: 'Only the room creator can start.' });
      if (room.game && room.game.phase !== 'ended') return reply(cb, { ok: false, error: 'Game already running.' });
      const n = room.members.length;
      if (n < engine.MIN_PLAYERS || n > engine.MAX_PLAYERS) return reply(cb, { ok: false, error: `Need ${engine.MIN_PLAYERS}–${engine.MAX_PLAYERS} players (have ${n}).` });
      room.game = engine.createGame({ usernames: room.members.map((x) => x.username), ...room.settings });
      reply(cb, { ok: true });
      update(room);
    });

    // "Play again": back to the lobby with the same group; the old game is discarded.
    socket.on('playAgain', () => {
      const { room, m } = inRoom(socket);
      if (!room || room.host !== m.username || !room.game || room.game.phase !== 'ended') return;
      room.game = null;
      update(room);
    });

    const act = (fn) => (data = {}, cb) => {
      const { room, m } = inRoom(socket);
      if (!room || !room.game) return reply(cb, { ok: false, error: 'No game running.' });
      const seat = room.game.players.findIndex((p) => p.username === m.username);
      const res = fn(room.game, seat, data);
      reply(cb, res);
      if (res.ok) update(room);
    };
    socket.on('throw', act((g, seat, d) => engine.throwCards(g, seat, d.cardIds, d.rank)));
    socket.on('pass', act((g, seat) => engine.pass(g, seat)));
    socket.on('check', act((g, seat) => engine.check(g, seat)));

    socket.on('disconnect', () => {
      const { room, m } = inRoom(socket);
      if (!room) return;
      m.socketId = null;
      m.connected = false;
      if (!room.game || room.game.phase === 'ended') {
        m.dropTimer = setTimeout(() => rooms.get(room.code) === room && !m.connected && removeMember(room, m.username), LOBBY_GRACE_MS);
      }
      if (room.members.every((x) => !x.connected)) room.idleSince = Date.now();
      update(room); // in a game, autoplay takes over straight away
    });
  });

  // Close rooms nobody has been connected to for a while.
  setInterval(() => {
    for (const room of rooms.values()) {
      if (room.members.every((x) => !x.connected) && room.idleSince && Date.now() - room.idleSince > IDLE_ROOM_MS) closeRoom(room);
    }
  }, 60_000).unref();
}

function leaveCurrent(socket) {
  const { room, m } = inRoom(socket);
  if (!room) return;
  socket.leave(room.code);
  m.socketId = null;
  m.connected = false;
  if (!room.game || room.game.phase === 'ended') removeMember(room, m.username);
  else update(room);
}

// After a server restart, bring back rooms saved in MongoDB. Everyone starts disconnected
// (autoplay) until they reconnect; timers restart from now.
export async function restoreRooms() {
  const saved = await loadRooms();
  for (const d of saved) {
    if (!d || rooms.has(d.code)) continue;
    const room = {
      code: d.code,
      host: d.host,
      settings: d.settings,
      members: d.members.map((m) => ({ ...m, socketId: null, connected: false })),
      game: d.game,
      timer: null,
      idleSince: Date.now(),
    };
    if (room.game && room.game.deadline) room.game.deadline = Date.now() + engine.REVEAL_MS;
    rooms.set(room.code, room);
    for (const m of room.members) names.set(key(m.username), room.code);
    schedule(room);
  }
  if (saved.length) console.log(`[rooms] Restored ${saved.length} room(s).`);
}

export const stats = () => ({ rooms: rooms.size, players: names.size });
