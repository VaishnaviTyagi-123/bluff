import { useState } from 'react';
import { socket, send } from '../socket.js';

export default function Lobby({ room, leave, notify }) {
  const isHost = room.host === room.me;
  const n = room.members.length;
  const [busy, setBusy] = useState(false);
  const link = `${location.origin}/?room=${room.code}`;

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${what} copied`);
    } catch {
      notify(text);
    }
  };
  const setSettings = (s) => socket.emit('settings', { ...room.settings, ...s });
  const start = async () => {
    setBusy(true);
    const res = await send('start');
    setBusy(false);
    if (!res.ok) notify(res.error);
  };

  return (
    <main className="lobby">
      <header className="lobby-head">
        <div>
          <span className="label">Room code</span>
          <div className="bigcode">{room.code}</div>
        </div>
        <div className="row">
          <button className="btn ghost" onClick={() => copy(room.code, 'Code')}>Copy code</button>
          <button className="btn ghost" onClick={() => copy(link, 'Invite link')}>Copy invite link</button>
        </div>
      </header>

      <section className="panel">
        <h2>
          Players <span className="muted">{n}/8</span>
        </h2>
        <ul className="members">
          {room.members.map((m) => (
            <li key={m.username}>
              <span className={'dot' + (m.connected ? ' on' : '')} title={m.connected ? 'Online' : 'Offline'} />
              <span className="mname">{m.username}</span>
              {m.username === room.host && <span className="badge">Host</span>}
              {m.username === room.me && <span className="badge you">You</span>}
              {isHost && m.username !== room.me && (
                <button className="btn tiny" onClick={() => socket.emit('kick', { username: m.username })}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {n < 4 && <p className="muted">Waiting for {4 - n} more player{4 - n > 1 ? 's' : ''}…</p>}
      </section>

      <section className="panel">
        <h2>Game settings</h2>
        <div className="field">
          <span>Decks</span>
          <div className="seg" role="radiogroup" aria-label="Decks">
            {[1, 2, 3].map((d) => (
              <button key={d} role="radio" aria-checked={room.settings.decks === d} className={room.settings.decks === d ? 'on' : ''} disabled={!isHost} onClick={() => setSettings({ decks: d })}>
                {d}
              </button>
            ))}
          </div>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={room.settings.jokers} disabled={!isHost} onChange={(e) => setSettings({ jokers: e.target.checked })} />
          <span>
            Add jokers <span className="muted">(2 per deck{room.settings.jokers ? ` · ${room.settings.decks * 2} in game` : ''})</span>
          </span>
        </label>
        <DealPreview n={n} settings={room.settings} />
      </section>

      <footer className="lobby-foot">
        <button className="btn ghost" onClick={leave}>Leave room</button>
        {isHost ? (
          <button className="btn primary" disabled={busy || n < 4 || n > 8} onClick={start}>
            Start game
          </button>
        ) : (
          <span className="muted">Waiting for {room.host} to start…</span>
        )}
      </footer>
    </main>
  );
}

function DealPreview({ n, settings }) {
  if (n < 4) return null;
  const total = settings.decks * 52 + (settings.jokers ? settings.decks * 2 : 0);
  const per = Math.floor(total / n);
  return (
    <p className="muted">
      {total} cards → {per} each, {total - per * n} out (shown to everyone)
    </p>
  );
}
