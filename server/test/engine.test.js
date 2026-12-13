import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, throwCards, pass, check, onTimeout, botAction, viewFor } from '../src/game/engine.js';
import { buildDeck } from '../src/game/deck.js';

const names = ['A', 'B', 'C', 'D'];
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function game(opts = {}) {
  const s = createGame({ usernames: opts.names || names, decks: opts.decks || 1, jokers: !!opts.jokers, rand: seeded(7), now: 0 });
  s.turn = 0;
  return s;
}
// give seat a specific hand
const give = (s, seat, cards) => { s.players[seat].hand = cards; };
const c = (id, rank) => ({ id, rank, suit: 'S' });

test('deal splits equally and announces leftovers', () => {
  const s = createGame({ usernames: ['a', 'b', 'c', 'd', 'e'], decks: 1, rand: seeded(3), now: 0 });
  assert.equal(s.players[0].hand.length, 10);
  assert.equal(s.out.length, 2);
  const j = createGame({ usernames: names, decks: 2, jokers: true, rand: seeded(3), now: 0 });
  assert.equal(j.jokerTotal, 4);
  assert.equal(j.maxPerThrow, 12);
  assert.equal(j.players[0].hand.length + j.out.length / 4, 27);
  assert.equal(buildDeck(3, true).length, 162);
});

test('caught lie: liar takes pile, checker leads', () => {
  const s = game();
  give(s, 0, [c('x1', '2'), c('x2', '3')]);
  throwCards(s, 0, ['x1'], 'K', 0);
  assert.equal(s.phase, 'check');
  const before = s.players[0].hand.length;
  assert.ok(check(s, 2, 100).ok);
  assert.equal(s.reveal.lie, true);
  assert.equal(s.players[0].hand.length, before + 1);
  onTimeout(s, 5000);
  assert.equal(s.turn, 2);
  assert.equal(s.round.rank, null);
});

test('true throw: checker takes pile, thrower leads', () => {
  const s = game();
  give(s, 0, [c('k1', 'K'), c('j', 'JOKER'), c('x', '2')]);
  const cHand = s.players[2].hand.length;
  throwCards(s, 0, ['k1', 'j'], 'K', 0);
  check(s, 2, 10);
  assert.equal(s.reveal.lie, false, 'joker is never a lie');
  assert.equal(s.players[2].hand.length, cHand + 2);
  onTimeout(s, 5000);
  assert.equal(s.turn, 0);
});

test('check window then next player turn; only they can check', () => {
  const s = game();
  throwCards(s, 0, [s.players[0].hand[0].id], 'A', 0);
  onTimeout(s, 3000);
  assert.equal(s.phase, 'turn');
  assert.equal(s.turn, 1);
  assert.equal(check(s, 2, 3100).ok, false);
  assert.equal(check(s, 1, 3100).ok, true);
});

test('everyone passes: pile removed, last thrower leads', () => {
  const s = game();
  throwCards(s, 0, [s.players[0].hand[0].id], 'A', 0);
  onTimeout(s, 3000);
  pass(s, 1, 3100);
  pass(s, 2, 3200);
  pass(s, 3, 3300);
  assert.deepEqual(s.removed, [1]);
  assert.equal(s.pile.length, 0);
  assert.equal(s.turn, 0);
  assert.equal(s.round.rank, null);
});

test('stacking must follow the round rank', () => {
  const s = game();
  throwCards(s, 0, [s.players[0].hand[0].id], 'Q', 0);
  onTimeout(s, 3000);
  throwCards(s, 1, [s.players[1].hand[0].id], '7', 3100); // rank ignored, stays Q
  assert.equal(s.round.rank, 'Q');
  assert.equal(s.round.claims.length, 2);
});

test('last card unchecked → finishes 1st; caught lie → keeps playing', () => {
  const s = game();
  give(s, 0, [c('k', 'K')]);
  throwCards(s, 0, ['k'], 'K', 0);
  onTimeout(s, 3000);
  pass(s, 1, 3100);
  assert.equal(s.players[0].place, 1);

  const t = game();
  give(t, 0, [c('two', '2')]);
  throwCards(t, 0, ['two'], 'K', 0);
  check(t, 3, 100);
  assert.equal(t.players[0].place, null);
  assert.equal(t.players[0].hand.length, 1);
});

test('true last card checked → wins, next player leads', () => {
  const s = game();
  give(s, 0, [c('k', 'K')]);
  throwCards(s, 0, ['k'], 'K', 0);
  check(s, 2, 100);
  assert.equal(s.players[0].place, 1);
  onTimeout(s, 5000);
  assert.equal(s.turn, 1);
});

test('game ends at 2nd place', () => {
  const s = game();
  give(s, 0, [c('k', 'K')]);
  throwCards(s, 0, ['k'], 'K', 0);
  check(s, 1, 10); onTimeout(s, 5000); // 0 wins, seat 1 leads
  give(s, 1, [c('q', 'Q')]);
  throwCards(s, 1, ['q'], 'Q', 6000);
  check(s, 2, 6010);
  assert.equal(s.phase, 'ended');
  assert.deepEqual(s.winners, [0, 1]);
});

test('timeouts: leader auto-throws, follower auto-passes', () => {
  const s = game();
  const n = s.players[0].hand.length;
  onTimeout(s, 15000);
  assert.equal(s.players[0].hand.length, n - 1);
  onTimeout(s, 18000);
  onTimeout(s, 33000);
  assert.equal(s.passes, 1);
});

test('bot throws real cards or passes', () => {
  const s = game();
  give(s, 0, [c('a', '5'), c('b', '5'), c('d', '9')]);
  botAction(s, 0, 0);
  assert.equal(s.round.rank, '5');
  assert.equal(s.lastThrow.count, 2);
  onTimeout(s, 3000);
  give(s, 1, [c('z', '2')]);
  botAction(s, 1, 3100);
  assert.equal(s.passes, 1);
});

test('view hides other hands', () => {
  const s = game();
  const v = viewFor(s, 1);
  assert.equal(v.hand, s.players[1].hand);
  assert.ok(!('hand' in v.players[0]));
  assert.equal(JSON.stringify(v).includes(s.players[0].hand[0].id) && s.players[0].hand[0].id !== s.players[1].hand[0].id ? 'leak' : 'ok', 'ok');
});

test('random full games always terminate', () => {
  for (let g = 0; g < 200; g++) {
    const rand = seeded(g + 11);
    const s = createGame({ usernames: ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 4 + (g % 3)), decks: 1 + (g % 3), jokers: g % 2 === 0, rand, now: 0 });
    let t = 0, steps = 0;
    while (s.phase !== 'ended' && steps++ < 20000) {
      t += 100;
      if (s.phase === 'turn') {
        const r = rand();
        const hand = s.players[s.turn].hand;
        if (s.round.rank !== null && r < 0.15) { if (!check(s, s.turn, t).ok) onTimeout(s, t); }
        else if (s.round.rank !== null && r < 0.35) pass(s, s.turn, t);
        else {
          const k = 1 + Math.floor(rand() * Math.min(3, hand.length));
          throwCards(s, s.turn, hand.slice(0, k).map((x) => x.id), hand[0].rank === 'JOKER' ? 'A' : hand[0].rank, t);
        }
      } else if (s.phase === 'check' && rand() < 0.2) {
        const who = (s.lastThrow.seat + 1 + Math.floor(rand() * 3)) % s.players.length;
        if (!check(s, who, t).ok) onTimeout(s, t);
      } else onTimeout(s, t);
      const total = s.players.reduce((a, p) => a + p.hand.length, 0) + s.pile.length + s.removed.reduce((a, b) => a + b, 0) + s.out.length;
      assert.equal(total, s.decks * 52 + s.jokerTotal, 'cards are conserved');
    }
    assert.equal(s.phase, 'ended', `game ${g} ended`);
  }
});

test('near-simultaneous checks: first wins, later presses are timed in ms', () => {
  const s = game();
  give(s, 0, [c('x1', '2'), c('x2', '3')]);
  throwCards(s, 0, ['x1'], 'K', 1000);
  assert.ok(check(s, 2, 1412).ok);
  const late = check(s, 1, 1431);
  assert.equal(late.ok, true);
  assert.equal(late.behind, 19);
  assert.deepEqual(s.reveal.clicks, [{ seat: 2, ms: 412 }, { seat: 1, ms: 431 }]);
  assert.equal(s.reveal.checker, 2); // the late press does not change the result
  assert.equal(check(s, 1, 1440).ok, false); // no double press
  assert.equal(check(s, 0, 1440).ok, false); // thrower cannot check
  assert.equal(check(s, 3, 1412 + 2000).ok, false); // too late after the grace window
  assert.equal(viewFor(s, 3).reveal.clicks.length, 2);
});
