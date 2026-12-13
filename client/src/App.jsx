import { useEffect, useState, useCallback } from 'react';
import { socket, send, session } from './socket.js';
import Home from './components/Home.jsx';
import Lobby from './components/Lobby.jsx';
import Game from './components/Game.jsx';

export default function App() {
  const [room, setRoom] = useState(null);
  const [offset, setOffset] = useState(0); // server clock minus local clock
  const [connected, setConnected] = useState(socket.connected);
  const [toast, setToast] = useState(null);
  const [resuming, setResuming] = useState(!!session.get());

  const notify = useCallback((text) => {
    setToast({ text, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onConnect = async () => {
      setConnected(true);
      const s = session.get();
      if (s) {
        const res = await send('resume', s);
        if (!res.ok) session.clear();
      }
      setResuming(false);
    };
    const onRoom = (r) => {
      setOffset(r.serverNow - Date.now());
      setRoom(r);
    };
    const onKicked = () => {
      session.clear();
      setRoom(null);
      notify('The room creator removed you from the room.');
    };
    const onReplaced = () => {
      setRoom(null);
      notify('This game was opened in another tab or browser.');
    };
    const onDisconnect = () => setConnected(false);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room', onRoom);
    socket.on('kicked', onKicked);
    socket.on('replaced', onReplaced);
    if (socket.connected) onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room', onRoom);
      socket.off('kicked', onKicked);
      socket.off('replaced', onReplaced);
    };
  }, [notify]);

  const enter = (res) => {
    if (!res.ok) return notify(res.error), false;
    session.set({ code: res.code, token: res.token });
    try { localStorage.setItem('blindcard.name', res.username); } catch {}
    return true;
  };

  const leave = () => {
    socket.emit('leave');
    session.clear();
    setRoom(null);
  };

  let screen;
  if (resuming) screen = <div className="center-msg">Reconnecting…</div>;
  else if (!room) screen = <Home enter={enter} notify={notify} />;
  else if (!room.game) screen = <Lobby room={room} leave={leave} notify={notify} />;
  else screen = <Game room={room} offset={offset} leave={leave} notify={notify} />;

  return (
    <>
      {!connected && <div className="offline">Connecting to server… (a free server can take ~40 s to wake up)</div>}
      {screen}
      {toast && <div className="toast" key={toast.id} role="status">{toast.text}</div>}
    </>
  );
}
