import { MENU } from "./menu-data.js";
import { FINISH_BY, EARLY_LABEL, NOON_LABEL, FOOD_FROM, stayHours, slotWindow, clock, heads, headCount, MAX_EXTRA, SLOTS, WEEKDAYS, FLOOR_NAME, CAP_HOURS, withFee, budgetLow, median, dateRange, availability, attendeesOn, dayOffGroups, offSummary, commonDays, splitTwoGroups, normalizePerson, plan, openDates, topSlots, topPlans, pickTop, upcoming, ymd } from "./core.js";
import { calendarHtml, calendarDetail, esc, planName, STATUS, top5Card, planCard as planCardOf, setHtmlKeepOpen, validNick } from "./view.js";
import { createShare } from "./share-card.js";
import { mountScrollFab } from "./scroll-fab.js";
import { createStore, CONFIG_NICK } from "./store.js";

mountScrollFab();
const $ = (id) => document.getElementById(id);
const FLOORS = [["1", "1F 舞廳"], ["2", "2F KTV"], ["any", "都可以"]];

// No hash = the shared default room, so reopening the bare URL shows everyone's results; a hash opens a separate room.
const room = location.hash.slice(1) || "group-dinner";
const store = createStore(room);

const me = { nick: "", extra: 0, askCosplay: false, floor: null, budget: null, early: false, hours: CAP_HOURS, dishes: [], offDates: {}, offWeek: {}, prefDates: [] };
let cfg = { early: false, hostess: null }; // hostess: null = floor default (2F adds 1 鐘), 0 = off
let people = [];
let savedNick = localStorage.getItem(`gd:me:${room}`) || "";
// Set only after the final submit succeeded; this nick can no longer be edited from this browser.
// The old site has a fixed host: Fina must attend both split groups.
const organizerNick = () => "Fina";
const organizerFixed = () => true;
// Extra people (besides the host) who attend BOTH groups; only days they are free count. Remembered per room.
let extraNicks = (() => { try { return JSON.parse(localStorage.getItem(`gd:orgx:${room}`) || "[]").filter((x) => typeof x === "string"); } catch { return []; } })();
let finalNick = localStorage.getItem(`gd:final:${room}`) || "";
let top5Scope = "all"; // Top 5 audience when the people are split: "all" | "A" | "B"
let ktv1 = false; // UI-only (not saved: the server only stores hours/early/hostess): add the 1F KTV room fee
let top5Cfg = { hostess: null, ktv: false, mode: "late", heads: 0, dishes: 0 }; // UI-only: Top 5 has its own copy of the toggles, computed apart from the plan cards
let slotsView = "list"; // UI-only: "list" (top 5) | "cal" (whole-period calendar)
let calPick = ""; // UI-only: date picked in the calendar
let viewMode = "late"; // UI-only (never saved): "late" | "early" | "noon" — which entry the floor cards show
const modeOf = (p) => (p.early ? "early" : p.noon ? "noon" : "late");
let timer = null;
const POLL_MS = 10000; // the survey is slow-moving; 3 s was needless traffic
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
const dishRow = (m) => `<div class="dish${me.dishes.includes(m.id) ? " picked" : ""}" data-row="${m.id}"><label><input type="checkbox" data-dish="${m.id}" ${me.dishes.includes(m.id) ? "checked" : ""}> ${esc(m.name)}</label><span class="votes" data-votes="${m.id}"></span><span class="price">${shownPrice(m)}</span></div>`;
function group(items, head) {
  // One folded section per category; the first two start open so a long menu stays scannable.
  let cat = "", html = "", n = 0;
  for (const m of items) {
    const c = head ? head(m) : m.cat;
    if (c !== cat) {
      if (n) html += "</details>";
      html += `<details class="cat-fold"${n++ < 2 ? " open" : ""}><summary class="cat">${esc((cat = c))}</summary>`;
    }
    html += dishRow(m);
  }
  return n ? html + "</details>" : html;
}
// "展開全部" opens every category; "只看已選" hides unpicked rows (CSS) and opens the rest so picks are visible.
function menuAct(b) {
  const menu = $("menu");
  if (b.dataset.menuAct === "picked") {
    const on = menu.classList.toggle("only-picked");
    b.setAttribute("aria-pressed", on);
    if (on) menu.querySelectorAll("details").forEach((d) => (d.open = true));
  } else menu.querySelectorAll("details").forEach((d) => (d.open = true));
}
let dishRows = null; // id -> [row, votes label]; rebuilt after the menu markup is replaced
// Early-bird only changes food prices: patch the price text instead of rebuilding every row.
function refreshPrices() {
  for (const m of MENU) {
    const el = document.querySelector(`[data-row="${m.id}"] .price`);
    if (el) el.textContent = shownPrice(m);
  }
}
function renderMenu() {
  dishRows = null;
  const food = MENU.filter((x) => x.floor === "all");
  // One drinks block for both floors: shared items first, then each floor's own (tagged by floor).
  const drinks = ["all", "2", "1"].flatMap((f) => MENU.filter((x) => x.kind !== "food" && x.floor === f));
  setHtmlKeepOpen($("menu"),
    `<details open><summary><b>餐點（1F、2F 共用）</b></summary>${group(food)}</details>` +
    `<details><summary><b>酒水（1F、2F）</b></summary>${group(drinks, (m) => `${m.floor === "all" ? "共通" : FLOOR_NAME[m.floor]}・${m.cat}`)}</details>`);
}

// ---- results (re-rendered on every poll) ----
// Everyone's stored data plus my unsubmitted draft; the draft is a preview only until "送出".
const roster = () => {
  const mine = me.nick.trim();
  const others = people.filter((p) => p.nick && p.nick !== mine);
  return mine ? [...others, { ...me, nick: mine }] : others;
};

const sc = createShare({ STATUS, FLOOR_NAME, EARLY_LABEL, NOON_LABEL });
const share = sc.share;

// Pre-submit reminder: unmarked days count as available, which people often read the other way round.
function renderOffHint() {
  const { marked, free } = offSummary(me, dates);
  const warn = marked > 0 && free > marked ? "若你其實只有少數日子能來，請把其他日子也標成「不行」。" : "";
  $("offSummary").textContent = dates.length ? `你目前有 ${marked} 天標了不行，其餘 ${free} 天都算可以。${warn}` : "";
}

// Every redraw request goes through scheduleRender(): requests in the same tick (or a typing burst)
// collapse into one render, the earliest requested time wins, so typing is throttled, never starved.
// Do not call renderNow() from anywhere else (tests/render-entry.test.mjs enforces this).
let renderTimer = 0, renderDue = Infinity, lastResultsHtml = "";
function scheduleRender(wait = 0) {
  const due = Date.now() + wait;
  if (renderTimer && renderDue <= due) return;
  clearTimeout(renderTimer);
  renderDue = due;
  renderTimer = setTimeout(() => { renderTimer = 0; renderDue = Infinity; renderNow(); }, wait);
}
function renderNow() {
  renderOffHint();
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
    const w = slotWindow(x.slot, stay, rows.find((r) => r.date === x.date), viewMode === "early" ? FINISH_BY : Infinity);
    return `${+x.date.slice(5, 7)}/${+x.date.slice(8)}（週${WEEKDAYS[new Date(x.date + "T00:00:00").getDay()]}）${clock(w.start)}–${clock(w.end)}`;
  };
  const slots5 = named.length ? topSlots(rows, named, 5, viewMode === "early" ? FINISH_BY : Infinity) : [];
  const who = (nick) => esc(nick) + (heads(named.find((p) => p.nick === nick) || {}) > 1 ? `＋${heads(named.find((p) => p.nick === nick)) - 1}` : "");
  const lateNote = (x) => (x.notEarly.length ? `・<span class="tag">無法在 20:00 前完食 ${x.notEarly.reduce((t, n) => t + heads(named.find((p) => p.nick === n)), 0)} 人</span>：${x.notEarly.filter(validNick).map(who).join("、")}` : "");
  const recommend = slots5.length ? `<p class="recommend">推薦：<b>${when(slots5[0])}</b>（可待時長中位數 ${stay} 小時）；${slots5[0].blocked.length ? `<span class="st st-miss">${slots5[0].lostHeads} 人不行</span> ${slots5[0].blocked.filter(validNick).map(who).join("、")}` : "全員可"}${lateNote(slots5[0])}</p>` : "";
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
    .map((f) => ({ r: plan(f, named, MENU, { ...cfg, ktv: ktv1, early: viewMode === "early", noon: viewMode === "noon" }), l: plan(f, named, MENU, { ...cfg, ktv: ktv1, early: false }) }))
    .filter((x) => x.r)
    .sort((a, b) => a.r.perPerson - b.r.perPerson);
  const earlyN = named.reduce((s, p) => s + (p.early ? heads(p) : 0), 0);
  const dishVotes = {};
  named.forEach((p) => (p.dishes || []).forEach((id) => (dishVotes[id] = (dishVotes[id] || 0) + heads(p))));
  const topDishes = MENU.filter((m) => dishVotes[m.id]).sort((a, b) => dishVotes[b.id] - dishVotes[a.id] || a.id.localeCompare(b.id)).slice(0, 3);
  // No voters -> show a labelled example so the Top 5 area is never blank.
  const example = !named.length;
  const planPeople = example ? [{ nick: "範例", budget: 1500, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 3).map((m) => m.id) }] : named;
  // Optional day: price the plans for the people who can actually come that day (UI-only, "" = everyone).
  const prefDays = [...new Set(named.flatMap((p) => p.prefDates || []))].filter((d) => dates.includes(d)).sort();
  const validNamed = named.filter((p) => validNick(p.nick));
  const split = named.length && !days.length ? splitTwoGroups(validNamed, dates, { organizer: organizerNick(), extras: extraNicks, menu: MENU, cfg: { ...cfg } }) : null;
  // Top 5 audience: everyone, or one split group (its members only; the group's shared slots limit the time modes).
  const scopeIdx = top5Scope === "A" ? 0 : top5Scope === "B" ? 1 : -1;
  const scopeGroup = split && split.groups.length && scopeIdx >= 0 ? split.groups[scopeIdx] : null;
  const dayPeople = scopeGroup ? planPeople.filter((p) => scopeGroup.nicks.includes(p.nick)) : planPeople;
  const modeFits = (m) => !scopeGroup || m === "late" || scopeGroup.slots.includes("noon") || (m === "early" && scopeGroup.slots.includes("early"));
  const typedN = !example && top5Cfg.heads > 0 ? top5Cfg.heads : 0;
  const plans5 = !dayPeople.length || !modeFits(top5Cfg.mode) ? [] : pickTop(topPlans(dayPeople, MENU, { ...cfg, hostess: top5Cfg.hostess, ktv: top5Cfg.ktv, heads: typedN, dishes: top5Cfg.dishes }, 99).filter((p) => modeOf(p) === top5Cfg.mode), 5);
  const scopeName = scopeGroup ? ` · ${["第一組", "第二組"][scopeIdx]}（${scopeGroup.heads} 人）` : "";

  const dayLabel = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}（週${WEEKDAYS[new Date(d + "T00:00:00").getDay()]}）`;
  // One headcount basis for every "N 人不行" in this block: the same valid-nick list, anyone blocked in any slot that day.
  const tally = {};
  named.forEach((p) => new Set(p.prefDates || []).forEach((d) => (tally[d] = (tally[d] || 0) + heads(p))));

  // No slot works for everyone -> propose at most two groups that each share dates and hours (core.splitTwoGroups).
  const range = (r) => `${clock(r[0])}–${clock(r[1])}`;
  const hoursOf = (day) => day.ranges.reduce((s, r) => s + r[1] - r[0], 0);
  const MODE_NAME = { noon: "13–18 進場", early: "20:00 前結束", late: "一般時段" };
  const groupCard = (g, i) => {
    const days = [...g.days].sort((x, y) => y.hearts - x.hearts || hoursOf(y) - hoursOf(x) || x.date.localeCompare(y.date)).slice(0, 5);
    const pl = g.plan ? `<p class="note-grey">建議 ${MODE_NAME[g.plan.mode]}・${esc(g.plan.label || "")}・約每人 $${Math.round(g.plan.perPerson)}</p>` : "";
    return `<div class="split-group"><p><b>${["第一組","第二組"][i]}・${g.heads} 人</b>：${g.nicks.map(who).join("、")}</p>${pl}<p class="note-grey">共同可行 ${g.days.length} 天${g.hearts ? `，${g.hearts} 人的愛心日期落在其中` : ""}${g.days.length > days.length ? `，列出前 ${days.length} 天（愛心優先、再比時段長短）` : ""}</p><ul class="split-days">${days.map((d) => `<li>${dayLabel(d.date)} ${d.ranges.map(range).join("、")}${d.hearts ? " ♥" : ""}</li>`).join("")}</ul></div>`;
  };
  const orgPick = `<label class="note-grey">主揪（兩組都到場）：<select id="orgPick"><option value="">不指定</option>${validNamed.map((p) => `<option value="${esc(p.nick)}"${split && split.organizer === p.nick ? " selected" : ""}>${esc(p.nick)}</option>`).join("")}</select></label>`;
  const splitNotes = !split ? "" : [
    split.organizerBlocked ? "主揪在所有日期的所有時段都標了不行，無法讓主揪同時出席兩組。" : "",
    split.organizerMissing ? "找不到主揪的填寫紀錄，已暫時不指定主揪。" : "",
    split.extrasDropped.length ? `${split.extrasDropped.map(who).join("、")} 與主揪（及其他追加者）沒有共同時段，無法兩組都到，已略過。` : "",
  ].filter(Boolean).map((t) => `<p class="note-grey">${t}</p>`).join("");
  const sharedOthers = !split ? [] : split.shared.filter((n) => n !== split.organizer);
  const extrasPick = !split || !split.candidates.length ? "" : `<p class="note-grey">另外要兩組都到場的人（預設只有主揪；只算他有空的日期，點選可追加或取消）：</p><div class="chips">${split.candidates.map((n) => chip(n, sharedOthers.includes(n)).replace("<button", `<button data-xtra="${esc(n)}"`)).join("")}</div>`;
  const splitBox = !split ? ""
    : `<section class="split-box"><h3>沒有全員都可以的日期，建議分兩組</h3>${organizerFixed() ? "" : orgPick}${extrasPick}${splitNotes}${split.groups.length
      ? `<p class="note-grey">已自動分成兩組${split.organizer ? "，主揪兩組都在" : ""}；排序依序為：兩組人數接近、愛心日期涵蓋多、每人均攤較低、想吃的菜色合意度高、共同時段多、日期早。</p>${split.groups.map(groupCard).join("")}`
      : '<p class="note-grey">就算分成兩組，也找不到各自共同可行的時段，請再放寬「不行」的標記。</p>'}${split.leftOut.length ? `<p class="note-grey">${split.organizer ? "與主揪沒有任何共同時段、" : "所有時段都標了不行、"}無法排進任何一組：${split.leftOut.map(who).join("、")}</p>` : ""}</section>`;
  const shareBox = sc.box({ slots5, plans5, example, when, heads, named, validNick, total });
  const html = `
    ${splitBox}
    <h3>參與者（${total}）</h3>
    <div class="chips">${named.length ? named.filter((p) => validNick(p.nick)).map((p) => `<span class="tag who">${esc(p.nick)}${heads(p) > 1 ? ` ＋${heads(p) - 1}` : ""}</span>`).join("") : '<span class="empty">尚無資料</span>'}</div>
    <h3>樓層票數</h3>
    <div class="chips"><span class="tag">1F 舞廳 <b>${votes[1]}</b></span><span class="tag">2F KTV <b>${votes[2]}</b></span><span class="tag">都可以 <b>${votes.any}</b></span><span class="tag">接受${EARLY_LABEL} <b>${earlyN}／${total}</b></span><span class="tag">請代問角色扮演 <b>${askN}</b></span></div>
    <h3>前五組日期與時段</h3>
    <span class="seg cap" role="group" aria-label="顯示方式">${chip("前五組", slotsView === "list").replace("<button", '<button data-slots-view="list"')}${chip("日曆（全期間）", slotsView === "cal").replace("<button", '<button data-slots-view="cal"')}</span>
    ${slotsView === "cal"
    ? (named.length ? calendarHtml(dates, (d) => dayOffGroups(validNamed, d), calPick, undefined, { total, hearts: tally }) + calendarDetail(calPick, dayOffGroups(validNamed, calPick), who, undefined, total) : '<p class="empty">尚無資料</p>')
    : top5 ? `<ul class="slots">${top5}</ul>` : '<p class="empty">尚無資料</p>'}
    <details class="fold"><summary>最多人選的餐點／酒水</summary>
    <div class="chips">${topDishes.length ? topDishes.map((m) => `<span class="tag heat${dishVotes[m.id] / dishVotes[topDishes[0].id] > 0.75 ? " hot" : ""}" style="--v:${dishVotes[m.id] / dishVotes[topDishes[0].id]}">${esc(m.name)} ♡ <b>${dishVotes[m.id]}</b></span>`).join("") : '<span class="empty">尚無資料</span>'}</div></details>
    <h3>方案（1F、2F 全列，依全體 ${total} 人計算）</h3>
    ${recommend}
    <div class="chips plan-filter">
      ${chip("2F 預設含公關 1 鐘", cfg.hostess !== 0).replace("<button", '<button data-cfg="hostess"')}
      ${chip("1F 加 KTV 包廂", ktv1).replace("<button", '<button data-view-ktv="1"')}
      <span class="seg">${chip("原價（不限時間）", viewMode === "late").replace("<button", '<button data-view="late"')}${chip(`${EARLY_LABEL}（餐點半價）`, viewMode === "early").replace("<button", '<button data-view="early"')}${chip(NOON_LABEL, viewMode === "noon").replace("<button", '<button data-view="noon"')}</span>
    </div>
    ${viewMode === "late" ? "" : `<p class="note-grey">${viewMode === "early" ? "只列 20:00 前開始的時段，半價限餐點、須 20:00 前吃完。" : `餐點不半價（官方未說明），${FOOD_FROM}:00 後才供餐。`}</p>`}
    ${floorCards.length ? floorCards.map((x) => planCardOf(x)).join("") : '<p class="empty">尚無人填寫</p>'}
        <h3>符合預算中位數區間 Top 5${example ? "（範例試算：1 人・預算 1500）" : ""}${scopeName}</h3>
    ${split && split.groups.length ? `<span class="seg cap" role="group" aria-label="Top 5 對象">${chip(`全員（${total} 人）`, !scopeGroup).replace("<button", '<button data-scope="all"')}${chip(`第一組（${split.groups[0].heads} 人）`, scopeIdx === 0).replace("<button", '<button data-scope="A"')}${chip(`第二組（${split.groups[1].heads} 人）`, scopeIdx === 1).replace("<button", '<button data-scope="B"')}</span>` : ""}
    <div class="chips plan-filter">
      ${chip("2F 預設含公關 1 鐘", top5Cfg.hostess !== 0).replace("<button", '<button data-top="hostess"')}
      ${chip("1F 加 KTV 包廂", top5Cfg.ktv).replace("<button", '<button data-top="ktv"')}
      <span class="seg">${chip("原價（不限時間）", top5Cfg.mode === "late").replace("<button", '<button data-top="late"')}${chip(`${EARLY_LABEL}（餐點半價）`, top5Cfg.mode === "early").replace("<button", '<button data-top="early"')}${chip(NOON_LABEL, top5Cfg.mode === "noon").replace("<button", '<button data-top="noon"')}</span>
    </div>
    ${example ? "" : `<p class="note-grey"><label>試算人數 <input type="number" id="top5Heads" min="1" max="99" inputmode="numeric" placeholder="${scopeGroup ? scopeGroup.heads : total}" value="${typedN || ""}" style="width:4.5em"> 人</label>（留空＝${scopeGroup ? `這一組 ${scopeGroup.heads}` : `全員 ${total}`} 人）　<label>目標餐點數 <input type="number" id="top5Dishes" min="1" max="99" inputmode="numeric" placeholder="不限" value="${top5Cfg.dishes || ""}" style="width:4.5em"> 道</label>（留空＝不限；票數不足時依同一套加權補菜）${prefDays.length && !scopeGroup ? ` 各日期可成行：${prefDays.map((d) => `${+d.slice(5, 7)}/${+d.slice(8)} ${headCount(attendeesOn(named, d))} 人`).join("、")}` : ""}</p>`}
    <p class="note-grey">這組設定只影響本區 Top 5，與上方方案各自計算；每組右上角標示是否落在預算中位數區間。</p>
    ${!modeFits(top5Cfg.mode) ? '<p class="note-grey">這一組的共同時段進不了這個時間模式，請改選「原價」或別的模式。</p>' : !plans5.length ? '<p class="note-grey">此設定下沒有可列的組合（例如沒有人接受 20:00 前完食）。</p>' : ""}
    ${!example && !plans5.some((p) => p.hits) ? '<p class="note-grey">還沒有人選餐點，以下為固定費用試算。</p>' : ""}
    <div class="top5">${plans5.map(top5Card).join("")}</div>
    ${shareBox}
    <p class="note">價格以現場為準。</p>`;
  // Identical markup (e.g. a poll that changed nothing visible) skips DOM replace and canvas repaint.
  if (html !== lastResultsHtml) {
    lastResultsHtml = html;
    setHtmlKeepOpen($("results"), html);
    sc.paint();
  }

  const top = Math.max(1, ...Object.values(dishVotes));
  if (!dishRows) dishRows = new Map([...document.querySelectorAll("[data-row]")].map((r) => [r.dataset.row, [r, r.querySelector(".votes")]]));
  for (const [id, [row, label]] of dishRows) {
    const v = dishVotes[id] || 0;
    row.style.setProperty("--v", v / top);
    row.classList.toggle("voted", v > 0);
    const t = v ? `♡ ${v}` : "";
    if (label.textContent !== t) label.textContent = t;
  }
}

// ---- sync ----
let lastSig = "";
async function poll() {
  try {
    const rows = await store.list();
    // Nothing changed on the server: skip the whole redraw (it rebuilds the page and is the main cost of polling).
    const sig = JSON.stringify(rows);
    if (sig === lastSig) return;
    lastSig = sig;
    const c =rows.find((r) => r.nick === CONFIG_NICK);
    if (c) cfg = { ...cfg, ...c };
    people = rows.filter((r) => r.nick !== CONFIG_NICK).map(normalizePerson);
    renderOffDate();
    scheduleRender();
    $("mode").textContent = store.mode === "local" ? "本機測試模式：資料只存在這個瀏覽器。" : "";
  } catch {
    $("mode").textContent = "連線不穩，自動重試中。";
  }
}

// Any change only updates the local draft and the live preview; nothing reaches the database until submit().
function touch(wait = 0) {
  if (!locked()) localStorage.setItem(`gd:draft:${room}`, JSON.stringify(me));
  scheduleRender(wait);
}
const TYPING_WAIT = 250; // keystrokes in nick/budget re-render at most this often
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
  sc.paint();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.id === "submit") return;
  if (b.dataset.scAct) return sc.action(b.dataset.scAct);
  if (b.dataset.menuAct) return menuAct(b);
  if (b.dataset.scMenu) return sc.setMenu(b.dataset.scMenu);
  if (b.dataset.scope) {
    top5Scope = b.dataset.scope;
    top5Cfg.heads = 0; // a typed head count belongs to one audience; the placeholder shows the new default
    return scheduleRender();
  }
  if (b.dataset.xtra) {
    const n = b.dataset.xtra;
    extraNicks = extraNicks.includes(n) ? extraNicks.filter((x) => x !== n) : [...extraNicks, n];
    localStorage.setItem(`gd:orgx:${room}`, JSON.stringify(extraNicks));
    return scheduleRender();
  }
  if (b.dataset.top) {
    if (b.dataset.top === "hostess") top5Cfg.hostess = top5Cfg.hostess === 0 ? null : 0;
    else if (b.dataset.top === "ktv") top5Cfg.ktv = !top5Cfg.ktv;
    else top5Cfg.mode = b.dataset.top;
    return scheduleRender();
  }
  if (b.dataset.slotsView) {
    slotsView = b.dataset.slotsView;
    return scheduleRender();
  }
  if (b.dataset.cal) {
    calPick = calPick === b.dataset.cal ? "" : b.dataset.cal;
    return scheduleRender();
  }
  if (b.dataset.viewKtv) {
    ktv1 = !ktv1;
    return scheduleRender();
  }
  if (b.dataset.view) {
    viewMode = b.dataset.view;
    return scheduleRender();
  }
  if (b.dataset.cfg === "hostess") {
    cfg.hostess = cfg.hostess === 0 ? null : 0;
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
    refreshPrices();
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
  if (e.target.id === "top5Dishes") {
    const v = Math.floor(+e.target.value);
    top5Cfg.dishes = v > 0 ? Math.min(99, v) : 0;
    return scheduleRender();
  }
  if (e.target.id === "top5Heads") {
    const v = Math.floor(+e.target.value);
    top5Cfg.heads = v > 0 ? Math.min(99, v) : 0;
    return scheduleRender();
  }
  const t = e.target;
  if (t.dataset.dish) {
    if (locked()) { t.checked = me.dishes.includes(t.dataset.dish); return; }
    me.dishes = toggle(me.dishes, t.dataset.dish);
    t.closest(".dish")?.classList.toggle("picked", t.checked);
    touch();
  }
});
$("nick").addEventListener("input", (e) => { me.nick = e.target.value; say(""); touch(TYPING_WAIT); });
$("budget").addEventListener("input", (e) => {
  me.budget = +e.target.value > 0 ? +e.target.value : null;
  $("budgetWarn").hidden = !budgetLow(me.budget);
  touch(TYPING_WAIT);
});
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
  $("budgetWarn").hidden = !budgetLow(me.budget);
  applyLock();
  renderParty(); renderWeek(); renderOffDate(); renderFloor(); renderEarly(); renderStay(); renderMenu();
  await poll();
  timer = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); }); // catch up at once on return
})();
