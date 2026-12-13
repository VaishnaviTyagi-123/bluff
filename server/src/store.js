// Optional MongoDB Atlas persistence. Only active rooms are saved, so players can
// reconnect after a server restart. A room's document is deleted when its game ends
// or the room closes. Without MONGODB_URI the server runs purely in memory.
import { MongoClient } from 'mongodb';

let col = null;
const pending = new Map();

export async function connectStore(uri) {
  if (!uri) {
    console.log('[store] MONGODB_URI not set: rooms are kept in memory only.');
    return;
  }
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    col = client.db(process.env.MONGODB_DB || 'blindcard').collection('rooms');
    // Safety net: anything left behind is removed after 24 hours.
    await col.createIndex({ updatedAt: 1 }, { expireAfterSeconds: 86400 });
    console.log('[store] Connected to MongoDB.');
  } catch (err) {
    col = null;
    console.warn('[store] Could not connect to MongoDB, using memory only:', err.message);
  }
}

export function saveRoom(code, data) {
  if (!col) return;
  clearTimeout(pending.get(code));
  pending.set(
    code,
    setTimeout(() => {
      pending.delete(code);
      col.replaceOne({ _id: code }, { _id: code, data, updatedAt: new Date() }, { upsert: true }).catch((e) => console.warn('[store] save failed', e.message));
    }, 300)
  );
}

export function removeRoom(code) {
  if (!col) return;
  clearTimeout(pending.get(code));
  pending.delete(code);
  col.deleteOne({ _id: code }).catch(() => {});
}

export async function loadRooms() {
  if (!col) return [];
  const docs = await col.find({}).toArray();
  return docs.map((d) => d.data);
}
