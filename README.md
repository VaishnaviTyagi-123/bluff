# Blind Card

An online multiplayer bluff card game for 4–8 friends. Create a room, share the code, and play in the browser.

- **client/**: React (Vite) frontend
- **server/**: Node + Express + Socket.IO game server. All rules run here, and each browser only receives its own hand.
- **MongoDB Atlas (optional, free M0)**: holds active rooms so players can reconnect after a server restart. A room's data is deleted when its game ends.

## Run it on your computer

You need Node.js 18 or newer (`node -v` to check).

```bash
cd D:\BLUFF
npm install      # installs root, server and client
npm run dev      # starts the server (port 4000) and the client (port 5180)
```

Open **http://localhost:5180**. To try a full game by yourself, open 4 windows, using private/incognito windows or different browsers so each one is a separate player. Each player needs a different username.

Friends on the same Wi-Fi can join from their phones at `http://<your-PC-IP>:5180`. Vite prints this as the "Network" address.

Tests: `npm test` runs the rules tests. `npm run sim --prefix server` plays a full 5-player game over sockets, with disconnects and reconnects.

## Rules (as built)

| | |
|---|---|
| Players | 4–8. The room creator picks 1–3 decks and whether to use jokers (2 per deck), and can remove players before starting. |
| Deal | Cards are split equally. Leftover cards are **out** and shown to everyone (exact cards plus a per-rank counter). |
| Throw | The player starting a round picks a rank and throws any number of cards face down, for example "3 Kings". Everyone after them must claim the same rank. The count is always the real number of cards thrown. The maximum per throw is 4 × decks + jokers. |
| Check window | For **3 s** after every throw, anyone except the thrower can press **Check**. The first press wins. |
| Turn | If nobody checks, the next player has **15 s** to stack, check or pass. A timeout counts as a pass. If the starting player times out, one real card is thrown for them. |
| Check result | Only the last throw is flipped, and every card must match the rank (jokers always match). **Lie caught:** the liar takes the pile and the checker starts the next round. **True:** the checker takes the pile and the thrower starts. |
| All pass | If the turn comes back to the last thrower, the pile is removed from the game. Only its card count is announced. |
| Finishing | A player with no cards left has finished once nobody catches their last throw. The game ends when 2nd place is decided. "Play again" keeps the same group. |
| Disconnects | Autoplay takes over immediately: it throws real cards when it has the rank, otherwise passes, and never checks. On the same browser the player rejoins automatically. On another browser they enter the room code and the same username. |
| Usernames | Unique across all live games. A name is freed when that player leaves the room or the room closes. |

Timings live in `server/src/game/engine.js` (`TURN_MS`, `CHECK_MS`, `REVEAL_MS`) and can also be set as environment variables.

## Deploy for free

### Quickest: one click with Render (recommended)
This repo has a `render.yaml` blueprint that builds the client and runs the server as **one free web service**.

1. Sign in at [render.com](https://render.com) with GitHub.
2. Click **New → Blueprint**, pick this repo, and click **Apply**. Leave `MONGODB_URI` empty unless you set up Atlas (below).
3. Wait for the first deploy (about 3–5 minutes), then open the `https://blind-card-….onrender.com` link and share it with friends.

Every push to `main` redeploys automatically.

### Manual setup (if you prefer)

### 1. MongoDB Atlas (optional but recommended)
1. Create a free **M0** cluster at mongodb.com/atlas.
2. Under *Database Access*, add a database user. Under *Network Access*, allow `0.0.0.0/0`. Render's free plan has no fixed IP, so this is needed.
3. Copy the connection string (`mongodb+srv://...`).

### 2. Server on Render
1. Push this folder to a GitHub repo.
2. On Render, create a **Web Service** from the repo with these settings:
   - Root directory: `server`
   - Build command: `npm install`
   - Start command: `npm start`
   - Environment variables: `MONGODB_URI` = your Atlas string, `CLIENT_ORIGIN` = your Vercel URL, for example `https://blind-card.vercel.app`
3. Copy the service URL, for example `https://blind-card-server.onrender.com`.

### 3. Client on Vercel
1. Import the same repo on Vercel and set **Root directory** to `client`. It detects Vite automatically.
2. Add the environment variable `VITE_SERVER_URL` = your Render URL.
3. Deploy, then share the Vercel link with friends.

**Simpler alternative: Render only.** Make one Render Web Service with root directory `.`, build command `npm install && npm run build`, and start command `npm start`. The server then also serves the built client, so you don't need Vercel or `CLIENT_ORIGIN`.

> Render's free plan sleeps after ~15 minutes without visitors. The first visit after that takes ~30–50 s while it wakes up. The app shows "Connecting to server…" during the wait.
