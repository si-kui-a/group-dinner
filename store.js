// Storage adapter: Supabase REST when config.js is filled in, otherwise localStorage (local testing).
// The anon key is public by design; access is limited by RLS in schema.sql.
import { CONFIG } from "./config.js";

export const CONFIG_NICK = "__config"; // shared row: { hours, early, hostess }

export function createStore(room) {
  const url = CONFIG.supabaseUrl?.replace(/\/$/, "");
  const key = CONFIG.supabaseAnonKey;
  if (!url || !key) return localStore(room);

  const base = `${url}/rest/v1/responses`;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const q = `room=eq.${encodeURIComponent(room)}`;
  const call = async (path, opts = {}) => {
    // Exponential backoff: the free tier can briefly rate-limit.
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(base + path, { ...opts, cache: "no-store", headers: { ...headers, ...(opts.headers || {}) } });
        if (res.ok) return res.status === 204 ? null : res.json().catch(() => null);
        if (res.status < 500 && res.status !== 429) {
          // 401/403 on a write = the RLS lock on a row already submitted as final.
          throw Object.assign(new Error(`HTTP ${res.status}`), { locked: res.status === 401 || res.status === 403 });
        }
      } catch (e) {
        if (i === 2) throw e;
      }
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
    throw new Error("request failed");
  };
  return {
    mode: "online",
    async list() {
      const rows = await call(`?${q}&select=nick,data,updated_at`);
      return rows.map((r) => ({ nick: r.nick, ...r.data }));
    },
    async save(nick, data) {
      await call("?on_conflict=room,nick", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ room, nick, data, updated_at: new Date().toISOString() }),
      });
    },
    async remove(nick) {
      await call(`?${q}&nick=eq.${encodeURIComponent(nick)}`, { method: "DELETE" });
    },
  };
}

function localStore(room) {
  const k = `gd:${room}`;
  const read = () => JSON.parse(localStorage.getItem(k) || "{}");
  return {
    mode: "local",
    async list() {
      return Object.entries(read()).map(([nick, data]) => ({ nick, ...data }));
    },
    async save(nick, data) {
      const all = read();
      all[nick] = data;
      localStorage.setItem(k, JSON.stringify(all));
    },
    async remove(nick) {
      const all = read();
      delete all[nick];
      localStorage.setItem(k, JSON.stringify(all));
    },
  };
}
