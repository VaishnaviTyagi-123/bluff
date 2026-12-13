import { useState } from 'react';
import { send } from '../socket.js';
import { CardBack } from './Card.jsx';

const saved = () => {
  try { return localStorage.getItem('blindcard.name') || ''; } catch { return ''; }
};

export default function Home({ enter }) {
  const [name, setName] = useState(saved);
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room') || '');
  const [decks, setDecks] = useState(1);
  const [jokers, setJokers] = useState(false);
  const [busy, setBusy] = useState(false);

  const go = async (event, data) => {
    setBusy(true);
    const res = await send(event, data);
    setBusy(false);
    if (enter(res)) history.replaceState(null, '', location.pathname);
  };

  return (
    <main className="home">
      <section className="hero">
        <div className="fan" aria-hidden="true">
          {[-24, -12, 0, 12, 24].map((r, i) => (
            <CardBack key={i} style={{ transform: `rotate(${r}deg) translateY(${Math.abs(r) / 2}px)` }} />
          ))}
        </div>
        <h1>Blind Card</h1>
        <p className="tag">Throw face down. Call the count. Lie if you must — but don’t get checked.</p>
      </section>

      <label className="field namefield">
        <span>Your username</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="e.g. Vaishnavi" autoComplete="nickname" />
      </label>

      <div className="panels">
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            go('join', { code, username: name });
          }}
        >
          <h2>Join a room</h2>
          <label className="field">
            <span>Room code</span>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} placeholder="ABC123" className="codeinput" />
          </label>
          <button className="btn primary" disabled={busy || !name.trim() || code.length < 6}>Join</button>
        </form>

        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            go('create', { username: name, decks, jokers });
          }}
        >
          <h2>Create a room</h2>
          <div className="field">
            <span>Decks</span>
            <div className="seg" role="radiogroup" aria-label="Decks">
              {[1, 2, 3].map((d) => (
                <button type="button" key={d} role="radio" aria-checked={decks === d} className={decks === d ? 'on' : ''} onClick={() => setDecks(d)}>
                  {d}
                </button>
              ))}
            </div>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={jokers} onChange={(e) => setJokers(e.target.checked)} />
            <span>Add jokers (2 per deck)</span>
          </label>
          <button className="btn" disabled={busy || !name.trim()}>Create room</button>
        </form>
      </div>
      <p className="fine">4–8 players · 15 s per turn · 3 s to check after every throw</p>
    </main>
  );
}
