import { useEffect, useRef, useState } from 'react';
import { send } from '../socket.js';
import { CardBack } from './Card.jsx';

const saved = () => {
  try { return localStorage.getItem('blindcard.name') || ''; } catch { return ''; }
};

// Two steps: 1) pick a username (checked with the server so nobody else is using it),
// 2) join a room with a code, or create one.
export default function Home({ enter }) {
  const invite = new URLSearchParams(location.search).get('room') || '';
  const [step, setStep] = useState('name');
  const [name, setName] = useState(saved);
  const [nameError, setNameError] = useState('');
  const [code, setCode] = useState(invite.toUpperCase());
  const [decks, setDecks] = useState(1);
  const [jokers, setJokers] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => {
    if (step === 'name') nameRef.current?.focus();
  }, [step]);

  const checkName = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await send('checkName', { username: name });
    setBusy(false);
    if (!res.ok) return setNameError(res.error);
    setName(res.username);
    setNameError('');
    try { localStorage.setItem('blindcard.name', res.username); } catch {}
    setStep('room');
  };

  const go = async (event, data) => {
    setBusy(true);
    const res = await send(event, data);
    setBusy(false);
    if (!res.ok && /username/i.test(res.error || '')) {
      // Someone grabbed the name in the meantime: back to step 1 with the reason.
      setNameError(res.error);
      setStep('name');
      return;
    }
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

      {step === 'name' ? (
        <form className="panel namestep" onSubmit={checkName}>
          <h2>What should we call you?</h2>
          <label className="field">
            <span>Your username</span>
            <input
              ref={nameRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameError('');
              }}
              maxLength={16}
              placeholder="e.g. Vaishnavi"
              autoComplete="nickname"
              autoCapitalize="words"
              enterKeyHint="next"
              aria-invalid={!!nameError}
              aria-describedby="name-help"
            />
          </label>
          <p id="name-help" className={nameError ? 'formerror' : 'muted small'}>
            {nameError || '2–16 letters or numbers. Everyone playing right now needs a different name.'}
          </p>
          <button className="btn primary wide" disabled={busy || name.trim().length < 2}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      ) : (
        <>
          <div className="whoami">
            <span>
              Playing as <b>{name}</b>
            </span>
            <button type="button" className="btn tiny ghost" onClick={() => setStep('name')}>
              Change
            </button>
          </div>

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
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  maxLength={6}
                  placeholder="ABC123"
                  className="codeinput"
                  autoCapitalize="characters"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  autoFocus={!!invite}
                />
              </label>
              <button className="btn primary" disabled={busy || code.length < 6}>Join</button>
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
                <span>
                  Add jokers <span className="muted">(2 per deck)</span>
                </span>
              </label>
              <button className="btn" disabled={busy}>Create room</button>
            </form>
          </div>
        </>
      )}
      <p className="fine">4–8 players · check only on your turn · no turn timer</p>
    </main>
  );
}
