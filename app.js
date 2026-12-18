import { MENU } from "./menu-data.js";
import { SLOTS, WEEKDAYS, FLOOR_NAME, CAP_HOURS, withFee, median, dateRange, availability, commonDays, nearMisses, plan, openDates } from "./core.js";
import { createStore, CONFIG_NICK } from "./store.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slotLabel = (id) => SLOTS.find((s) => s.id === id).label;
const FLOORS = [["1", "1F 舞廳"], ["2", "2F KTV"], ["any", "都可以"]];

// No hash = the shared default room, so reopening the bare URL shows everyone's results; a hash opens a separate room.
const room = location.hash.slice(1) || "group-dinner";
const store = createStore(room);

const me = { nick: "", floor: null, budget: null, dishes: [], offDates: {}, offWeek: {}, prefDates: [] };
let cfg = { hours: 3, early: false, hostess: 0 };
let people = [];
let savedNick = localStorage.getItem(`gd:me:${room}`) || "";
let timer = null;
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

function renderFloor() {
  $("floorPick").innerHTML = FLOORS.map(([v, t]) => chip(t, me.floor === v).replace("<button", `<button data-floor="${v}"`)).join("");
}

const dishRow = (m) => `<div class="dish" data-row="${m.id}"><label><input type="checkbox" data-dish="${m.id}" ${me.dishes.includes(m.id) ? "checked" : ""}> ${esc(m.name)}</label><span class="votes" data-votes="${m.id}"></span><span class="price">${withFee(m.price)}</span></div>`;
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
const planCard = (floor, shared) => {
  const r = plan(floor, people, MENU, shared);
  if (!r) return `<div class="card"><b>${FLOOR_NAME[floor]}</b><p class="empty">尚無人選此樓層</p></div>`;
  const rows = r.picked.map((m) => `<tr><td>${esc(m.name)}</td><td class="num" title="${m.votes} 票">♡ ${m.votes}</td><td class="num">${m.line}</td></tr>`).join("");
  const skip = r.skipped.length ? `<p class="note">超出預算、未列入：${r.skipped.map((m) => esc(m.name)).join("、")}</p>` : "";
  const over = r.overBudget ? `<p class="warn">光是固定費用（包廂、人頭、公關）就超過人均中位數，請調高預算或換樓層。</p>` : "";
  const head = `人頭費 200×${r.n}`;
  const credit = r.credit ? `<tr><td>人頭費抵餐飲</td><td></td><td class="num">−${r.credit}</td></tr>` : "";
  return `<div class="card"><b>${FLOOR_NAME[floor]}</b>・${r.n} 人・預算中位數 ${r.cap ?? "—"}/人
    <table>${floor === "1" ? "" : `<tr><td>包廂 ${r.hours} 小時</td><td></td><td class="num">${r.room}</td></tr>`}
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
    ? days.slice(0, 21).map((d) => `<li>${esc(d.date)}（週${WEEKDAYS[new Date(d.date + "T00:00:00").getDay()]}）${d.slots.map((s) => esc(slotLabel(s))).join("、")}</li>`).join("")
    : "";
  const near = !days.length && named.length
    ? `<p class="warn">目前沒有所有人都可以的時段。最接近的：</p><ul>${nearMisses(rows).map((x) => `<li>${esc(x.date)} ${esc(slotLabel(x.slot))}，不行：${x.blocked.map(esc).join("、")}</li>`).join("")}</ul>`
    : "";

  const tally = {};
  named.forEach((p) => (p.prefDates || []).forEach((d) => (tally[d] = (tally[d] || 0) + 1)));
  const prefList = Object.entries(tally).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  const pref = prefList.length
    ? `<h3>最期望的日期</h3><p>${prefList.map(([d, c]) => `${+d.slice(5, 7)}/${+d.slice(8)}（週${WEEKDAYS[new Date(d + "T00:00:00").getDay()]}）♡ ${c}`).map(esc).join("・")}</p>`
    : "";

  $("results").innerHTML = `
    <h3>參與者（${named.length}）</h3>
    <p>${named.length ? named.map((p) => esc(p.nick)).join("、") : '<span class="empty">尚無資料</span>'}</p>
    <h3>樓層票數</h3>
    <p>1F 舞廳 ${votes[1]}・2F KTV ${votes[2]}・都可以 ${votes.any}</p>
    <h3>大家共同可以的時段${days.length > 21 ? "（前 21 天）" : ""}</h3>
    ${common ? `<ul>${common}</ul>` : near || '<p class="empty">尚無資料</p>'}
    ${pref}
    <h3>建議方案</h3>
    <div class="chips">
      ${chip("2F 早鳥（20:00 前入場，餐點半價；建議 19:30 前）", cfg.early).replace("<button", '<button data-cfg="early"')}
      ${chip("公關 +1（2F 一鐘／1F 10 分鐘）", cfg.hostess > 0).replace("<button", '<button data-cfg="hostess"')}
      <label>2F 包廂小時 <input id="hours" type="number" min="1" max="${CAP_HOURS}" value="${cfg.hours}" style="width:4rem"></label>
    </div>
    ${planCard("2", cfg)}${planCard("1", { ...cfg, early: false })}
    <p class="note">價格依自備文件（金錢豹.txt），實際以現場為準。</p>`;

  const count = (id) => named.filter((p) => p.dishes?.includes(id)).length;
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
  }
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
