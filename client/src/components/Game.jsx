import { useEffect, useMemo, useRef, useState } from 'react';
import { socket, send } from '../socket.js';
import { RANKS, rankName, claimText } from '../cards.js';
import { Card, CardBack, shortCard } from './Card.jsx';

function useNow(ms = 100) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// Fullscreen + orientation lock works on Android browsers; iOS ignores it and the player rotates by hand.
async function goLandscape() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    await screen.orientation?.lock?.('landscape');
  } catch {
    /* not supported: the rotate prompt stays until the phone is turned */
  }
}

const place = (p) =>(p === 1 ? '1st' : p === 2 ? '2nd' : '');

export default function Game({ room, offset, leave, notify }) {
  const g = room.game;
  const me = g.me;
  const now = useNow(50);
  const left = g.deadline ? Math.max(0, g.deadline - (now + offset)) : 0;
  const online = Object.fromEntries(room.members.map((m) => [m.username, m.connected]));
  const isHost = room.host === room.me;

  const [sel, setSel] = useState([]);
  const [rank, setRank] = useState(null);
  const [busy, setBusy] = useState(false);
  const thrown = useRef({ n: 0, cards: [] }); // my own cards thrown this round, for counting

  // drop selections of cards I no longer hold
  useEffect(() => {
    setSel((s) => s.filter((id) => g.hand.some((c) => c.id === id)));
  }, [g.hand]);
  // new round → forget my throws and the chosen rank
  useEffect(() => {
    if (g.round.claims.length === 0) {
      thrown.current = { n: 0, cards: [] };
      setRank(null);
    }
  }, [g.round.claims.length]);

  const meP = g.players[me];
  const myTurn = g.phase === 'turn' && g.turn === me && meP?.place === null;
  const leading = g.round.rank === null;
  const canCheck = !!g.lastThrow && g.lastThrow.seat !== me && meP?.place === null && (g.phase === 'check' || myTurn);

  const toggle = (id) =>
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= g.maxPerThrow ? (notify(`Max ${g.maxPerThrow} cards per throw`), s) : [...s, id]));

  const act = async (event, data) => {
    setBusy(true);
    const res = await send(event, data);
    setBusy(false);
    if (!res.ok) notify(res.error);
    return res.ok;
  };
  const doCheck = async () => {
    setBusy(true);
    const res = await send('check');
    setBusy(false);
    if (!res.ok) notify(res.error);
    else if (res.late) notify(`${res.winner} pressed first, ${res.behind} ms faster than you.`);
  };
  const doThrow = async () => {
    const cards = g.hand.filter((c) => sel.includes(c.id));
    const ok = await act('throw', { cardIds: sel, rank: leading ? rank : g.round.rank });
    if (ok) {
      thrown.current.cards.push(...cards);
      setSel([]);
    }
  };

  const count = useMemo(() => counting(g), [g]);
  const impossible = useMemo(() => {
    if (!g.round.rank) return null;
    const r = g.round.rank;
    const copies = count.inGame[r] + count.jokersInGame;
    const mine =
      g.hand.filter((c) => c.rank === r || c.rank === 'JOKER').length + thrown.current.cards.filter((c) => c.rank === r || c.rank === 'JOKER').length;
    const others = g.round.claims.filter((c) => c.seat !== me).reduce((a, c) => a + c.count, 0);
    return { others, max: copies - mine, lie: others > copies - mine };
  }, [g, count, me]);

  const n = g.players.length;
  const timerFor = (seat) => (g.phase === 'turn' && g.turn === seat ? left / 15000 : null);

  return (
    <main className="game playing">
      <div className="rotate" role="dialog" aria-label="Rotate your phone">
        <div className="rotate-box">
          <div className="rotate-phone" aria-hidden="true" />
          <h2>Turn your phone sideways</h2>
          <p>Blind Card plays in landscape so the whole table and your hand fit on screen.</p>
          <button className="btn primary" onClick={goLandscape}>Play in landscape</button>
        </div>
      </div>
      <header className="topbar">
        <span className="logo">Blind Card</span>
        <span className="chip">Room {room.code}</span>
        <span className="chip">{g.decks} deck{g.decks > 1 ? 's' : ''}</span>
        {g.jokerTotal > 0 && <span className="chip">{g.jokerTotal} jokers in game</span>}
        <span className="chip">Max {g.maxPerThrow} per throw</span>
        <button className="btn tiny ghost" onClick={leave}>Leave</button>
      </header>

      <div className="layout">
        <section className="table-wrap">
          <div className="table">
            {g.players.map((p, i) => {
              const rel = (i - (me ?? 0) + n) % n;
              const a = Math.PI / 2 + (rel * 2 * Math.PI) / n;
              const x = 50 + 43 * Math.cos(a);
              const y = 50 + 41 * Math.sin(a);
              const t = timerFor(i);
              return (
                <div key={p.username} className={'seat' + (t !== null ? ' turn' : '') + (i === me ? ' mine' : '') + (p.place ? ' done' : '')} style={{ left: `${x}%`, top: `${y}%` }}>
                  {t !== null && <div className="ring" style={{ '--p': t }} />}
                  <div className="sname">{p.username}</div>
                  <div className="scount">
                    {p.place ? place(p.place) : `${p.count} card${p.count === 1 ? '' : 's'}`}
                  </div>
                  {!online[p.username] && !p.place && <div className="stag">Autoplay</div>}
                  {g.lastThrow?.seat === i && g.phase !== 'reveal' && <div className="stag last">Threw {g.lastThrow.count}</div>}
                </div>
              );
            })}

            <div className="center">
              {g.reveal && (g.phase === 'reveal' || g.phase === 'ended') ? (
                <Reveal g={g} />
              ) : (
                <>
                  <div className="pile" aria-label={`${g.pileCount} cards in pile`}>
                    {g.pileCount === 0 ? (
                      <div className="pile-empty">No cards yet</div>
                    ) : (
                      Array.from({ length: Math.min(g.pileCount, 7) }, (_, k) => (
                        <CardBack key={k} small style={{ transform: `translate(${k * 3 - 9}px, ${-k * 2}px) rotate(${((k * 37) % 17) - 8}deg)` }} />
                      ))
                    )}
                    {g.pileCount > 0 && <span className="pilecount">{g.pileCount}</span>}
                  </div>
                  <div className="claim">
                    {g.round.rank ? (
                      <>
                        <div className="claim-rank">Round: {rankName(g.round.rank, 2)}</div>
                        {g.lastThrow && (
                          <div className="claim-last">
                            {g.players[g.lastThrow.seat].username} says <b>{claimText(g.lastThrow.count, g.round.rank)}</b>
                          </div>
                        )}
                        <div className="claim-total">
                          {g.round.total} claimed this round · {count.inGame[g.round.rank]} in game{g.jokerTotal ? ` + ${count.jokersInGame} jokers` : ''}
                        </div>
                      </>
                    ) : (
                      <div className="claim-rank">{g.players[g.turn]?.username} is starting a new round</div>
                    )}
                  </div>
                  {g.phase === 'check' && (
                    <div className="window">
                      <div className="bar" style={{ width: `${Math.min(100, (left / 3000) * 100)}%` }} />
                      <span>
                        ⏱ {Math.max(0, now + offset - (g.lastThrow?.at ?? now + offset))} ms · {(left / 1000).toFixed(1)} s left
                      </span>
                    </div>
                  )}
                  {canCheck && (
                    <button className="btn check big" disabled={busy} onClick={doCheck}>
                      Check!
                    </button>
                  )}
                  {impossible?.lie && <div className="warn">Others claimed {impossible.others}, but at most {impossible.max} can exist outside your hand. Someone is lying.</div>}
                </>
              )}
            </div>
          </div>

          <section className="me">
            <div className={'actions' + (myTurn && leading ? ' leading' : '')}>
              {meP?.place ? (
                <span className="status">You finished {place(meP.place)}. Watch the rest!</span>
              ) : myTurn ? (
                leading ? (
                  <>
                    <span className="status">Your round: pick the rank you’ll claim</span>
                    <div className="ranks" role="radiogroup" aria-label="Rank to claim">
                      {RANKS.map((r) => (
                        <button key={r} role="radio" aria-checked={rank === r} className={rank === r ? 'on' : ''} onClick={() => setRank(r)}>
                          {r}
                        </button>
                      ))}
                    </div>
                    <button className="btn primary" disabled={busy || !sel.length || !rank} onClick={doThrow}>
                      {sel.length && rank ? `Throw: “${claimText(sel.length, rank)}”` : 'Select cards and a rank'}
                    </button>
                  </>
                ) : (
                  <>
                    <span className="status">Your turn · {Math.ceil(left / 1000)} s</span>
                    <button className="btn primary" disabled={busy || !sel.length} onClick={doThrow}>
                      {sel.length ? `Stack: “${claimText(sel.length, g.round.rank)}”` : `Select cards to stack as ${rankName(g.round.rank, 2)}`}
                    </button>
                    <button className="btn ghost" disabled={busy} onClick={() => act('pass')}>Pass</button>
                  </>
                )
              ) : (
                <span className="status muted">
                  {g.phase === 'check' ? 'Check window open…' : g.phase === 'reveal' ? 'Checking…' : g.phase === 'ended' ? 'Game over' : `${g.players[g.turn]?.username}’s turn · ${Math.ceil(left / 1000)} s`}
                </span>
              )}
            </div>
            <div className="hand" style={{ '--n': g.hand.length }}>
              {g.hand.map((c) => (
                <Card key={c.id} card={c} selected={sel.includes(c.id)} onClick={meP?.place ? undefined : () => toggle(c.id)} />
              ))}
              {!g.hand.length && <p className="muted">No cards in hand.</p>}
            </div>
          </section>
        </section>

        <aside className="side">
          <Counter g={g} count={count} />
          <section className="panel">
            <h3>Out of the game</h3>
            {g.out.length ? (
              <div className="outcards">
                {g.out.map((c) => (
                  <Card key={c.id} card={c} small />
                ))}
              </div>
            ) : (
              <p className="muted">No leftover cards — the deal was even.</p>
            )}
            {g.removed.length > 0 && <p className="muted">Removed when everyone passed: {g.removed.map((x) => `${x} cards`).join(', ')}</p>}
          </section>
          <section className="panel log">
            <h3>Table talk</h3>
            <ol>
              {g.log.slice().reverse().map((l) => (
                <li key={l.id}>{l.text}</li>
              ))}
            </ol>
          </section>
        </aside>
      </div>

      {g.phase === 'ended' && (
        <div className="overlay">
          <div className="podium">
            <h2>Game over</h2>
            {g.winners.map((s, i) => (
              <div key={s} className={'place p' + (i + 1)}>
                <span>{place(i + 1)}</span>
                <b>{g.players[s].username}</b>
              </div>
            ))}
            <div className="row">
              {isHost ? (
                <button className="btn primary" onClick={() => socket.emit('playAgain')}>Play again</button>
              ) : (
                <span className="muted">Waiting for {room.host} to start another game…</span>
              )}
              <button className="btn ghost" onClick={leave}>Leave</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function counting(g) {
  const out = {};
  let outJ = 0;
  for (const c of g.out) c.rank === 'JOKER' ? outJ++ : (out[c.rank] = (out[c.rank] || 0) + 1);
  const mine = {};
  let myJ = 0;
  for (const c of g.hand) c.rank === 'JOKER' ? myJ++ : (mine[c.rank] = (mine[c.rank] || 0) + 1);
  const inGame = Object.fromEntries(RANKS.map((r) => [r, g.decks * 4 - (out[r] || 0)]));
  return { out, mine, inGame, jokersInGame: g.jokerTotal - outJ, myJokers: myJ };
}

function Counter({ g, count }) {
  return (
    <section className="panel">
      <h3>Card counter</h3>
      <table className="counter">
        <thead>
          <tr>
            <th>Rank</th>
            <th>In game</th>
            <th>Out</th>
            <th>You hold</th>
          </tr>
        </thead>
        <tbody>
          {RANKS.map((r) => (
            <tr key={r} className={g.round.rank === r ? 'cur' : ''}>
              <td>{r}</td>
              <td>{count.inGame[r]}</td>
              <td>{count.out[r] || ''}</td>
              <td>{count.mine[r] || ''}</td>
            </tr>
          ))}
          {g.jokerTotal > 0 && (
            <tr>
              <td>Joker</td>
              <td>{count.jokersInGame}</td>
              <td>{g.jokerTotal - count.jokersInGame || ''}</td>
              <td>{count.myJokers || ''}</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

function Reveal({ g }) {
  const r = g.reveal;
  const P = (s) => g.players[s].username;
  return (
    <div className={'reveal ' + (r.lie ? 'lie' : 'truth')}>
      <div className="verdict">{r.lie ? 'Caught lying!' : 'It was true!'}</div>
      <div className="revealed">
        {r.cards.map((c) => (
          <Card key={c.id} card={c} small />
        ))}
      </div>
      {r.clicks?.length > 0 && (
        <ol className="clicks" aria-label="Check press times">
          {r.clicks
            .slice()
            .sort((a, b) => a.ms - b.ms)
            .map((c, i, all) => (
              <li key={c.seat} className={i === 0 ? 'first' : ''}>
                <span className="cname">{i === 0 ? '⚡ ' : ''}{P(c.seat)}</span>
                <span className="cms">{c.ms} ms</span>
                <span className="cdiff">{i === 0 ? 'first' : `+${c.ms - all[0].ms} ms`}</span>
              </li>
            ))}
        </ol>
      )}
      <p>
        {P(r.checker)} checked {P(r.thrower)}’s “{claimText(r.cards.length, r.rank)}”.{' '}
        <br />
        <b>{P(r.taker)}</b> picks up {r.pileCount} card{r.pileCount === 1 ? '' : 's'}.
      </p>
      <span className="sr-only">Cards: {r.cards.map(shortCard).join(', ')}</span>
    </div>
  );
}
