// End-to-end simulation: starts the real server with fast timers and plays full games
// over Socket.IO with 5 clients, including disconnects (autoplay) and resumes.
// Run: npm run sim
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const PORT = 4107;
const URL = `http://localhost:${PORT}`;
const srv = spawn(process.execPath, ['src/index.js'], {
  env: { ...process.env, PORT, MONGODB_URI: '', TURN_MS: 800, CHECK_MS: 150, REVEAL_MS: 150, BOT_DELAY_MS: 60 },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('server on') && r()));

const emit = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m); srv.kill(); process.exit(1); };

function client(name) {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  const c = { name, s, state: null, token: null, code: null };
  s.on('room', (st) => { c.state = st; play(c); });
  return c;
}

function play(c) {
  const g = c.state.game;
  if (!g || g.phase === 'ended' || c.busy) return;
  const me = g.me;
  c.busy = true;
  setTimeout(async () => {
    c.busy = false;
    const g = c.state.game;
    if (!g) return;
    if (g.phase === 'check' && g.lastThrow && g.lastThrow.seat !== me && Math.random() < 0.08) await emit(c.s, 'check');
    else if (g.phase === 'turn' && g.turn === me) {
      const r = Math.random();
      if (g.round.rank && r < 0.15) await emit(c.s, 'check');
      else if (g.round.rank && r < 0.35) await emit(c.s, 'pass');
      else {
        const k = 1 + Math.floor(Math.random() * Math.min(3, g.hand.length));
        await emit(c.s, 'throw', { cardIds: g.hand.slice(0, k).map((x) => x.id), rank: g.round.rank || 'K' });
      }
    }
  }, 20);
}

const names = ['Asha', 'Bilal', 'Chetan', 'Divya', 'Esha'];
const cs = names.map(client);
await wait(300);
const res = await emit(cs[0].s, 'create', { username: 'Asha', decks: 2, jokers: true });
if (!res.ok) fail('create ' + res.error);
cs[0].token = res.token;
const code = res.code;
for (const c of cs.slice(1)) {
  const r = await emit(c.s, 'join', { code, username: c.name });
  if (!r.ok) fail('join ' + r.error);
  c.token = r.token;
}
// duplicate username across the site is refused
const dup = client('x');
await wait(100);
const d = await emit(dup.s, 'join', { code, username: 'bilal' });
if (d.ok) fail('duplicate username allowed');
const d2 = await emit(dup.s, 'create', { username: 'BILAL' });
if (d2.ok) fail('duplicate username allowed across rooms');
dup.s.close();

const st = await emit(cs[0].s, 'start');
if (!st.ok) fail('start ' + st.error);
await wait(200);
const g0 = cs[1].state.game;
console.log('dealt', g0.hand.length, 'each, out:', g0.out.length, 'jokers:', g0.jokerTotal);
if (cs[1].state.game.hand.some((x) => cs[2].state.game.hand.find((y) => y.id === x.id))) fail('hands overlap');

// Disconnect Chetan mid-game: autoplay takes over; then resume from "another browser" with code+name.
await wait(1500);
cs[2].s.close();
await wait(1500);
const back = client('Chetan');
await wait(100);
const rj = await emit(back.s, 'join', { code, username: 'Chetan' });
if (!rj.ok) fail('rejoin ' + rj.error);
cs[2] = back;
console.log('Chetan rejoined with', back.state?.game?.hand.length, 'cards');

// Divya refreshes: same browser resume with token
cs[3].s.close();
await wait(500);
const ref = client('Divya');
await wait(100);
const rs = await emit(ref.s, 'resume', { code, token: cs[3].token });
if (!rs.ok) fail('resume');
cs[3] = ref;

const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  await wait(250);
  const g = cs[0].state.game;
  if (g.phase === 'ended') {
    console.log('Game over. 1st:', g.players[g.winners[0]].username, '2nd:', g.players[g.winners[1]].username);
    console.log('removed piles:', g.removed.join(','), ' log tail:', g.log.slice(-3).map((l) => l.text).join(' | '));
    cs[0].s.emit('playAgain');
    await wait(200);
    if (cs[1].state.game !== null) fail('play again did not reset');
    console.log('Play again → back in lobby with', cs[1].state.members.length, 'players');
    console.log('ALL GOOD');
    srv.kill();
    process.exit(0);
  }
}
fail('game did not finish in time');
