// Shared render helpers for the plan cards (single source: the open repo; synced to the original site).
// Pure functions of their arguments: no DOM access and no module state.
import { rawLine, WEEKDAYS, md, dayLabel, FLOOR_NAME, EARLY_LABEL, NOON_LABEL, FOOD_FROM } from "./core.js";
// One wording for the three pricing modes (regular / early-bird / noon entry), used by every card.
export const modeLabel = (r) => (r.early ? EARLY_LABEL : r.noon ? NOON_LABEL : "原價");

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Only blank names are leftovers of bad rows; "0" is a legitimate nickname and must be shown and counted.
export const validNick = (n) => String(n ?? "").trim() !== "";
// Results are re-rendered on every poll; keep each <details> as the user left it.
export function setHtmlKeepOpen(el, html) {
  const was = [...el.querySelectorAll("details")].map((d) => d.open);
  el.innerHTML = html;
  el.querySelectorAll("details").forEach((d, i) => { if (was[i]) d.open = true; });
}
export const planName =(r) => `${r.floor === "1" ? "1F 舞廳" : "2F KTV"} • ${modeLabel(r)}`;
export const STATUS = { ok: ["st-ok", "符合區間"], near: ["st-near", "微超標"], over: ["st-over", "超標"], none: ["st-none", "無預算資料"] };
const TOP_SHOWN = 6;
const pill = (p) => (m) => `<span class="tag">${esc(m.name)}${p.early && m.kind === "food" ? " ½" : ""}</span>`;
// Dishes grouped under their menu category (order of first appearance), so a long list reads by section.
const byCat = (items, p) => {
  const order = [...new Set(items.map((m) => m.cat || "其他"))];
  return order.map((c) => `<div class="cat-group"><span class="cat-name">${esc(c)}</span><div class="chips">${items.filter((m) => (m.cat || "其他") === c).map(pill(p)).join("")}</div></div>`).join("");
};
// One line saying how this card differs from #1, so cards do not read as copies.
export const topDiff = (p, first) => {
  if (!first || first === p) return "";
  const had = new Set(first.items.map((m) => m.id));
  const has = new Set(p.items.map((m) => m.id));
  const gone = first.items.filter((m) => !has.has(m.id)).map((m) => m.name);
  const added = p.items.filter((m) => !had.has(m.id)).map((m) => m.name);
  const where = p.floor !== first.floor || p.early !== first.early || p.noon !== first.noon ? `場地／時段改為 ${FLOOR_NAME[p.floor]} • ${modeLabel(p)}` : "";
  const quote = (a) => `${esc(a[0])}${a.length > 1 ? ` 等 ${a.length} 道` : ""}`;
  const parts = [where, gone.length ? `少 ${quote(gone)}` : "", added.length ? `多 ${quote(added)}` : ""].filter(Boolean);
  // Short one-liner; CSS keeps it to a single line with an ellipsis, title carries the full text.
  const text = parts.length ? parts.join("；") : "餐點與設定相同";
  return `<p class="top-diff" title="${esc(text)}">與 #1：${text}</p>`;
};
export const top5Card = (p, i, all) => {
  const [cls, text] = STATUS[p.status];
  const tag = p.status === "near" || p.status === "over" ? `${text} +$${p.over}` : text;
  const sorted = [...new Set(p.items.map((m) => m.cat || "其他"))].flatMap((c) => p.items.filter((m) => (m.cat || "其他") === c));
  // Collapsed: first 6 pills, flat (no headings). Expanded: the WHOLE menu grouped once per category,
  // so a category that straddles the cut-off never gets two headings; CSS hides the flat preview when open.
  const rest = sorted.length - TOP_SHOWN;
  const preview = `<div class="chips dish-preview">${sorted.slice(0, TOP_SHOWN).map(pill(p)).join("")}</div>`;
  const full = `<details class="dish-fold"><summary><span class="when-closed">${rest > 0 ? `+${rest} 道 • ` : ""}展開完整菜單</span><span class="when-open">收合</span></summary>${byCat(sorted, p)}</details>`;
  const chips = p.items.length ? `<div class="dish-wrap">${preview}${full}</div>` : '<div class="chips"><span class="empty">只有固定費用</span></div>';
  const range = p.lo == null ? "" : `區間 ${p.lo}–${p.hi}`;
  const row = (label, n) => `<tr${n === 0 ? ' class="zero"' : ""}><td>${label}</td><td class="num">${n}</td></tr>`;
  return `<div class="top-card${i === 0 ? " first" : ""}"><div class="top-head"><span class="rank">#${i + 1}</span><span class="pill-title">${FLOOR_NAME[p.floor]} • ${modeLabel(p)}</span><span class="st ${cls}">${tag}</span></div>
    <p class="note">${esc(p.label)}${range ? `・${range}` : ""}${p.want ? `・${p.items.length} 道（目標 ${p.want}）` : ""}</p>${topDiff(p, all && all[0])}${chips}
    <table>${row(`包廂／座位（計 ${p.hours} 小時）`, p.roomRaw)}${row("人頭費（每人入場收一次）", p.headRaw)}${row(`公關（${p.hostessUnits} ${p.floor === "1" ? "× 10 分鐘" : "鐘"}）`, p.hostessRaw)}<tr class="fee-sep"><td colspan="2"></td></tr>${row("餐點", p.foodRaw)}${row("酒水", p.drinkRaw)}${row("服務費 10%", p.fee)}${p.credit ? row('<span class="credit-pill">人頭費抵餐飲</span>', `<span class="credit-pill">−${p.credit}</span>`) : ""}</table>
    <div class="total"><span>合計 <b>${p.total}</b></span><span>每人 <b>${p.perPerson}</b></span></div></div>`;
};
// Compact Top 5 list inside one split group: rank, floor/time mode, per-head share, first dishes.
export const splitTop5 = (plans) => !plans.length ? "" : `<ol class="split-top5">${plans.map((p) => {
  const [cls, text] = STATUS[p.status];
  const names = p.items.slice(0, 4).map((m) => esc(m.name)).join("、");
  const more = p.items.length > 4 ? ` 等 ${p.items.length} 道` : "";
  return `<li><b>${FLOOR_NAME[p.floor]} • ${modeLabel(p)}</b>・${esc(p.label)}・約每人 $${Math.round(p.perPerson)}<span class="st ${cls}">${text}</span><br><span class="note-grey">${names ? names + more : "只有固定費用"}</span></li>`;
}).join("")}</ol>`;
export const planCard =({ r, l }) => {
  const diff = (r.early || r.noon) && l ? l.perPerson - r.perPerson : 0;
  const saveTag = !(r.early || r.noon) ? "" : diff > 0 ? `<span class="save">省 ${diff} / 人</span>` : `<span class="note-grey">${r.noon ? "人頭費可抵餐飲，不一定更省" : "半價只限餐點"}</span>`;
  // Runner-up combos: collapsed by default; the pill row shows what differs from #1 (or the first 6 dishes).
  const topNames = new Set((r.combos[0]?.items || []).map((m) => m.name));
  const alt = r.combos.slice(1).map((c, i) => {
    const diff = c.items.filter((m) => !topNames.has(m.name));
    const pills = (diff.length ? diff : c.items).slice(0, 6);
    const label = diff.length ? "差異" : "精選前 6 道";
    return `<li class="combo"><div class="combo-head"><span class="rank">第 ${i + 2} 組</span><span class="hv"><span aria-hidden="true">♡</span>${c.votes}</span><span class="combo-sum">合計 <b>${c.total}</b>・每人 <b>${c.perPerson}</b></span></div>
      <div class="chips"><span class="note-grey">${label}</span>${pills.map((m) => `<span class="tag">${esc(m.name)}</span>`).join("")}</div>
      <details class="dish-fold"><summary><span class="when-closed">展開完整菜單（${c.items.length} 項）</span><span class="when-open">收合</span></summary><div class="chips">${c.items.map((m) => `<span class="tag">${esc(m.name)}</span>`).join("")}</div></details></li>`;
  }).join("");
  const altSum = r.combos.slice(1).map((c, i) => `第 ${i + 2} 組每人 ${c.perPerson}`).join("、");
  const alts = alt ? `<details class="combo-fold"><summary>其他高票組合（${r.combos.length - 1} 組，同樣符合預算中位數）<small>${altSum}</small></summary><ul class="combos">${alt}</ul></details>` : "";
  // Dish rows: grid (name | heart+votes | amount). First 5 stay visible, the rest fold into <details>.
  const dishRow = (m, cls = "") => `<div class="dish-row${cls}"><span class="dn">${esc(m.name)}${cls ? (r.cap == null ? "（尚無預算）" : "（超出預算）") : ""}</span><span class="hv" title="${m.votes} 票"><span aria-hidden="true">♡</span>${m.votes}</span><span class="amt">${rawLine(m, r.early)}</span></div>`;
  // Over-budget dishes stay listed with their price; the extra cost and per-person figure are shown in red.
  const allSum = r.voted.reduce((s, m) => s + m.line, 0);
  const allTotal = r.creditable
    ? r.total - Math.max(r.head, r.itemsSum) + Math.max(r.head, allSum)
    : r.total + allSum - r.itemsSum;
  const restDishes = r.picked.slice(5).map((m) => dishRow(m)).join("") + r.skipped.map((m) => dishRow(m, " over-row")).join("");
  const restCount = Math.max(0, r.picked.length - 5) + r.skipped.length;
  const dishes = `<div class="dish-list">${r.picked.slice(0, 5).map((m) => dishRow(m)).join("")}${restCount ? `<details class="dish-fold"><summary><span class="when-closed">其餘 ${restCount} 項餐點・展開全部</span><span class="when-open">收合餐點</span></summary>${restDishes}</details>` : ""}</div>`;
  const skip = r.skipped.length ? `<div class="over"><span class="over-main">全部列入：合計 <b>${allTotal}</b>・每人 <b>${Math.ceil(allTotal / r.n)}</b></span><span class="over-sub">${r.cap == null ? "還沒有人填預算，無法判斷是否超出" : `超出預算中位數 ${allTotal - r.cap * r.n}（${Math.ceil(allTotal / r.n) - r.cap} / 人）`}</span></div>` : "";
  const over = r.overBudget ? `<p class="over">固定費用（包廂、人頭、公關）已超過人均中位數，請調高預算或換樓層。</p>` : "";
  const lateOnes = r.early && r.earlyCount < r.n ? `<p class="warn">有 ${r.n - r.earlyCount} 人未勾選接受 20:00 前完食，此方案需他們在 20:00 前吃完。</p>` : "";
  const head = r.noon ? "人頭費（13:00–18:00 進場免收）" : `人頭費 200×${r.n}（官方 200，未含服務費）`;
  const credit = r.credit ? `<tr><td>人頭費抵餐飲</td><td></td><td class="num">−${r.credit}</td></tr>` : "";
  const split = r.perPerson * r.n - r.total;
  const hostNote = `<details class="fee-note"><summary>公關與人頭費說明</summary><div class="note-box">${r.floor === "1" ? "1F 必點公關，最低節數暫以 6 節（1 小時）計，另加的 +1 為額外 10 分鐘；" : r.hostessUnits ? "" : "未加；"}舞廳回覆：公關一小時 6 節 1560；人頭費 220 可抵餐。${r.floor === "2" ? "2F 預設加 1 位公關 1 鐘（舞廳已確認），可在上方關閉。" : "最低節數待確認，6 節為預設，以現場為準。"}</div></details>`;
  return `<div class="card plan-card"><div class="card-head"><b class="pill-title">${planName(r)}</b><span class="meta">${r.n} 人・預算中位數 ${r.cap ?? "—"}/人${r.noon ? "" : `・${r.earlyCount}／${r.n} 人接受${EARLY_LABEL}`}</span></div>
    <table><tr><td>${r.floor === "1" && !r.ktv ? `1F 開放桌（${r.n} 人）不收包廂費<small class="hint">要 KTV 包廂請按上方「1F 加 KTV 包廂」</small>` : `${esc(r.roomName)}（${r.n} 人）每小時 ${r.roomRate} × ${r.hours} 小時`}<small class="hint">${r.floor === "1" ? (r.ktv ? "1F KTV 包廂費最多計 3 小時；費率暫比照 1F 座位區，待確認" : "") : r.early ? "2F 20:00 前完食，包廂只計 1 小時" : "2F 包廂最多計 3 小時，此處用大家「最長可待」的中位數"}</small></td><td></td><td class="num">${r.roomRaw}</td></tr>
    <tr><td>${head}<small class="hint">入場每人收一次；${r.creditable ? "可抵餐飲，不足仍收" : "不可抵餐飲"}${r.noon ? `；${FOOD_FROM}:00 後才供餐` : ""}</small></td><td></td><td class="num">${r.headRaw}</td></tr>
    <tr><td>公關 ${r.hostessUnits} ${r.floor === "1" ? `× 10 分鐘（每 10 分鐘 ${r.noon ? 180 : 260}${r.noon ? "，13–18 進場 6 節 1080" : ""}）` : "鐘（每鐘 1800）"}${hostNote}</td><td></td><td class="num">${r.hostessRaw}</td></tr></table>
    ${dishes}
    <table><tr><td>服務費 10%<small class="hint">以上各列皆為未含服務費的原價；服務費依實際點選項目計（未列入的超預算品項不計）</small></td><td></td><td class="num">${r.fee}</td></tr>${credit}</table>
    <div class="total"><span>合計 <b>${r.total}</b></span><span>每人 <b>${r.perPerson}</b></span>${saveTag}</div>
    <p class="note">均攤：合計 ${r.total} ÷ ${r.n} 人，無條件進位${split ? `，多收 ${split} 元` : "，剛好整除"}；各列金額含服務費。</p>${over}${lateOnes}${skip}${alts}</div>`;
};

// Calendar of the whole period: one cell per date (Sunday-first rows), showing how many cannot come / cannot make it before 20:00.
// groups(date) -> dayOffGroups result; picked = selected date or "". opts: total = headcount (tints the cell by how many are out),
// hearts = {date: votes} for the small heart badge, rank = {date: 1..5} marks the Top 5 dates. Pure: returns HTML only.
export const calTier = (g, total) => {
  const out = (g.offN || 0) + (g.earlyN || 0);
  if (!out) return "t0";
  const r = total > 0 ? out / total : 1;
  return r <= 0.2 ? "t1" : r <= 0.4 ? "t2" : "t3";
};
export function calendarHtml(dates, groups, picked, label20 = "20前不便", opts = {}) {
  if (!dates.length) return "";
  const lead = new Date(`${dates[0]}T00:00:00`).getDay();
  const short = label20.replace("不便", "");
  const cells = [...Array(lead).fill('<span class="cal-pad"></span>'), ...dates.map((d) => {
    const g = groups(d);
    const nums = g.offN || g.earlyN
      ? `${g.offN ? `<span class="cal-off">不行 ${g.offN}</span>` : ""}${g.earlyN ? `<span class="cal-early">${esc(short)}<span class="cal-long">不便</span> ${g.earlyN}</span>` : ""}`
      : '<span class="cal-ok">皆可</span>';
    const rk = opts.rank?.[d] ? `<i class="cal-rank" aria-label="第 ${opts.rank[d]} 名">№${opts.rank[d]}</i>` : "";
    const h = opts.hearts?.[d] ? `<i class="cal-heart" aria-label="${opts.hearts[d]} 票">♡ ${opts.hearts[d]}</i>` : "";
    return `<button type="button" class="cal-day ${calTier(g, opts.total)}" data-cal="${d}" aria-pressed="${d === picked}"><b>${md(d)}</b>${nums}${h}${rk}</button>`;
  })];
  const head = WEEKDAYS.map((w) => `<span class="cal-wd">${w}</span>`).join("");
  const legend = '<p class="cal-legend note-grey"><span class="lg t1"></span>少 <span class="lg t2"></span>中 <span class="lg t3"></span>多人不行　<span aria-hidden="true">♡</span> 期望票數</p>';
  return `<div class="cal"><div class="cal-grid">${head}${cells.join("")}</div>${legend}</div>`;
}
// Detail for the picked date: who is out all day, who cannot make it before 20:00, who only loses the late slot,
// as name capsules, plus how many can attend every slot (total - everyone listed).
export function calendarDetail(date, g, who, label20 = "20:00 前不便", total = 0) {
  if (!date) return '<p class="note-grey">點日期看當天誰不行／不方便。</p>';
  const row = (name, list, cls) => (list.length ? `<div class="slot-sub"><b>${name}</b>：${list.map((n) => `<span class="nm ${cls}">${who(n)}</span>`).join("")}</div>` : "");
  const body = row("整天不行", g.off, "nm-off") + row(label20, g.early, "nm-early") + row("僅 20:00 後不便", g.late, "nm-late");
  const ok = total > 0 ? Math.max(0, total - (g.offN || 0) - (g.earlyN || 0) - (g.lateN || 0)) : null;
  const sum = ok == null ? "" : `<p class="cal-sum">全時段可出席 <b>${ok}</b>／${total} 人</p>`;
  return `<div class="cal-detail"><b>${dayLabel(date)}</b>${sum}${body || '<div class="slot-sub">全員可</div>'}</div>`;
}
