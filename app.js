import { MENU } from "./menu-data.js";
import { FINISH_BY, EARLY_LABEL, stayHours, slotWindow, clock, heads, headCount, MAX_EXTRA, SLOTS, WEEKDAYS, FLOOR_NAME, CAP_HOURS, withFee, median, dateRange, availability, commonDays, normalizePerson, plan, openDates, topSlots, topPlans, upcoming, ymd } from "./core.js";
import { esc, planName, STATUS, top5Card, planCard as planCardOf, setHtmlKeepOpen, validNick } from "./view.js";
import { createStore, CONFIG_NICK } from "./store.js";

const $ = (id) => document.getElementById(id);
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
let top5Cfg = { hostess: 0, early: false }; // UI-only: Top 5 has its own copy of the toggles, computed apart from the plan cards
let viewEarly = false; // UI-only (never saved): which 20:00 slot the floor cards show
let timer = null;
const locked = () => !!finalNick && me.nick.trim() === finalNick;
const dates = upcoming(dateRange(new Date(2027, 0, 2), 21), ymd(new Date())); // 1/2 .. 1/22, matches FIRST_DATE..LAST_DATE in core.js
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

// Every date stays selectable; dates someone else has blocked are only dimmed.
function renderOffDate() {
  const others = people.filter((p) => p.nick && p.nick !== me.nick.trim());
  const open = new Set(openDates(others, dates));
  const mine = (d) => (me.offDates[d]?.length || 0) > 0;
  $("dateGrid").innerHTML = dates.map((d) => {
    const wd = WEEKDAYS[new Date(d + "T00:00:00").getDay()];
    const blocked = !open.has(d);
    return `<button type="button" class="chip day" data-pick="${d}" data-mine="${mine(d)}" aria-pressed="${d === selDate}"${blocked ? ' style="opacity:.55" title="已有人不行"' : ""}>${+d.slice(5, 7)}/${+d.slice(8)}<small>${wd}</small></button>`;
  }).join("");
  $("hiddenNote").textContent = dates.length ? "" : "可填寫的日期（1/2–1/22）已全部過去，無法再標示不行的時間。";
  $("prefGrid").innerHTML = dates.map((d) => {
    const wd = WEEKDAYS[new Date(d + "T00:00:00").getDay()];
    return `<button type="button" class="chip day" data-pref="${d}" aria-pressed="${!!me.prefDates?.includes(d)}"${open.has(d) ? "" : ' style="opacity:.55" title="已有人不行"'}>${+d.slice(5, 7)}/${+d.slice(8)}<small>${wd}</small></button>`;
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

// Food shows its half price once I accept finishing by 20:00 (drinks are never discounted).
const shownPrice = (m) => withFee(m.price * (me.early && m.kind === "food" ? 0.5 : 1));
function renderEarly() {
  $("earlyPick").innerHTML = chip(`接受${EARLY_LABEL}（餐點半價）`, !!me.early).replace("<button", '<button data-early="1"');
}
// Longest stay I can do; the plans bill and recommend the median of everyone's answers.
function renderStay() {
  $("stayPick").innerHTML = [1, 2, 3].map((h) => chip(`${h} 小時${h === CAP_HOURS ? "以上" : ""}`, me.hours === h).replace("<button", `<button data-stay="${h}"`)).join("");
}
const dishRow = (m) => `<div class="dish" data-row="${m.id}"><label><input type="checkbox" data-dish="${m.id}" ${me.dishes.includes(m.id) ? "checked" : ""}> ${esc(m.name)}</label><span class="votes" data-votes="${m.id}"></span><span class="price">${shownPrice(m)}</span></div>`;
function group(items, head) {
  let cat = "", html = "";
  for (const m of items) {
    const c = head ? head(m) : m.cat;
    if (c !== cat) html += `<div class="cat">${esc((cat = c))}</div>`;
    html += dishRow(m);
  }
  return html;
}
function renderMenu() {
  const food = MENU.filter((x) => x.floor === "all");
  // One drinks block for both floors: shared items first, then each floor's own (tagged by floor).
  const drinks = ["all", "2", "1"].flatMap((f) => MENU.filter((x) => x.kind !== "food" && x.floor === f));
  $("menu").innerHTML =
    `<details open><summary><b>餐點（1F、2F 共用）</b></summary>${group(food)}</details>` +
    `<details><summary><b>酒水（1F、2F）</b></summary>${group(drinks, (m) => `${m.floor === "all" ? "共通" : FLOOR_NAME[m.floor]}・${m.cat}`)}</details>`;
}

// ---- results (re-rendered on every poll) ----
// Everyone's stored data plus my unsubmitted draft; the draft is a preview only until "送出".
const roster = () => {
  const mine = me.nick.trim();
  const others = people.filter((p) => p.nick && p.nick !== mine);
  return mine ? [...others, { ...me, nick: mine }] : others;
};

let shareCtx = { slots: [], plans: [] };
const share = { slot: 0, plan: 0, nicks: false };
const shareModel = () => {
  const p = shareCtx.plans[share.plan], sl = shareCtx.slots[share.slot];
  if (!p || !sl) return null;
  const st = STATUS[p.status] || STATUS.none;
  return cardModel(sl, p, { showNicks: share.nicks, floorName: FLOOR_NAME[p.floor], earlyLabel: EARLY_LABEL, statusText: st[1] + (p.over && p.status !== "ok" ? ` +$${p.over}` : "") });
};
function paintSharePreview() {
  const cv = document.getElementById("scPreview"), m = shareModel();
  if (cv && m) drawCard(cv, m);
}
async function shareAction(act) {
  const msg = document.getElementById("scMsg"), m = shareModel();
  if (!m) return;
  const say = (t) => msg && (msg.textContent = t);
  try {
    const blob = await renderBlob(m), name = fileName(m);
    if (act === "copy") { await copyImage(blob); say("已複製圖片，可直接貼上。"); }
    else if (act === "share") { if (canShareFile(blob, name)) await shareFile(blob, name); else { download(blob, name); say("此裝置不支援直接分享，已改為下載。"); } }
    else { download(blob, name); say("已下載圖片。"); }
  } catch (e) { if (e?.name !== "AbortError") say("無法完成，請改用「下載圖片」。"); }
}

function renderResults() {
  const named = roster();
  const rows = availability(named, dates);
  const days = commonDays(rows);
  const budgets = named.map((p) => p.budget).filter((b) => b > 0);
  const med = median(budgets);
  const votes = { 1: 0, 2: 0, any: 0 };
  named.forEach((p) => p.floor && (votes[p.floor] += heads(p)));
  const total = headCount(named);
  const askN = named.reduce((t, p) => t + (p.askCosplay ? heads(p) : 0), 0);
  const lead = votes[1] === votes[2] ? "平手" : votes[1] > votes[2] ? "1F 舞廳" : "2F KTV";

  $("summary").textContent = named.length
    ? `${total} 人填寫・共同可行 ${days.length} 天・人均中位數 ${med ?? "—"}・樓層領先：${named.some((p) => p.floor) ? lead : "—"}`
    : "尚無人填寫，你是第一位！";

  const stay = stayHours(named);
  const when = (x) => {
    const w = slotWindow(x.slot, stay, rows.find((r) => r.date === x.date), viewEarly ? FINISH_BY : Infinity);
    return `${+x.date.slice(5, 7)}/${+x.date.slice(8)}（週${WEEKDAYS[new Date(x.date + "T00:00:00").getDay()]}）${clock(w.start)}–${clock(w.end)}`;
  };
  const slots5 = named.length ? topSlots(rows, named, 5, viewEarly ? FINISH_BY : Infinity) : [];
  const who = (nick) => esc(nick) + (heads(named.find((p) => p.nick === nick) || {}) > 1 ? `＋${heads(named.find((p) => p.nick === nick)) - 1}` : "");
  const lateNote = (x) => (x.notEarly.length ? `・<span class="tag">無法在 20:00 前完食 ${x.notEarly.reduce((t, n) => t + heads(named.find((p) => p.nick === n)), 0)} 人</span>：${x.notEarly.filter(validNick).map(who).join("、")}` : "");
  const recommend = slots5.length ? `<p class="recommend">推薦：<b>${when(slots5[0])}</b>（可待時長中位數 ${stay} 小時）；${slots5[0].blocked.length ? `${slots5[0].lostHeads} 人不行：${slots5[0].blocked.filter(validNick).map(who).join("、")}` : "全員可"}${lateNote(slots5[0])}</p>` : "";
  // Two-line slot card: date + status pill, then the "who can't" / "not there by 20:00" notes.
  const top5 = named.length
    ? slots5.map((x, i) => {
      const subs = [];
      if (x.blocked.length) subs.push(`不行：${x.blocked.filter(validNick).map(who).join("、")}`);
      if (x.notEarly.length) subs.push(`20:00 前未到：${x.notEarly.filter(validNick).map(who).join("、")}`);
      const pill = x.blocked.length ? `<span class="st st-miss">${x.lostHeads} 人不行</span>` : '<span class="st st-all">全員可</span>';
      return `<li class="slot"><div class="slot-main"><span>${i + 1}. ${when(x)}${x.hearts ? `・♡ ${x.hearts}` : ""}</span>${pill}</div>${subs.length ? `<div class="slot-sub">${subs.join("　")}</div>` : ""}</li>`;
    }).join("")
    : "";
  const floorCards = ["2", "1"]
    .map((f) => ({ r: plan(f, named, MENU, { ...cfg, early: viewEarly }), l: plan(f, named, MENU, { ...cfg, early: false }) }))
    .filter((x) => x.r)
    .sort((a, b) => a.r.perPerson - b.r.perPerson);
  const earlyN = named.reduce((s, p) => s + (p.early ? heads(p) : 0), 0);
  const dishVotes = {};
  named.forEach((p) => (p.dishes || []).forEach((id) => (dishVotes[id] = (dishVotes[id] || 0) + heads(p))));
  const topDishes = MENU.filter((m) => dishVotes[m.id]).sort((a, b) => dishVotes[b.id] - dishVotes[a.id] || a.id.localeCompare(b.id)).slice(0, 3);
  // No voters -> show a labelled example so the Top 5 area is never blank.
  const example = !named.length;
  const planPeople = example ? [{ nick: "範例", budget: 1500, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 3).map((m) => m.id) }] : named;
  const plans5 = topPlans(planPeople, MENU, { ...cfg, hostess: top5Cfg.hostess }, 99).filter((p) => p.early === top5Cfg.early).slice(0, 5);

  const tally = {};
  named.forEach((p) => new Set(p.prefDates || []).forEach((d) => (tally[d] = (tally[d] || 0) + heads(p))));
  const prefList = Object.entries(tally).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  const pref = prefList.length
    ? `<h3>最期望的日期</h3><p>${prefList.map(([d, c]) => `${+d.slice(5, 7)}/${+d.slice(8)}（週${WEEKDAYS[new Date(d + "T00:00:00").getDay()]}）♡ ${c}`).map(esc).join("・")}</p>`
    : "";

  // Share card: the picks live in module state so the 3-second re-render keeps them.
  const rawWho = (nick) => nick + (heads(named.find((p) => p.nick === nick) || {}) > 1 ? `＋${heads(named.find((p) => p.nick === nick)) - 1}` : "");
  shareCtx = {
    slots: slots5.map((x) => ({ text: when(x), lostHeads: x.lostHeads, total, nicks: x.blocked.filter(validNick).map(rawWho), notEarly: x.notEarly.filter(validNick).map(rawWho) })),
    plans: example ? [] : plans5,
  };
  share.slot = Math.min(share.slot, Math.max(0, shareCtx.slots.length - 1));
  share.plan = Math.min(share.plan, Math.max(0, shareCtx.plans.length - 1));
  const opt = (list, cur, label) => list.map((x, i) => `<option value="${i}"${i === cur ? " selected" : ""}>${esc(label(x, i))}</option>`).join("");
  const shareBox = shareCtx.slots.length && shareCtx.plans.length
    ? `<h3>分享圖卡</h3>
    <div class="sc-box">
      <label>日期時段 <select data-sc="slot">${opt(shareCtx.slots, share.slot, (x, i) => `${i + 1}. ${x.text}`)}</select></label>
      <label>方案 <select data-sc="plan">${opt(shareCtx.plans, share.plan, (p, i) => `${i + 1}. ${FLOOR_NAME[p.floor]}・合計 ${p.total}`)}</select></label>
      <label class="sc-check"><input type="checkbox" data-sc="nicks"${share.nicks ? " checked" : ""}> 圖卡顯示暱稱（預設不顯示）</label>
      <div class="chips"><button type="button" class="chip" data-sc-act="copy"${canCopy() ? "" : " disabled"}>複製圖片</button><button type="button" class="chip" data-sc-act="download">下載圖片</button>${navigator.share ? '<button type="button" class="chip" data-sc-act="share">分享</button>' : ""}</div>
      <p class="note-grey" id="scMsg"></p>
      <canvas id="scPreview" class="sc-preview" aria-label="分享圖卡預覽"></canvas>
    </div>`
    : "";
  setHtmlKeepOpen($("results"), `
    <h3>參與者（${total}）</h3>
    <div class="chips">${named.length ? named.filter((p) => validNick(p.nick)).map((p) => `<span class="tag who">${esc(p.nick)}${heads(p) > 1 ? ` ＋${heads(p) - 1}` : ""}</span>`).join("") : '<span class="empty">尚無資料</span>'}</div>
    <h3>樓層票數</h3>
    <div class="chips"><span class="tag">1F 舞廳 <b>${votes[1]}</b></span><span class="tag">2F KTV <b>${votes[2]}</b></span><span class="tag">都可以 <b>${votes.any}</b></span><span class="tag">接受${EARLY_LABEL} <b>${earlyN}／${total}</b></span><span class="tag">請代問角色扮演 <b>${askN}</b></span></div>
    <h3>前五組日期與時段</h3>
    ${top5 ? `<ul class="slots">${top5}</ul>` : '<p class="empty">尚無資料</p>'}
    ${pref}
    <h3>最多人選的餐點／酒水</h3>
    <div class="chips">${topDishes.length ? topDishes.map((m) => `<span class="tag heat${dishVotes[m.id] / dishVotes[topDishes[0].id] > 0.75 ? " hot" : ""}" style="--v:${dishVotes[m.id] / dishVotes[topDishes[0].id]}">${esc(m.name)} ♡ <b>${dishVotes[m.id]}</b></span>`).join("") : '<span class="empty">尚無資料</span>'}</div>
    <h3>方案（1F、2F 全列，依全體 ${total} 人計算）</h3>
    ${recommend}
    <div class="chips">
      ${chip("公關 +1（2F 一鐘／1F 10 分鐘）", cfg.hostess > 0).replace("<button", '<button data-cfg="hostess"')}
      <span class="seg">${chip("原價（不限時間）", !viewEarly).replace("<button", '<button data-view="late"')}${chip(`${EARLY_LABEL}（餐點半價）`, viewEarly).replace("<button", '<button data-view="early"')}</span>
    </div>
    <p class="note-grey">半價只限餐點、須在 20:00 前吃完；2F 包廂只算 1 小時；${viewEarly ? "上方推薦與前五組只列 20:00 前開始的時段，時間窗截在 20:00。" : "目前檢視不限時間。"}</p>
    ${floorCards.length ? floorCards.map((x) => planCardOf(x, viewEarly)).join("") : '<p class="empty">尚無人填寫</p>'}
    <h3>符合預算中位數區間 Top 5${example ? "（範例試算：1 人・預算 1500）" : ""}</h3>
    <div class="chips">
      ${chip("公關 +1（2F 一鐘／1F 10 分鐘）", top5Cfg.hostess > 0).replace("<button", '<button data-top="hostess"')}
      <span class="seg">${chip("原價（不限時間）", !top5Cfg.early).replace("<button", '<button data-top="late"')}${chip(`${EARLY_LABEL}（餐點半價）`, top5Cfg.early).replace("<button", '<button data-top="early"')}</span>
    </div>
    <p class="note-grey">這組設定只影響本區 Top 5，與上方方案各自計算；每組右上角標示是否落在預算中位數區間。</p>
    ${!plans5.length ? '<p class="note-grey">此設定下沒有可列的組合（例如沒有人接受 20:00 前完食）。</p>' : ""}
    ${!example && !plans5.some((p) => p.hits) ? '<p class="note-grey">還沒有人選餐點，以下為固定費用試算。</p>' : ""}
    <div class="top5">${plans5.map(top5Card).join("")}</div>
    ${shareBox}
    <p class="note">價格以現場為準。</p>`);

  paintSharePreview();

  const count = (id) => named.reduce((s, p) => s + (p.dishes?.includes(id) ? heads(p) : 0), 0);
  const top = Math.max(1, ...MENU.map((m) => count(m.id)));
  for (const m of MENU) {
    const v = count(m.id);
    const row = document.querySelector(`[data-row="${m.id}"]`);
    if (!row) continue;
    row.style.setProperty("--v", v / top);
    row.classList.toggle("hot", v / top > 0.75);
    row.querySelector(".votes").textContent = v ? `♡ ${v}` : "";
  }
}

// ---- sync ----
async function poll() {
  try {
    const rows = await store.list();
    const c = rows.find((r) => r.nick === CONFIG_NICK);
    if (c) cfg = { ...cfg, ...c };
    people = rows.filter((r) => r.nick !== CONFIG_NICK).map(normalizePerson);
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
document.addEventListener("change", (e) => {
  const k = e.target.dataset?.sc;
  if (!k) return;
  if (k === "nicks") share.nicks = e.target.checked;
  else share[k] = +e.target.value;
  paintSharePreview();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.id === "submit") return;
  if (b.dataset.scAct) return shareAction(b.dataset.scAct);
  if (b.dataset.top) {
    if (b.dataset.top === "hostess") top5Cfg.hostess = top5Cfg.hostess > 0 ? 0 : 1;
    else top5Cfg.early = b.dataset.top === "early";
    return renderResults();
  }
  if (b.dataset.view) {
    viewEarly = b.dataset.view === "early";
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
