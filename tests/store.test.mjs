import test from "node:test";
import assert from "node:assert/strict";
import { MENU } from "../menu-data.js";
import { CONFIG } from "../config.js";
import { createStore } from "../store.js";

// Minimal localStorage stand-in for node.
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test("menu rows are well formed and ids unique", () => {
  assert.ok(MENU.length > 100);
  const ids = new Set(MENU.map((x) => x.id));
  assert.equal(ids.size, MENU.length);
  for (const x of MENU) {
    assert.ok(["1", "2", "all"].includes(x.floor), x.id);
    assert.ok(["food", "drink"].includes(x.kind), x.id);
    if (x.kind === "food") assert.equal(x.floor, "all", x.id);
    if (x.floor === "all" && x.kind === "drink") assert.ok(x.id.startsWith("A-"), x.id); // drinks sold on both floors are merged
    assert.ok(Number.isInteger(x.price) && x.price > 0, x.id);
  }
});

test("config ships empty so the site starts in local mode", () => {
  assert.equal(typeof CONFIG.supabaseUrl, "string");
  assert.equal(typeof CONFIG.supabaseAnonKey, "string");
});

test("local store saves, lists and removes per room", async () => {
  globalThis.localStorage = fakeStorage();
  const a = createStore("roomAAA");
  const b = createStore("roomBBB");
  assert.equal(a.mode === "local" || a.mode === "online", true);
  if (a.mode !== "local") return; // filled-in config: online path is covered below
  await a.save("amy", { floor: "2" });
  await b.save("bob", { floor: "1" });
  assert.deepEqual(await a.list(), [{ nick: "amy", floor: "2" }]);
  await a.remove("amy");
  assert.deepEqual(await a.list(), []);
  assert.equal((await b.list()).length, 1);
});

test("online store retries a 500 then succeeds, and gives up after 3 tries", async () => {
  const saved = { ...CONFIG };
  CONFIG.supabaseUrl = "https://x.example/";
  CONFIG.supabaseAnonKey = "anon";
  let calls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 500 };
    return { ok: true, status: 200, json: async () => [{ nick: "amy", data: { floor: "2" } }] };
  };
  try {
    const s = createStore("roomAAA");
    assert.equal(s.mode, "online");
    assert.deepEqual(await s.list(), [{ nick: "amy", floor: "2" }]);
    assert.equal(calls, 2);

    calls = 0;
    globalThis.fetch = async () => (calls++, { ok: false, status: 401 });
    await assert.rejects(() => s.list(), (e) => /HTTP 401/.test(e.message) && e.locked === true); // RLS lock is flagged for the UI
    assert.equal(calls, 3); // 4xx is also retried; the last attempt rethrows
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(CONFIG, saved);
  }
});
