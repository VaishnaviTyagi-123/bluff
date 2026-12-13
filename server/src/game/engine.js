// Blind Card rules engine. Pure game logic: no sockets, no timers.
// Every action takes the game state, mutates it, and returns { ok } or { ok:false, error }.
// The room manager reads `state.deadline` and calls `onTimeout` when it passes.
import { buildDeck, shuffle, sortHand, RANKS, JOKER } from './deck.js';

const env = (k, d) => Number((typeof process !== 'undefined' && process.env[k]) || d);
export const TURN_MS = env('TURN_MS', 15000); // a player's turn
export const CHECK_MS = env('CHECK_MS', 3000); // window after a throw where anyone may press Check
export const REVEAL_MS = env('REVEAL_MS', 3000); // how long a check result stays on screen
export const LATE_CHECK_MS = env('LATE_CHECK_MS', 1500); // presses this soon after the winning check are still timed and shown
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 8;

const fail = (error) => ({ ok: false, error });
const OK = { ok: true };

export function createGame({ usernames, decks = 1, jokers = false, rand = Math.random, now = Date.now() }) {
  if (usernames.length < MIN_PLAYERS || usernames.length > MAX_PLAYERS) throw new Error(`Need ${MIN_PLAYERS}-${MAX_PLAYERS} players`);
  if (![1, 2, 3].includes(decks)) throw new Error('Decks must be 1, 2 or 3');

  const cards = shuffle(buildDeck(decks, jokers), rand);
  const n = usernames.length;
  const per = Math.floor(cards.length / n);
  const players = usernames.map((username, i) => ({
    username,
    hand: sortHand(cards.slice(i * per, (i + 1) * per)),
    place: null,
  }));
  const out = sortHand(cards.slice(n * per));
  const jokerTotal = jokers ? decks * 2 : 0;

  const s = {
    decks,
    jokers,
    players,
    out,
    jokerTotal,
    maxPerThrow: 4 * decks + jokerTotal,
    pile: [],
    round: { rank: null, claims: [] },
    lastThrow: null,
    lastThrower: null,
    passes: 0,
    pendingFinish: null,
    phase: 'turn',
    turn: Math.floor(rand() * n),
    deadline: now + TURN_MS,
    reveal: null,
    winners: [],
    removed: [],
    log: [],
    seq: 0,
  };
  log(s, `Cards dealt: ${per} each, ${out.length} out.`);
  log(s, `${name(s, s.turn)} starts.`);
  return s;
}

// ---------- helpers ----------
function log(s, text) {
  s.log.push({ id: ++s.seq, text });
  if (s.log.length > 60) s.log.shift();
}
const name = (s, seat) => s.players[seat].username;
const isActive = (s, seat) => s.players[seat].place === null;

export function nextActive(s, seat) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const j = (seat + k) % n;
    if (isActive(s, j)) return j;
  }
  return seat;
}

function startRound(s, leader, now) {
  if (!isActive(s, leader)) leader = nextActive(s, leader);
  s.round = { rank: null, claims: [] };
  s.lastThrow = null;
  s.lastThrower = null;
  s.passes = 0;
  s.reveal = null;
  s.turn = leader;
  s.phase = 'turn';
  s.deadline = now + TURN_MS;
}

function finish(s, seat) {
  const p = s.players[seat];
  if (p.place !== null) return;
  p.place = s.winners.length + 1;
  s.winners.push(seat);
  log(s, `${p.username} finished ${p.place === 1 ? '1st' : '2nd'}!`);
  const active = s.players.filter((x) => x.place === null).length;
  if (s.winners.length >= 2 || active < 2) {
    s.phase = 'ended';
    s.deadline = null;
    log(s, 'Game over.');
  }
}

// The player who emptied their hand is safe once someone stacks or passes on that throw.
function settlePending(s) {
  if (s.pendingFinish === null) return;
  const seat = s.pendingFinish;
  s.pendingFinish = null;
  finish(s, seat);
}

// ---------- actions ----------
export function throwCards(s, seat, cardIds, rank, now = Date.now()) {
  if (s.phase !== 'turn') return fail('Wait for the check window to end.');
  if (seat !== s.turn) return fail('Not your turn.');
  const p = s.players[seat];
  const leading = s.round.rank === null;
  if (leading) {
    if (!RANKS.includes(rank)) return fail('Pick a rank to claim.');
  } else {
    rank = s.round.rank;
  }
  if (!Array.isArray(cardIds) || cardIds.length < 1) return fail('Select at least one card.');
  if (new Set(cardIds).size !== cardIds.length) return fail('Duplicate cards.');
  if (cardIds.length > s.maxPerThrow) return fail(`You can throw at most ${s.maxPerThrow} cards.`);
  const picked = cardIds.map((id) => p.hand.find((c) => c.id === id));
  if (picked.some((c) => !c)) return fail('You do not have those cards.');

  settlePending(s);
  if (s.phase === 'ended') return OK;

  p.hand = p.hand.filter((c) => !cardIds.includes(c.id));
  s.pile.push(...picked);
  s.round.rank = rank;
  s.round.claims.push({ seat, count: picked.length });
  s.lastThrow = { seat, count: picked.length, cards: picked, at: now };
  s.lastThrower = seat;
  s.passes = 0;
  log(s, `${p.username} threw ${picked.length} × ${rank}.`);
  if (p.hand.length === 0) s.pendingFinish = seat;
  s.phase = 'check';
  s.deadline = now + CHECK_MS;
  return OK;
}

export function pass(s, seat, now = Date.now()) {
  if (s.phase !== 'turn') return fail('You cannot pass right now.');
  if (seat !== s.turn) return fail('Not your turn.');
  if (s.round.rank === null) return fail('You are starting this round, so you must throw.');

  settlePending(s);
  if (s.phase === 'ended') return OK;

  s.passes += 1;
  log(s, `${name(s, seat)} passed.`);
  const others = s.players.filter((p, i) => p.place === null && i !== s.lastThrower).length;
  if (s.passes >= others) {
    s.removed.push(s.pile.length);
    log(s, `Everyone passed: ${s.pile.length} cards are out of the game.`);
    s.pile = [];
    startRound(s, s.lastThrower, now);
    return OK;
  }
  s.turn = nextActive(s, seat);
  s.deadline = now + TURN_MS;
  return OK;
}

export function check(s, seat, now = Date.now()) {
  // Someone else's check already won: still time this press so everyone sees who was faster, by how many ms.
  if (s.phase === 'reveal' && s.reveal?.clicks && now - s.reveal.at <= LATE_CHECK_MS) {
    if (!isActive(s, seat) || seat === s.reveal.thrower) return fail('Too late to check.');
    if (s.reveal.clicks.some((c) => c.seat === seat)) return fail('You already pressed Check.');
    const ms = now - s.reveal.throwAt;
    s.reveal.clicks.push({ seat, ms });
    return { ok: true, late: true, behind: ms - s.reveal.clicks[0].ms, winner: name(s, s.reveal.checker) };
  }
  if (!s.lastThrow) return fail('Nothing to check.');
  if (!isActive(s, seat)) return fail('You are out of the game.');
  const thrower = s.lastThrow.seat;
  if (seat === thrower) return fail('You cannot check your own throw.');
  if (s.phase === 'turn') {
    if (seat !== s.turn) return fail('Only the player whose turn it is can check now.');
  } else if (s.phase !== 'check') {
    return fail('Too late to check.');
  }

  const rank = s.round.rank;
  const cards = s.lastThrow.cards;
  const lie = cards.some((c) => c.rank !== JOKER && c.rank !== rank);
  const taker = lie ? thrower : seat;
  const pileCount = s.pile.length;
  s.players[taker].hand = sortHand(s.players[taker].hand.concat(s.pile));
  s.pile = [];
  const throwAt = s.lastThrow.at ?? now;
  s.reveal = { checker: seat, thrower, cards, rank, lie, taker, pileCount, at: now, throwAt, clicks: [{ seat, ms: now - throwAt }] };
  log(s, `${name(s, seat)} checked ${name(s, thrower)}: ${lie ? 'LIE' : 'TRUE'}. ${name(s, taker)} takes ${pileCount} cards.`);

  let leader = lie ? seat : thrower;
  if (s.pendingFinish === thrower) {
    s.pendingFinish = null;
    if (!lie) finish(s, thrower);
  }
  if (s.phase === 'ended') return OK;
  if (!isActive(s, leader)) leader = nextActive(s, leader);
  s.nextLeader = leader;
  s.phase = 'reveal';
  s.deadline = now + REVEAL_MS;
  return OK;
}

// Called by the room manager when `deadline` passes.
export function onTimeout(s, now = Date.now()) {
  if (s.phase === 'check') {
    s.phase = 'turn';
    s.turn = nextActive(s, s.lastThrow.seat);
    s.deadline = now + TURN_MS;
    return OK;
  }
  if (s.phase === 'reveal') {
    startRound(s, s.nextLeader, now);
    return OK;
  }
  if (s.phase === 'turn') {
    if (s.round.rank === null) {
      // Starting player ran out of time: throw one real card for them.
      const hand = s.players[s.turn].hand;
      const card = hand.find((c) => c.rank !== JOKER) || hand[0];
      const rank = card.rank === JOKER ? 'A' : card.rank;
      log(s, `${name(s, s.turn)} ran out of time.`);
      return throwCards(s, s.turn, [card.id], rank, now);
    }
    log(s, `${name(s, s.turn)} ran out of time.`);
    return pass(s, s.turn, now);
  }
  return OK;
}

// Autoplay for a disconnected player: throw real cards when possible, otherwise pass. Never checks.
export function botAction(s, seat, now = Date.now()) {
  if (s.phase !== 'turn' || s.turn !== seat) return OK;
  const hand = s.players[seat].hand;
  if (s.round.rank === null) {
    const counts = {};
    for (const c of hand) if (c.rank !== JOKER) counts[c.rank] = (counts[c.rank] || 0) + 1;
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    if (!best) return throwCards(s, seat, hand.slice(0, s.maxPerThrow).map((c) => c.id), 'A', now);
    const ids = hand.filter((c) => c.rank === best).slice(0, s.maxPerThrow).map((c) => c.id);
    return throwCards(s, seat, ids, best, now);
  }
  const real = hand.filter((c) => c.rank === s.round.rank).slice(0, s.maxPerThrow);
  if (real.length) return throwCards(s, seat, real.map((c) => c.id), s.round.rank, now);
  return pass(s, seat, now);
}

// What one player is allowed to see. Other hands are never sent.
export function viewFor(s, seat) {
  return {
    me: seat,
    hand: seat === null ? [] : s.players[seat].hand,
    players: s.players.map((p) => ({ username: p.username, count: p.hand.length, place: p.place })),
    pileCount: s.pile.length,
    round: {
      rank: s.round.rank,
      claims: s.round.claims,
      total: s.round.claims.reduce((a, c) => a + c.count, 0),
    },
    lastThrow: s.lastThrow ? { seat: s.lastThrow.seat, count: s.lastThrow.count, at: s.lastThrow.at } : null,
    phase: s.phase,
    turn: s.turn,
    deadline: s.deadline,
    reveal: s.reveal,
    winners: s.winners,
    removed: s.removed,
    out: s.out,
    jokerTotal: s.jokerTotal,
    decks: s.decks,
    maxPerThrow: s.maxPerThrow,
    log: s.log.slice(-30),
  };
}
