import { MENU } from "./menu-data.js";
import { SLOTS, WEEKDAYS, FLOOR_NAME, CAP_HOURS, withFee, median, dateRange, availability, commonDays, nearMisses, plan } from "./core.js";
import { createStore, CONFIG_NICK } from "./store.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slotLabel = (id) => SLOTS.find((s) => s.id === id).label;
const FLOORS = [["1", "1F 舞廳"], ["2", "2F KTV"], ["any", "都可以"]];

// Room id lives in the URL hash so the link itself is the shared secret.
if (!location.hash.slice(1)) location.hash = Math.random().toString(36).slice(2, 12);
const room = location.hash.slice(1);
const store = createStore(room);

const me = { nick: "", floor: null, budget: null, dishes: [], offDates: {}, offWeek: {} };
let cfg = { hours: 3, early: false, hostess: 0 };
let people = [];
let savedNick = localStorage.getItem(`gd:me:${room}`) || "";
let timer = null;
const dates = dateRange(new Date(), 56);

// ---- inputs (rendered once so polling never steals focus) ----
const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
const chip = (text, on, extra = "") => `<button type="button" class="chip ${extra}" aria-pressed="${on}">${esc(text)}</button>`;

function renderWeek() {
  const head = `<span></span>${SLOTS.map((s) => `<span class="note">${esc(s.label)}</span>`).join("")}`;
  const rows = WEEKDAYS.map((w, d) =>
    `<span>週${w}</span>` + SLOTS.map((s) => `<button type="button" class="chip on-off" data-wd="${d}" data-slot="${s.id}" aria-pressed="${!!me.offWeek[d]?.includes(s.id)}">不行</button>`).join(""),
  ).join("");
  $("weekGrid").innerHTML = head + rows;
}

function renderOffDate() {
  const d = $("offDate").value;
  $("offSlots").innerHTML = d ? SLOTS.map((s) => `<button type="button" class="chip on-off" data-slot="${s.id}" aria-pressed="${!!me.offDates[d]?.includes(s.id)}">${esc(s.label)} 不行</button>`).join("") : "";
  const list = Object.entries(me.offDates).filter(([, v]) => v.length).sort();
  $("offList").innerHTML = list.map(([date, v]) => `<button type="button" class="chip" data-date="${date}" aria-pressed="false">${esc(date.slice(5))} ${v.map((x) => slotLabel(x).slice(0, 2)).join("/")} ✕</button>`).join("");
}

function renderFloor() {
  $("floorPick").innerHTML = FLOORS.map(([v, t]) => chip(t, me.floor === v).replace("<button", `<button data-floor="${v}"`)).join("");
}

function renderMenu() {
  let html = "";
  for (const floor of ["2", "1"]) {
    html += `<details ${floor === "2" ? "open" : ""}><summary><b>${FLOOR_NAME[floor]}</b></summary>`;
    let cat = "";
    for (const m of MENU.filter((x) => x.floor === floor)) {
      const c = `${m.kind === "food" ? "餐點" : "酒水"}・${m.cat}`;
      if (c !== cat) html += `<div class="cat">${esc((cat = c))}</div>`;
      html += `<div class="dish"><label><input type="checkbox" data-dish="${m.id}" ${me.dishes.includes(m.id) ? "checked" : ""}> ${esc(m.name)} <span class="note" data-votes="${m.id}"></span></label><span class="price">${withFee(m.price)}</span></div>`;
    }
    html += "</details>";
  }
  $("menu").innerHTML = html;
}

// ---- results (re-rendered on every poll) ----
const planCard = (floor, shared) => {
  const r = plan(floor, people, MENU, shared);
  if (!r) return `<div class="card"><b>${FLOOR_NAME[floor]}</b><p class="empty">尚無人選此樓層</p></div>`;
  const rows = r.picked.map((m) => `<tr><td>${esc(m.name)}</td><td class="num">${m.votes} 票</td><td class="num">${m.line}</td></tr>`).join("");
  const skip = r.skipped.length ? `<p class="note">超出預算、未列入：${r.skipped.map((m) => esc(m.name)).join("、")}</p>` : "";
  const over = r.overBudget ? `<p class="warn">光是包廂與人頭費就超過人均中位數，請調高預算或換樓層。</p>` : "";
  const head = `人頭費 200×${r.n}`;
  const credit = r.credit ? `<tr><td>人頭費抵餐飲</td><td></td><td class="num">−${r.credit}</td></tr>` : "";
  return `<div class="card"><b>${FLOOR_NAME[floor]}</b>・${r.n} 人・預算中位數 ${r.cap ?? "—"}/人
    <table><tr><td>包廂 ${r.hours} 小時</td><td></td><td class="num">${r.room}</td></tr>
    <tr><td>${head}</td><td></td><td class="num">${r.head}</td></tr>
    ${r.hostess ? `<tr><td>公關</td><td></td><td class="num">${r.hostess}</td></tr>` : ""}${rows}${credit}</table>
    <p><b>合計 ${r.total}・每人 ${r.perPerson}</b>（以上金額皆已含一成服務費；每人無條件進位）${r.creditable ? "。2F 人頭費可抵餐飲，餐飲不足時仍收人頭費" : "。1F 人頭費不可抵餐飲"}</p>${over}${skip}</div>`;
};

function renderResults() {
  const named = people.filter((p) => p.nick);
  const rows = availability(named, dates);
  const days = commonDays(rows);
  const budgets = named.map((p) => p.budget).filter((b) => b > 0);
  const med = median(budgets);
  const votes = { 1: 0, 2: 0, any: 0 };
  named.forEach((p) => p.floor && votes[p.floor]++);
  const lead = votes[1] === votes[2] ? "平手" : votes[1] > votes[2] ? "1F 舞廳" : "2F KTV";

  $("summary").textContent = named.length
    ? `${named.length} 人填寫・共同可行 ${days.length} 天・人均中位數 ${med ?? "—"}・樓層領先：${named.some((p) => p.floor) ? lead : "—"}`
    : "尚無人填寫，你是第一位！";

  const common = days.length
    ? days.slice(0, 20).map((d) => `<li>${esc(d.date)}（週${WEEKDAYS[new Date(d.date + "T00:00:00").getDay()]}）${d.slots.map((s) => esc(slotLabel(s))).join("、")}</li>`).join("")
    : "";
  const near = !days.length && named.length
    ? `<p class="warn">目前沒有所有人都可以的時段。最接近的：</p><ul>${nearMisses(rows).map((x) => `<li>${esc(x.date)} ${esc(slotLabel(x.slot))}，不行：${x.blocked.map(esc).join("、")}</li>`).join("")}</ul>`
    : "";

  $("results").innerHTML = `
    <h3>參與者（${named.length}）</h3>
    <p>${named.length ? named.map((p) => esc(p.nick)).join("、") : '<span class="empty">尚無資料</span>'}</p>
    <h3>樓層票數</h3>
    <p>1F 舞廳 ${votes[1]}・2F KTV ${votes[2]}・都可以 ${votes.any}</p>
    <h3>大家共同可以的時段${days.length > 20 ? "（前 20 天）" : ""}</h3>
    ${common ? `<ul>${common}</ul>` : near || '<p class="empty">尚無資料</p>'}
    <h3>建議方案</h3>
    <div class="chips">
      ${chip("2F 早鳥（20:00 前）", cfg.early).replace("<button", '<button data-cfg="early"')}
      ${chip("公關 +1 鐘", cfg.hostess > 0).replace("<button", '<button data-cfg="hostess"')}
      <label>包廂小時 <input id="hours" type="number" min="1" max="${CAP_HOURS}" value="${cfg.hours}" style="width:4rem"></label>
    </div>
    ${planCard("2", cfg)}${planCard("1", { ...cfg, early: false })}
    <p class="note">1F 包廂分級（6 人以下 600／以上 800 每小時）為估算；2F 價格來自官網 2020 年資訊與自備文件，實際以現場為準。</p>`;

  for (const m of MENU) {
    const el = document.querySelector(`[data-votes="${m.id}"]`);
    const v = named.filter((p) => p.dishes?.includes(m.id)).length;
    if (el) el.textContent = v ? `(${v})` : "";
  }
}

// ---- sync ----
async function poll() {
  try {
    const rows = await store.list();
    const c = rows.find((r) => r.nick === CONFIG_NICK);
    if (c) cfg = { ...cfg, ...c };
    people = rows.filter((r) => r.nick !== CONFIG_NICK);
    if (document.activeElement?.id !== "hours") renderResults(); // don't steal focus while typing hours
    $("mode").textContent = store.mode === "local" ? "目前為本機測試模式（尚未連線資料庫），資料只存在這個瀏覽器。" : "";
  } catch {
    $("mode").textContent = "連線不穩，稍後自動重試。";
  }
}

let saveT;
function queueSave() {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    const nick = me.nick.trim();
    if (!nick) return;
    if (savedNick && savedNick !== nick) await store.remove(savedNick);
    savedNick = nick;
    localStorage.setItem(`gd:me:${room}`, nick);
    const { nick: _n, ...data } = me;
    await store.save(nick, data);
    poll();
  }, 400);
}
const saveCfg = async () => {
  const { ...data } = cfg;
  await store.save(CONFIG_NICK, data);
  poll();
};

// ---- events ----
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.wd !== undefined) {
    const d = b.dataset.wd;
    me.offWeek[d] = toggle(me.offWeek[d] || [], b.dataset.slot);
    renderWeek();
  } else if (b.closest("#offSlots")) {
    const d = $("offDate").value;
    me.offDates[d] = toggle(me.offDates[d] || [], b.dataset.slot);
    renderOffDate();
  } else if (b.dataset.date) {
    delete me.offDates[b.dataset.date];
    renderOffDate();
  } else if (b.dataset.floor) {
    me.floor = b.dataset.floor;
    renderFloor();
  } else if (b.dataset.cfg === "early") {
    cfg.early = !cfg.early;
    return saveCfg();
  } else if (b.dataset.cfg === "hostess") {
    cfg.hostess = cfg.hostess > 0 ? 0 : 1;
    return saveCfg();
  } else return;
  queueSave();
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "hours") {
    cfg.hours = Math.min(Math.max(+t.value || 3, 1), CAP_HOURS);
    saveCfg();
  } else if (t.dataset.dish) {
    me.dishes = toggle(me.dishes, t.dataset.dish);
    queueSave();
  } else if (t.id === "offDate") renderOffDate();
});
$("nick").addEventListener("input", (e) => { me.nick = e.target.value; queueSave(); });
$("budget").addEventListener("input", (e) => { me.budget = +e.target.value > 0 ? +e.target.value : null; queueSave(); });

// ---- boot ----
(async function boot() {
  if (savedNick) {
    const mine = (await store.list().catch(() => [])).find((r) => r.nick === savedNick);
    if (mine) {
      const { nick, ...rest } = mine;
      Object.assign(me, { nick }, rest);
      $("nick").value = nick;
      $("budget").value = me.budget ?? "";
    }
  }
  renderWeek(); renderOffDate(); renderFloor(); renderMenu();
  await poll();
  timer = setInterval(() => { if (!document.hidden) poll(); }, 3000);
})();
