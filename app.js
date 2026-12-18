import { MENU } from "./menu-data.js";
import { heads, headCount, MAX_EXTRA, SLOTS, WEEKDAYS, FLOOR_NAME, CAP_HOURS, withFee, median, dateRange, availability, commonDays, plan, openDates, topSlots, rankPlans } from "./core.js";import { createStore, CONFIG_NICK } from "./store.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slotLabel = (id) => SLOTS.find((s) => s.id === id).label;
const FLOORS = [["1", "1F 舞廳"], ["2", "2F KTV"], ["any", "都可以"]];

// No hash = the shared default room, so reopening the bare URL shows everyone's results; a hash opens a separate room.
const room = location.hash.slice(1) || "group-dinner";
const store = createStore(room);

const me = { nick: "", extra: 0, askCosplay: false, floor: null, budget: null, early: false, hours: CAP_HOURS, dishes: [], offDates: {}, offWeek: {}, prefDates: [] };
let cfg = { early: false, hostess: 0 };
let people = [];
let savedNick = localStorage.getItem(`gd:me:${room}`) || "";
// Set only after the final submit succeeded; this nick can no longer be edited from this browser.
let finalNick = localStorage.getItem(`gd:final:${room}`) || "";
let showCmp = false; // UI-only: show the before/after 20:00 price comparison
let timer = null;
const locked = () => !!finalNick && me.nick.trim() === finalNick;
const dates = dateRange(new Date(2027, 0, 2), 21); // 1/2 .. 1/22, matches FIRST_DATE..LAST_DATE in core.js
let selDate = "";

// ---- inputs (rendered once so polling never steals focus) ----
const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
const chip = (text, on, extra = "") => `<button type="button" class="chip ${extra}" aria-pressed="${on}">${esc(text)}</button>`;

function renderWeek() {
  const head = `<span></span>${SLOTS.map((s) => `<span class="note">${esc(s.label)}</span>`).join("")}`;
  const rows = WEEKDAYS.map((w, d) =>
    `<span>週${w}</span>` + SLOTS.map((s) => `<button type="button" class="chip on-off" data-wd="${d}" data-slot="${s.id}" aria-pressed="${!!me.offWeek[d]?.includes(s.id)}" aria-label="週${w} ${esc(s.label)} 不行" title="不行">✕</button>`).join(""),
  ).join("");
  $("weekGrid").innerHTML = head + rows;
}

// A date anyone else has blocked is hidden; my own blocks stay visible so I can undo them.
function renderOffDate() {
  const others = people.filter((p) => p.nick && p.nick !== me.nick.trim());
  const open = new Set(openDates(others, dates));
  const mine = (d) => (me.offDates[d]?.length || 0) > 0;
  const shown = dates.filter((d) => open.has(d) || mine(d));
  if (selDate && !shown.includes(selDate)) selDate = "";
  $("dateGrid").innerHTML = shown.map((d) => {
    const wd = WEEKDAYS[new Date(d + "T00:00:00").getDay()];
    return `<button type="button" class="chip day" data-pick="${d}" data-mine="${mine(d)}" aria-pressed="${d === selDate}">${+d.slice(5, 7)}/${+d.slice(8)}<small>${wd}</small></button>`;
  }).join("");
  $("hiddenNote").textContent = shown.length < dates.length ? `已有人不行的 ${dates.length - shown.length} 天已自動隱藏，不必再填。` : "";
  $("prefGrid").innerHTML = dates.filter((d) => open.has(d)).map((d) => {
    const wd = WEEKDAYS[new Date(d + "T00:00:00").getDay()];
    return `<button type="button" class="chip day" data-pref="${d}" aria-pressed="${!!me.prefDates?.includes(d)}">${+d.slice(5, 7)}/${+d.slice(8)}<small>${wd}</small></button>`;
  }).join("");
  $("offSlots").innerHTML = selDate ? SLOTS.map((s) => `<button type="button" class="chip on-off" data-slot="${s.id}" aria-pressed="${!!me.offDates[selDate]?.includes(s.id)}" aria-label="${esc(s.label)} 不行">${esc(s.label)} ✕</button>`).join("") : "";
}

// Party size stepper (base 1 = just me) and the optional "ask about cosplay for me" toggle.
function renderParty() {
  const n = heads(me);
  $("partyPick").innerHTML =
    `<span class="note">同行共幾人（含自己）</span><button type="button" class="chip" data-party="-1" aria-label="減少人數" ${n <= 1 ? "disabled" : ""}>−</button><b class="party-n">${n}</b><button type="button" class="chip" data-party="1" aria-label="增加人數" ${n >= MAX_EXTRA + 1 ? "disabled" : ""}>＋</button>`;
  $("cosplayPick").innerHTML = chip("請代為詢問能否角色扮演", !!me.askCosplay).replace("<button", '<button data-cosplay="1"');
}

function renderFloor() {
  $("floorPick").innerHTML = FLOORS.map(([v, t]) => chip(t, me.floor === v).replace("<button", `<button data-floor="${v}"`)).join("");
}

// Food shows its half price once I accept entering before 20:00 (drinks are never discounted).
const shownPrice = (m) => withFee(m.price * (me.early && m.kind === "food" ? 0.5 : 1));
function renderEarly() {
  $("earlyPick").innerHTML = chip("接受 20:00 前入場（餐點半價）", !!me.early).replace("<button", '<button data-early="1"');
}
// Longest stay I can do; the plans bill the shortest of everyone's answers.
function renderStay() {
  $("stayPick").innerHTML = [1, 2, 3].map((h) => chip(`${h} 小時${h === CAP_HOURS ? "以上" : ""}`, me.hours === h).replace("<button", `<button data-stay="${h}"`)).join("");
}
const dishRow = (m) => `<div class="dish" data-row="${m.id}"><label><input type="checkbox" data-dish="${m.id}" ${me.dishes.includes(m.id) ? "checked" : ""}> ${esc(m.name)}</label><span class="votes" data-votes="${m.id}"></span><span class="price">${shownPrice(m)}</span></div>`;
function group(items, withKind) {
  let cat = "", html = "";
  for (const m of items) {
    const c = withKind ? `${m.kind === "food" ? "餐點" : "酒水"}・${m.cat}` : m.cat;
    if (c !== cat) html += `<div class="cat">${esc((cat = c))}</div>`;
    html += dishRow(m);
  }
  return html;
}
function renderMenu() {
  const food = MENU.filter((x) => x.floor === "all");
  const drinks = (f) => MENU.filter((x) => x.floor === f);
  $("menu").innerHTML =
    `<details open><summary><b>餐點（1F、2F 共用）</b></summary>${group(food)}</details>` +
    ["2", "1"].map((f) => `<details><summary><b>${FLOOR_NAME[f]} 酒水</b></summary>${group(drinks(f))}</details>`).join("");
}

// ---- results (re-rendered on every poll) ----
// Everyone's stored data plus my unsubmitted draft; the draft is a preview only until "送出".
const roster = () => {
  const mine = me.nick.trim();
  const others = people.filter((p) => p.nick && p.nick !== mine);
  return mine ? [...others, { ...me, nick: mine }] : others;
};
const planName = (r) => `${r.floor === "1" ? "1F 舞廳" : "2F KTV"}・${r.early ? "20:00 前入場（早鳥）" : "20:00 後入場"}`;
const planCard = (r) => {
  const alt = r.combos.slice(1).map((c, i) => `<li>第 ${i + 2} 組：${c.items.map((m) => esc(m.name)).join("、")}（♡ ${c.votes}・合計 ${c.total}・每人 ${c.perPerson}）</li>`).join("");
  const alts = alt ? `<p class="note">其他高票組合（同樣符合預算中位數）</p><ul>${alt}</ul>` : "";
  const rows = r.picked.map((m) => `<tr><td>${esc(m.name)}</td><td class="num" title="${m.votes} 票">♡ ${m.votes}</td><td class="num">${m.line}</td></tr>`).join("");
  const skip = r.skipped.length ? `<p class="note">超出預算、未列入：${r.skipped.map((m) => esc(m.name)).join("、")}</p>` : "";
  const over = r.overBudget ? `<p class="over">固定費用（包廂、人頭、公關）已超過人均中位數，請調高預算或換樓層。</p>` : "";
  const lateOnes = r.early && r.earlyCount < r.n ? `<p class="warn">有 ${r.n - r.earlyCount} 人未勾選接受 20:00 前入場，此方案需他們提早到。</p>` : "";
  const head = `人頭費 200×${r.n}`;
  const credit = r.credit ? `<tr><td>人頭費抵餐飲</td><td></td><td class="num">−${r.credit}</td></tr>` : "";
  const split = r.perPerson * r.n - r.total;
  return `<div class="card"><div class="card-head"><b class="pill-title">${planName(r)}</b><span class="meta">${r.n} 人・預算中位數 ${r.cap ?? "—"}/人・${r.earlyCount}／${r.n} 人接受 20:00 前入場</span></div>
    <table><tr><td>${esc(r.roomName)}（${r.n} 人）${r.hours} 小時</td><td></td><td class="num">${r.room}</td></tr>
    <tr><td>${head}</td><td></td><td class="num">${r.head}</td></tr>
    ${r.hostess ? `<tr><td>公關</td><td></td><td class="num">${r.hostess}</td></tr>` : ""}${rows}${credit}</table>
    <div class="total"><span>合計 <b>${r.total}</b></span><span>每人 <b>${r.perPerson}</b></span></div>
    <p class="note">均攤：合計 ${r.total} ÷ ${r.n} 人，無條件進位${split ? `，多收 ${split} 元` : "，剛好整除"}；以上金額皆已含一成服務費${r.creditable ? "。2F 人頭費可抵餐飲，餐飲不足時仍收人頭費" : "。1F 人頭費不可抵餐飲"}</p>${over}${lateOnes}${skip}${alts}</div>`;
};

function renderResults() {
  const named = roster();
  const rows = availability(named, dates);
  const days = commonDays(rows);
  const budgets = named.map((p) => p.budget).filter((b) => b > 0);
  const med = median(budgets);
  const votes = { 1: 0, 2: 0, any: 0 };
  named.forEach((p) => p.floor && (votes[p.floor] += heads(p)));
  const total = headCount(named);
  const askN = named.filter((p) => p.askCosplay).length;
  const lead = votes[1] === votes[2] ? "平手" : votes[1] > votes[2] ? "1F 舞廳" : "2F KTV";

  $("summary").textContent = named.length
    ? `${total} 人填寫・共同可行 ${days.length} 天・人均中位數 ${med ?? "—"}・樓層領先：${named.some((p) => p.floor) ? lead : "—"}`
    : "尚無人填寫，你是第一位！";

  const top5 = named.length
    ? topSlots(rows, named, 5).map((x, i) => `<li>${i + 1}. ${+x.date.slice(5, 7)}/${+x.date.slice(8)}（週${WEEKDAYS[new Date(x.date + "T00:00:00").getDay()]}）${esc(slotLabel(x.slot))}${x.hearts ? `・♡ ${x.hearts}` : ""}・${x.blocked.length ? `不行：${x.blocked.map(esc).join("、")}` : '<span class="tag ok">全員可</span>'}</li>`).join("")
    : "";
  const ranked = rankPlans(named, MENU, cfg);
  const earlyN = named.reduce((s, p) => s + (p.early ? heads(p) : 0), 0);
  const dishVotes = {};
  named.forEach((p) => (p.dishes || []).forEach((id) => (dishVotes[id] = (dishVotes[id] || 0) + heads(p))));
  const topDishes = MENU.filter((m) => dishVotes[m.id]).sort((a, b) => dishVotes[b.id] - dishVotes[a.id] || a.id.localeCompare(b.id)).slice(0, 3);
  const cmpLine = (f) => {
    const e = plan(f, named, MENU, { ...cfg, early: true });
    const l = plan(f, named, MENU, { ...cfg, early: false });
    return e && l ? `<p>${FLOOR_NAME[f]}：20:00 後入場 每人 ${l.perPerson}（合計 ${l.total}）／20:00 前入場 每人 ${e.perPerson}（合計 ${e.total}），差 ${l.perPerson - e.perPerson} 元/人。</p>` : "";
  };
  const cmp = showCmp
    ? named.length
      ? `${cmpLine("2")}${cmpLine("1")}<p class="note">早鳥僅餐點半價；2F 包廂只算 1 小時。</p>`
      : '<p class="empty">尚無人填寫，無法比較。</p>'
    : "";

  const tally = {};
  named.forEach((p) => (p.prefDates || []).forEach((d) => (tally[d] = (tally[d] || 0) + heads(p))));
  const prefList = Object.entries(tally).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  const pref = prefList.length
    ? `<h3>最期望的日期</h3><p>${prefList.map(([d, c]) => `${+d.slice(5, 7)}/${+d.slice(8)}（週${WEEKDAYS[new Date(d + "T00:00:00").getDay()]}）♡ ${c}`).map(esc).join("・")}</p>`
    : "";

  $("results").innerHTML = `
    <h3>參與者（${total}）</h3>
    <div class="chips">${named.length ? named.map((p) => `<span class="tag who">${esc(p.nick)}${heads(p) > 1 ? ` ＋${heads(p) - 1}` : ""}</span>`).join("") : '<span class="empty">尚無資料</span>'}</div>
    <h3>樓層票數</h3>
    <div class="chips"><span class="tag">1F 舞廳 <b>${votes[1]}</b></span><span class="tag">2F KTV <b>${votes[2]}</b></span><span class="tag">都可以 <b>${votes.any}</b></span><span class="tag">接受 20:00 前入場 <b>${earlyN}／${total}</b></span>${askN ? `<span class="tag">請代問角色扮演 <b>${askN}</b></span>` : ""}</div>
    <h3>前五組日期與時段</h3>
    ${top5 ? `<ul>${top5}</ul>` : '<p class="empty">尚無資料</p>'}
    ${pref}
    <h3>最多人選的餐點／酒水</h3>
    <div class="chips">${topDishes.length ? topDishes.map((m) => `<span class="tag">${esc(m.name)} ♡ <b>${dishVotes[m.id]}</b></span>`).join("") : '<span class="empty">尚無資料</span>'}</div>
    <h3>方案（1F、2F 全列，依全體 ${total} 人計算）</h3>
    <div class="chips">
      ${chip("公關 +1（2F 一鐘／1F 10 分鐘）", cfg.hostess > 0).replace("<button", '<button data-cfg="hostess"')}
      ${chip("比較 20:00 前後入場", showCmp).replace("<button", '<button data-cmp="1"')}    </div>
    ${cmp}
    ${ranked.length ? ranked.map(planCard).join("") : '<p class="empty">尚無人填寫</p>'}
    <p class="note">價格以現場為準。</p>`;

  const count = (id) => named.reduce((s, p) => s + (p.dishes?.includes(id) ? heads(p) : 0), 0);
  const top = Math.max(1, ...MENU.map((m) => count(m.id)));
  for (const m of MENU) {
    const v = count(m.id);
    const row = document.querySelector(`[data-row="${m.id}"]`);
    if (!row) continue;
    row.style.setProperty("--v", v / top);
    row.querySelector(".votes").textContent = v ? `♡ ${v}` : "";
  }
}

// ---- sync ----
async function poll() {
  try {
    const rows = await store.list();
    const c = rows.find((r) => r.nick === CONFIG_NICK);
    if (c) cfg = { ...cfg, ...c };
    people = rows.filter((r) => r.nick !== CONFIG_NICK);
    renderOffDate();
    renderResults();
    $("mode").textContent = store.mode === "local" ? "本機測試模式：資料只存在這個瀏覽器。" : "";
  } catch {
    $("mode").textContent = "連線不穩，自動重試中。";
  }
}

// Any change only updates the local draft and the live preview; nothing reaches the database until submit().
function touch() {
  if (!locked()) localStorage.setItem(`gd:draft:${room}`, JSON.stringify(me));
  renderResults();
}
const say = (t) => { $("submitNote").textContent = t; };
function applyLock() {
  const on = locked();
  ["nick", "budget", "submit"].forEach((id) => ($(id).disabled = on));
  document.body.classList.toggle("locked", on);
  if (on) say("已送出最終選擇，不能再修改。");
}
async function submit() {
  if (locked()) return;
  const nick = me.nick.trim();
  if (!nick || nick === CONFIG_NICK) return say("請先填暱稱。");
  if (!me.floor) return say("請先選樓層。");
  $("submit").disabled = true;
  try {
    const rows = await store.list();
    if (rows.some((r) => r.nick === nick && r.final)) return say("這個暱稱已有人送出最終選擇，不能覆蓋，請換暱稱。");
    if (!confirm("送出後不能再修改，確定送出嗎？")) return say("已取消，尚未送出。");
    const { nick: _n, ...data } = me;
    await store.save(nick, { ...data, final: true });
    finalNick = savedNick = nick;
    localStorage.setItem(`gd:me:${room}`, nick);
    localStorage.setItem(`gd:final:${room}`, nick);
    localStorage.removeItem(`gd:draft:${room}`);
    await poll();
  } catch (e) {
    say(e.locked ? "這個暱稱已被送出並由資料庫鎖定，請換暱稱。" : "送出失敗，請稍後再按一次。");
  } finally {
    applyLock();
    if (!locked()) $("submit").disabled = false;
  }
}
const saveCfg = async () => {
  const { ...data } = cfg;
  await store.save(CONFIG_NICK, data);
  poll();
};

// ---- events ----
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.id === "submit") return;
  if (b.dataset.cmp) {
    showCmp = !showCmp;
    return renderResults();
  }
  if (b.dataset.cfg === "hostess") {
    cfg.hostess = cfg.hostess > 0 ? 0 : 1;
    return saveCfg();
  }
  if (locked()) return;
  if (b.dataset.party) {
    me.extra = Math.min(MAX_EXTRA, Math.max(0, heads(me) - 1 + +b.dataset.party));
    renderParty();
  } else if (b.dataset.cosplay) {
    me.askCosplay = !me.askCosplay;
    renderParty();
  } else if (b.dataset.early) {
    me.early = !me.early;
    renderEarly();
    renderMenu();
  } else if (b.dataset.stay) {
    me.hours = +b.dataset.stay;
    renderStay();
  } else if (b.dataset.wd !== undefined) {
    const d = b.dataset.wd;
    me.offWeek[d] = toggle(me.offWeek[d] || [], b.dataset.slot);
    renderWeek();
  } else if (b.dataset.pref) {
    me.prefDates = toggle(me.prefDates || [], b.dataset.pref);
    renderOffDate();
  } else if (b.dataset.pick) {
    selDate = selDate === b.dataset.pick ? "" : b.dataset.pick;
    return renderOffDate();
  } else if (b.closest("#offSlots") && selDate) {
    me.offDates[selDate] = toggle(me.offDates[selDate] || [], b.dataset.slot);
    renderOffDate();
  } else if (b.dataset.floor) {
    me.floor = b.dataset.floor;
    renderFloor();
  } else return;
  touch();
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.dish) {
    if (locked()) { t.checked = me.dishes.includes(t.dataset.dish); return; }
    me.dishes = toggle(me.dishes, t.dataset.dish);
    touch();
  }
});
$("nick").addEventListener("input", (e) => { me.nick = e.target.value; say(""); touch(); });
$("budget").addEventListener("input", (e) => { me.budget = +e.target.value > 0 ? +e.target.value : null; touch(); });
$("submit").addEventListener("click", submit);

// ---- boot ----
(async function boot() {
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem(`gd:draft:${room}`) || "null"); } catch { /* ignore corrupt draft */ }
  if (draft && !finalNick) {
    Object.assign(me, draft);
  } else if (savedNick) {
    me.nick = savedNick; // keep the lock even if the server is unreachable
    const mine = (await store.list().catch(() => [])).find((r) => r.nick === savedNick);
    if (mine) {
      const { nick, final: _f, ...rest } = mine;
      Object.assign(me, { nick }, rest);
    }
  }
  $("nick").value = me.nick;
  $("budget").value = me.budget ?? "";
  applyLock();
  renderParty(); renderWeek(); renderOffDate(); renderFloor(); renderEarly(); renderStay(); renderMenu();
  await poll();
  timer = setInterval(() => { if (!document.hidden) poll(); }, 3000);
})();
