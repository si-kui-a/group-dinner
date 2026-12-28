// Pure logic (no DOM, no network) so it can be unit-tested with node.
export const FEE = 1.1; // 10% service fee applies to every line
export const CAP_HOURS = 3; // room fee is charged for at most 3 hours
// Fillable window: 1/2 to 1/22 (2027), latest time 23:00.
export const FIRST_DATE = "2027-01-02";
export const LAST_DATE = "2027-01-22";
export const SLOTS = [
  { id: "noon", label: "13–18", start: 13, end: 18 },
  { id: "early", label: "18–20", start: 18, end: 20 },
  { id: "eve", label: "20–23", start: 20, end: 23 },
];
// Early-bird half price (food only) applies when the whole meal is FINISHED by this hour (not merely entered before it).
export const FINISH_BY = 20;
export const EARLY_LABEL = `${FINISH_BY}:00 前完食`; // single wording used by every screen
export const FOOD_FROM = 15; // official: food is served from 15:00, so a 13:00 entry cannot order food before then
export const NOON_LABEL = `13–18 進場（免人頭費・${FOOD_FROM}:00 後供餐）`; // official: no head fee when entering 13:00-18:00; food stays full price
export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
export const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const dayLabel = (d) => `${md(d)}（週${WEEKDAYS[new Date(`${d}T00:00:00`).getDay()]}）`;
export const FLOOR_NAME = { 1: "1F 舞廳", 2: "2F KTV" };

// Rounded per line so the lines on screen always add up to the total.
export const withFee = (n) => Math.round(n * FEE);

export function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  // Even count: round down so the budget is never overstated.
  return s.length % 2 ? s[m] : Math.floor((s[m - 1] + s[m]) / 2);
}

export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const weekdayOf = (date) => new Date(`${date}T00:00:00`).getDay();

export function dateRange(start, days) {
  return Array.from({ length: days }, (_, i) =>
    ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)),
  );
}

// All dates from startStr to endStr inclusive ("YYYY-MM-DD"). Bad or reversed input gives [].
// Capped at 60 days, the same limit schema.sql enforces on a room.
export function roomDates(startStr, endStr) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(startStr) || !re.test(endStr)) return [];
  const s = new Date(`${startStr}T00:00:00`), e = new Date(`${endStr}T00:00:00`);
  const days = Math.round((e - s) / 864e5) + 1;
  return days >= 1 && days <= 60 ? dateRange(s, days) : [];
}

// A person may bring companions (p.extra). Companions share that person's slots, budget, floor,
// early-bird answer and menu, so everything is counted by heads = 1 + extra (base is always 1).
export const MAX_EXTRA = 9;
export const heads = (p) => 1 + Math.min(MAX_EXTRA, Math.max(0, Math.floor(+p.extra) || 0));
export const headCount = (people) => people.reduce((s, p) => s + heads(p), 0);

// Stored answers come from other browsers/the server as free-form jsonb, so shape is never trusted.
// This is the single entry point that clamps and dedupes every field; all later math may assume it.
const uniqStrings = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === "string"))];
const cleanSlotMap = (m, keyOk) => {
  const out = {};
  if (!m || typeof m !== "object" || Array.isArray(m)) return out;
  Object.entries(m).forEach(([k, v]) => {
    const ids = uniqStrings(v).filter((id) => SLOTS.some((s) => s.id === id));
    if (keyOk(k) && ids.length) out[k] = ids;
  });
  return out;
};
export function normalizePerson(row) {
  const p = row && typeof row === "object" ? row : {};
  const num = (v) => (Number.isFinite(+v) && v !== null && v !== "" && v !== true && v !== false ? +v : null);
  const budget = num(p.budget);
  const hours = num(p.hours);
  return {
    ...p,
    nick: typeof p.nick === "string" ? p.nick : "",
    extra: Math.min(MAX_EXTRA, Math.max(0, Math.floor(+p.extra) || 0)),
    askCosplay: !!p.askCosplay,
    floor: ["1", "2", "any"].includes(p.floor) ? p.floor : null,
    budget: budget !== null && budget > 0 ? budget : null,
    hours: hours !== null && hours > 0 ? hours : null,
    early: !!p.early,
    dishes: uniqStrings(p.dishes),
    prefDates: uniqStrings(p.prefDates),
    offDates: cleanSlotMap(p.offDates, (k) => /^\d{4}-\d{2}-\d{2}$/.test(k)),
    offWeek: cleanSlotMap(p.offWeek, (k) => /^[0-6]$/.test(k)),
  };
}

// Person shape: { nick, extra: 0..9, askCosplay: bool, floor: "1"|"2"|"any"|null, budget: number|null,
//   dishes: [id], offDates: {date: [slotId]}, offWeek: {weekday: [slotId]} }
export function isBlocked(p, date, slot) {
  return !!(p.offDates?.[date]?.includes(slot) || p.offWeek?.[weekdayOf(date)]?.includes(slot));
}

/// Who can actually make a day: nobody marked any slot of it as "cannot", and either they listed no
// preferred dates (no preference = open) or this date is among the ones they listed.
export const attendeesOn = (people, date) =>
  people.filter((p) => !SLOTS.some((s) => isBlocked(p, date, s.id)) && (!p.prefDates?.length || p.prefDates.includes(date)));

// How many of the dates have at least one slot marked "cannot" (fixed weekly marks included) and how many are untouched.
// Untouched means available, so a person who only listed the days they CAN attend ends up with mostly "free" days.
export function offSummary(p, dates) {
  const marked = dates.filter((d) => SLOTS.some((s) => isBlocked(p, d, s.id))).length;
  return { marked, free: dates.length - marked };
}

// For each date and slot: who cannot make it. Empty blocked = everyone can.
export function availability(people, dates) {
  return dates.map((date) => ({
    date,
    slots: SLOTS.map((s) => ({ id: s.id, blocked: people.filter((p) => isBlocked(p, date, s.id)).map((p) => p.nick) })),
  }));
}

// Who cannot make a day, split by how much of it they lose: the whole day, only before 20:00 (noon/early slot), or only after.
// Counts are heads (a "+2" guest counts), names are nicks. Used by the calendar view.
export function dayOffGroups(people, date) {
  const out = { off: [], early: [], late: [], offN: 0, earlyN: 0, lateN: 0 };
  people.forEach((p) => {
    const hit = SLOTS.filter((s) => isBlocked(p, date, s.id)).map((s) => s.id);
    if (!hit.length) return;
    const k = hit.length === SLOTS.length ? "off" : hit.some((id) => id !== "eve") ? "early" : "late";
    out[k].push(p.nick);
    out[`${k}N`] += heads(p);
  });
  return out;
}

// A date anyone has marked as not possible (any slot, or its weekday) is dropped from the
// fillable list, so nobody else can fill it in.
export const openDates = (people, dates) =>
  dates.filter((d) => !people.some((p) => (p.offDates?.[d]?.length || 0) > 0 || p.offWeek?.[weekdayOf(d)]?.length > 0));

export const commonDays = (rows) =>
  rows
    .map((r) => ({ date: r.date, slots: r.slots.filter((s) => !s.blocked.length).map((s) => s.id) }))
    .filter((r) => r.slots.length);

// Grouping (定義): when no slot is free for everyone, run two dinners instead of none, so the most people get a meal.
// Step 1 (strict): two groups that each share a slot for ALL their members. Step 2 (relaxed, only if step 1 has no split):
// two single slots; each person joins one they are free in (balanced when free in both); most heads reached wins, then even
// groups, hearts, price, dish agreement. People free in neither slot land in `leftOut`.
// Fallback for "nobody-blocked slot exists for everyone": split the people into two groups that each share at least one slot.
// opts.organizer (nick, case-insensitive): the host is in BOTH groups, so every group slot must also be free for the host
// and the host's heads count on both sides. opts.menu (+ opts.cfg): also price each group (cheapest-first plan whose mode
// fits the group's slots) so the split can prefer cheaper shares and dishes more people want.
// Ranking, best first: even heads (a gap of 1 is as good as 0) > hearts met inside each group > lower per-head share
// (NT$50 tiers) > dish agreement > more shared slots > earlier slot. People who share no slot with the host (or are blocked
// everywhere) cannot join a group and land in `leftOut`. Exhaustive over 2^(n-1) splits, so n is capped (`null` above it).
// opts.extras: more nicks present in both groups (see below). Result also has shared, candidates, extrasDropped.
// Result: { groups: [{ nicks, heads, hearts, plan, slots, days: [{ date, hearts, ranges: [[start, end]] }] }], leftOut, organizer, organizerMissing, organizerBlocked }.
export const SPLIT_MAX_PEOPLE = 18;
export const SPLIT_PRICED = 30; // only the best cheap-ranked splits are priced (pricing a plan is the slow step)
const SHARE_TIER = 50;
function splitTwoGroupsRaw(people, dates, opts = {}) {
  const bit = (di, si) => 1n << BigInt(di * SLOTS.length + si);
  const freeMask = (p) => {
    let m = 0n;
    dates.forEach((d, di) => SLOTS.forEach((s, si) => { if (!isBlocked(p, d, s.id)) m |= bit(di, si); }));
    return m;
  };
  const want = String(opts.organizer || "").trim().toLowerCase();
  const org = want ? people.find((p) => String(p.nick).toLowerCase() === want) || null : null;
  const orgOnly = org ? freeMask(org) : -1n; // -1n = all ones: identity for AND
  // opts.extras (nicks): more people present in BOTH groups. Like the host, a group slot must be free for them, so a
  // shared person only ever counts on days they are free. An extra who would leave no common slot is skipped (extrasDropped).
  let orgMask = orgOnly;
  const shared = org ? [org] : [];
  const extrasDropped = [];
  (opts.extras || []).forEach((nick) => {
    const x = people.find((p) => String(p.nick).toLowerCase() === String(nick).trim().toLowerCase());
    if (!x || shared.includes(x)) return;
    const m = orgMask & freeMask(x);
    if (m) { shared.push(x); orgMask = m; } else extrasDropped.push(x.nick);
  });
  const base = { organizer: org ? org.nick : null, organizerMissing: !!want && !org, organizerBlocked: false, shared: shared.map((p) => p.nick), extrasDropped };
  const dayMaskOf = (p) => dates.reduce((m, d, di) => (p.prefDates?.includes(d) ? m | (1n << BigInt(di)) : m), 0n);
  const rest = people.filter((p) => !shared.includes(p));
  const all = rest.map((p) => ({ p, nick: p.nick, heads: heads(p), mask: freeMask(p) & orgMask, pref: dayMaskOf(p) }));
  const pool = all.filter((x) => x.mask);
  const leftOut = all.filter((x) => !x.mask).map((x) => x.nick);
  // Who could be added as an extra: free at least once together with the host (before any extra narrows the slots).
  base.candidates = rest.filter((p) => freeMask(p) & orgOnly).map((p) => p.nick).concat(shared.slice(org ? 1 : 0).map((p) => p.nick));
  if (org && !orgOnly) return { groups: [], leftOut: all.map((x) => x.nick), ...base, organizerBlocked: true };
  const n = pool.length;
  if (n > SPLIT_MAX_PEOPLE) return null;
  if (n < 2 && extrasDropped.length + shared.length > (org ? 1 : 0)) return { groups: [], leftOut, ...base };
  if (n < 2) return null;
  const orgHeads = shared.reduce((t, p) => t + heads(p), 0);
  const full = (1 << n) - 1;
  const common = new Array(1 << n); // common[S] = slots free for every member of subset S (and the host)
  common[0] = orgMask;
  for (let s = 1; s <= full; s++) {
    const low = s & -s;
    common[s] = common[s ^ low] & pool[31 - Math.clz32(low)].mask;
  }
  const headsOf = (s) => orgHeads + pool.reduce((t, x, i) => t + (s & (1 << i) ? x.heads : 0), 0);
  const ones = (m) => { let c = 0; for (; m; m >>= 1n) if (m & 1n) c++; return c; };
  const first = (m) => { let i = 0; for (; !(m & 1n); m >>= 1n) i++; return i; };
  const dayBits = (m) => dates.reduce((r, _, di) => (((m >> BigInt(di * SLOTS.length)) & ((1n << BigInt(SLOTS.length)) - 1n)) ? r | (1n << BigInt(di)) : r), 0n);
  // Heads in the group (host included) with at least one heart on a day the group can actually meet.
  const heartsOf = (s, m = common[s]) => {
    const days = dayBits(m);
    return shared.reduce((t, p) => t + (p.prefDates?.length && dayMaskOf(p) & days ? heads(p) : 0), 0) + pool.reduce((t, x, i) => t + (s & (1 << i) && x.pref & days ? x.heads : 0), 0);
  };
  const cands = [];
  for (let a = 1; a < full; a += 2) { // person 0 is always in group A: each split is tried once
    const b = full ^ a;
    if (!b || !common[a] || !common[b]) continue;
    const gap = Math.abs(headsOf(a) - headsOf(b));
    cands.push({ a, b, ma: common[a], mb: common[b], cover: 0, even: -Math.max(0, gap - 1), hearts: heartsOf(a) + heartsOf(b), slots: ones(common[a]) + ones(common[b]), early: -Math.min(first(common[a]), first(common[b])) });
  }
  // Relaxed mode (no split where every member of a group shares a slot): pick two single meeting slots, each member goes to
  // a slot they are free in (balanced when free in both), and the most heads reachable wins. Members free in neither land in leftOut.
  let relaxed = false;
  if (!cands.length) {
    const cells = [];
    for (let k = 0; k < dates.length * SLOTS.length; k++) if (orgMask & (1n << BigInt(k))) cells.push(1n << BigInt(k));
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
      let a = 0, b = 0, out = [];
      const flex = [];
      pool.forEach((x, k) => {
        const f1 = x.mask & cells[i], f2 = x.mask & cells[j];
        if (f1 && f2) flex.push(k); else if (f1) a |= 1 << k; else if (f2) b |= 1 << k; else out.push(x.nick);
      });
      flex.sort((p, q) => pool[q].heads - pool[p].heads);
      flex.forEach((k) => { if (headsOf(a) <= headsOf(b)) a |= 1 << k; else b |= 1 << k; });
      if (!a || !b) continue;
      const gap = Math.abs(headsOf(a) - headsOf(b));
      const cover = headsOf(a) + headsOf(b) - 2 * orgHeads;
      cands.push({ a, b, ma: cells[i], mb: cells[j], out, cover, even: -Math.max(0, gap - 1), hearts: heartsOf(a, cells[i]) + heartsOf(b, cells[j]), slots: 2, early: -i });
    }
    if (!cands.length) return { groups: [], leftOut, ...base };
    relaxed = true;
  }
  const members = (s) => [...shared, ...pool.filter((_, i) => s & (1 << i)).map((x) => x.p)];
  // Cheapest-fitting plan for a group: only modes its shared slots allow (13–18 entry = noon, any slot before 20:00 = early bird).
  const priceOf = (s, m) => {
    if (!opts.menu) return null;
    const ids = new Set();
    for (let di = 0; di < dates.length; di++) SLOTS.forEach((sl, si) => { if (m & bit(di, si)) ids.add(sl.id); });
    const ok = (r) => (r.noon ? ids.has("noon") : r.early ? ids.has("noon") || ids.has("early") : true);
    const r = topPlans(members(s), opts.menu, opts.cfg || {}, 99).filter(ok).sort((x, y) => y.score - x.score)[0];
    return r ? { mode: r.noon ? "noon" : r.early ? "early" : "late", floor: r.floor, perPerson: r.perPerson, agree: r.agree, label: r.label } : null;
  };
  // opts.costFirst: the cheaper per-head share outranks even heads and hearts ("most worthwhile first").
  const rank = (c) => (opts.costFirst ? [c.cover, c.cost ?? 0, c.even, c.hearts, c.agree ?? 0, c.slots, c.early] : [c.cover, c.even, c.hearts, c.cost ?? 0, c.agree ?? 0, c.slots, c.early]);
  cands.sort((x, y) => cmp(rank(y), rank(x)));
  let best = cands[0];
  if (opts.menu) {
    const top = cands.slice(0, SPLIT_PRICED);
    top.forEach((c) => {
      c.pa = priceOf(c.a, c.ma); c.pb = priceOf(c.b, c.mb);
      const per = Math.max(c.pa?.perPerson ?? 0, c.pb?.perPerson ?? 0);
      c.cost = -Math.ceil(per / SHARE_TIER);
      c.agree = Math.round(10 * Math.min(c.pa?.agree ?? 0, c.pb?.agree ?? 0));
    });
    top.sort((x, y) => cmp(rank(y), rank(x)));
    best = top[0];
  }
  const describe = (s, plan, m) => {
    const mine = members(s);
    const days = [];
    dates.forEach((d, di) => {
      const ranges = [];
      SLOTS.forEach((sl, si) => {
        if (!(m & bit(di, si))) return;
        const last = ranges[ranges.length - 1];
        if (last && last[1] === sl.start) last[1] = sl.end;
        else ranges.push([sl.start, sl.end]);
      });
      if (ranges.length) days.push({ date: d, ranges, hearts: mine.reduce((t, p) => t + (p.prefDates?.includes(d) ? heads(p) : 0), 0) });
    });
    const slots = SLOTS.filter((sl, si) => dates.some((_, di) => m & bit(di, si))).map((sl) => sl.id); // slot ids the group can meet in (Top 5 mode filter)
    return { nicks: mine.map((p) => p.nick), heads: headsOf(s), hearts: heartsOf(s, m), plan: plan ?? null, slots, days };
  };
  return { groups: [describe(best.a, best.pa, best.ma), describe(best.b, best.pb, best.mb)], leftOut: relaxed ? leftOut.concat(best.out) : leftOut, relaxed, ...base };
}
// Best `n` meeting days of a split group: ranges are clipped to the window its cheapest plan needs
// (noon entry 13–18, early bird before FINISH_BY); then hearts, longer window, earlier date decide.
export function bestSplitDays(group, n = 2) {
  const mode = group.plan?.mode;
  const [lo, hi] = mode === "noon" ? [13, 18] : mode === "early" ? [0, FINISH_BY] : [0, 99];
  const hours = (d) => d.ranges.reduce((t, r) => t + r[1] - r[0], 0);
  return group.days
    .map((d) => ({ ...d, ranges: d.ranges.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)]).filter(([a, b]) => b > a) }))
    .filter((d) => d.ranges.length)
    .sort((x, y) => y.hearts - x.hearts || hours(y) - hours(x) || x.date.localeCompare(y.date))
    .slice(0, n);
}
const cmp = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

// Top date+slot combos, weighted so attendance always comes first: score = attendees * (total + 1) + hearts.
// A heart is worth less than one extra attendee (hearts on a day never exceed total heads), so hearts only break ties. Ties: fewer blocked heads, then the day with fewer blocked heads overall, then earliest date, then slot time.
// beforeHour: only slots that start before it (early-bird view passes FINISH_BY: a meal can only be finished by 20:00 if it starts earlier).
export function topSlots(rows, people, limit = 5, beforeHour = Infinity) {
  const hearts = {};
  const weight = Object.fromEntries(people.map((p) => [p.nick, heads(p)]));
  // One heart per person per date: stored answers come from other browsers and may repeat a date,
  // which would push a day's hearts past the head count and beat attendance.
  people.forEach((p) => new Set(p.prefDates || []).forEach((d) => (hearts[d] = (hearts[d] || 0) + heads(p))));
  const total = headCount(people);
  const lost = (names) => names.reduce((s, nick) => s + (weight[nick] || 1), 0);
  // Heads lost across the whole day: on equal scores a day with more open slots is the safer pick.
  const dayLost = Object.fromEntries(rows.map((r) => [r.date, r.slots.reduce((s, x) => s + lost(x.blocked), 0)]));
  const slotOrder = (id) => SLOTS.findIndex((s) => s.id === id);
  return rows
    .flatMap((r) =>
      r.slots.filter((s) => SLOTS[slotOrder(s.id)].start < beforeHour).map((s) => ({ date: r.date, slot: s.id, blocked: s.blocked, lostHeads: lost(s.blocked), notEarly: SLOTS[slotOrder(s.id)].start < FINISH_BY ? people.filter((p) => !p.early && !s.blocked.includes(p.nick)).map((p) => p.nick) : [], hearts: hearts[r.date] || 0, attendees: total - lost(s.blocked), score: (total - lost(s.blocked)) * (total + 1) + (hearts[r.date] || 0) })),
    )
    .sort((a, b) => b.score - a.score || lost(a.blocked) - lost(b.blocked) || dayLost[a.date] - dayLost[b.date] || a.date.localeCompare(b.date) || slotOrder(a.slot) - slotOrder(b.slot))
    .slice(0, limit);
}

// Plan cards for BOTH floors, always, computed from everyone who filled in (not only the
// people who picked that floor): 2F regular, 2F early bird (finish by 20:00), 1F regular, 1F early bird.
// Cheapest per-person share first. No participants yet -> no plans.
export function rankPlans(people, menu, cfg) {
  const cands = [
    plan("2", people, menu, { ...cfg, early: false }),
    plan("2", people, menu, { ...cfg, early: true }),
    plan("1", people, menu, { ...cfg, early: false }),
    plan("1", people, menu, { ...cfg, early: true }),
    plan("2", people, menu, { ...cfg, early: false, noon: true }),
    plan("1", people, menu, { ...cfg, early: false, noon: true }),
  ].filter((r) => r && (!r.early || r.earlyCount > 0)); // an early plan exists only if someone accepts it
  return cands.sort((a, b) => a.perPerson - b.perPerson);
}

// Median of everyone's "longest I can stay" (1..CAP_HOURS, default CAP_HOURS), one vote per head like the
// budget median; an even count rounds down so the stay is never overstated.
export const stayHours = (people) =>
  median(people.flatMap((p) => Array(heads(p)).fill(Math.min(Math.max(+p.hours || CAP_HOURS, 1), CAP_HOURS)))) ?? CAP_HOURS;

// Recommended clock window for a slot: it starts when the slot starts and lasts `hours`. It runs on into
// the following slots only while nobody is blocked there (`row` = that date's availability row);
// without `row` it is cut at the slot end.
// `limit` caps the end (early-bird view: the meal must be finished by FINISH_BY).
export function slotWindow(slotId, hours, row, limit = Infinity) {
  const i = SLOTS.findIndex((x) => x.id === slotId);
  let end = SLOTS[i].end;
  for (let j = i + 1; j < SLOTS.length && end < SLOTS[i].start + hours; j++) {
    if (row && !row.slots.find((x) => x.id === SLOTS[j].id)?.blocked.length) end = SLOTS[j].end;
    else break;
  }
  return { start: SLOTS[i].start, end: Math.min(SLOTS[i].start + hours, end, limit) };
}
// Dates from `today` on (YYYY-MM-DD); the fixed fillable range ignores the clock otherwise.
export const upcoming = (dates, today) => dates.filter((d) => d >= today);
export const clock = (h) => `${String(h).padStart(2, "0")}:00`;

// Hourly room fee, picked automatically from the head count.
// 2F: 金錢豹 official table (<=5 / <=10 / <=15 / VIP). 1F: small 600 / large 800; the source
// text gives no capacity for 1F, so <=10 people = small is an ASSUMPTION.
export function roomFee(floor, n) {
  if (floor === "2") return n <= 5 ? 1200 : n <= 10 ? 1700 : n <= 15 ? 2200 : 3500; // 3500 = VIP, 2020 official page
  return n <= 10 ? 600 : 800;
}

export const roomName = (floor, n) =>
  floor === "2" ? (n <= 5 ? "小包" : n <= 10 ? "中包" : n <= 15 ? "大包" : "VIP") : "1F KTV 包廂"; // 1F open tables have no room fee; this name only shows when the optional 1F KTV room is on

export const HOSTESS_MIN_1F = 6; // default 1F minimum (unconfirmed): 6 節 = 1 hour = 1560 per the venue reply
export const HOSTESS_UNIT = { 1: 260, 2: 1800 }; // 1F per 10 minutes, 2F per 鐘
export const HOSTESS_UNIT_1F_NOON = 180; // 1F entered 13:00-18:00: the minimum 6 units cost 1080 (= 6 × 180) instead of 1560
// Alcohol = drinks in these menu categories (incl. the bring-your-own corkage rows); the Top 5 wine/no-wine switch filters on it.
const ALCOHOL_CATS = new Set(["洋酒類", "紅酒類", "台酒 / 啤酒", "啤酒類 (瓶)", "紅酒 / 高粱", "自帶酒開瓶費"]);
export const isAlcohol = (m) => m.kind === "drink" && ALCOHOL_CATS.has(m.cat);
export const withoutAlcohol = (menu) => menu.filter((m) => !isAlcohol(m));
// official: 2F KTV default adds 1 hostess for 1 鐘 (cfg.hostess unset = this; an explicit 0 turns it off)
export const HOSTESS_DEFAULT_2F = 1;
// Budget under this is almost certainly a typo (per-head, service fee included); warn but never block submit.
export const BUDGET_MIN_HINT = 100;
export const budgetLow = (b) => b > 0 && b < BUDGET_MIN_HINT;
// Extra hostess units on top of the floor's own minimum: unset means the floor default, a number is taken as given.
// The shared __config row is writable by any room member, so never trust its values: keep only a
// whole hostess count 0..20 (anything else = floor default) and a real boolean for early.
export const HOSTESS_MAX = 20;
export function sanitizeCfg(c) {
  const h = c && c.hostess;
  return { early: c?.early === true, hostess: Number.isInteger(h) && h >= 0 && h <= HOSTESS_MAX ? h : null };
}
export const hostessExtra = (floor, cfg) => (cfg.hostess == null ? (floor === "2" ? HOSTESS_DEFAULT_2F : 0) : cfg.hostess || 0);
const BEAM = 300;

// 金三寶: the three signature dishes 炸雞腿, 炸水餃 (a.k.a. 炸黃金餃) and 酸辣湯.
// They rank as if they carried SIGNATURE_BONUS extra votes; shown vote counts stay real.
export const SIGNATURE_IDS = new Set(["F-0665", "F-0528", "F-0542"]);
export const SIGNATURE_BONUS = 0.5;
export const weight = (m) => m.votes + (SIGNATURE_IDS.has(m.id) ? SIGNATURE_BONUS : 0);

// Best dish combinations that fit the budget: most weighted votes first, then cheaper, then by id.
// Beam search keeps this fast however many dishes were voted for.
export function topCombos(items, fits, limit = 3) {
  let states = [{ ids: [], votes: 0, score: 0, sum: 0 }];
  const order = [...items].sort((a, b) => weight(b) - weight(a) || a.line - b.line || a.id.localeCompare(b.id));
  const rank = (a, b) => b.score - a.score || a.sum - b.sum || a.ids.join().localeCompare(b.ids.join());
  for (const m of order) {
    const next = states.filter((s) => fits(s.sum + m.line)).map((s) => ({ ids: [...s.ids, m.id], votes: s.votes + m.votes, score: s.score + weight(m), sum: s.sum + m.line }));
    states = [...states, ...next].sort(rank).slice(0, BEAM);
  }
  const byId = Object.fromEntries(items.map((m) => [m.id, m]));
  return states
    .filter((s) => s.ids.length)
    .slice(0, limit)
    .map((s) => ({ items: s.ids.map((id) => byId[id]), votes: s.votes, score: s.score, sum: s.sum }));
}

// Grand total for a plan whose items cost `sum`: 2F head fee offsets food and drink (never below the head fee), 1F adds it.
export const planTotal = (r, sum) => r.room + r.hostess + (r.creditable ? Math.max(r.head, sum) : r.head + sum);

// Pre-fee amounts for display: the 10% service fee is shown as its own row, so
// raw rows + fee - credit == total. The fee is the exact residual (rounding included).
export const rawLine = (m, early) => Math.round(m.price * (early && m.kind === "food" ? 0.5 : 1));
export function feeRows(r, items) {
  const foodRaw = items.filter((m) => m.kind === "food").reduce((s, m) => s + rawLine(m, r.early), 0);
  const drinkRaw = items.filter((m) => m.kind !== "food").reduce((s, m) => s + rawLine(m, r.early), 0);
  const line = items.reduce((s, m) => s + m.line, 0);
  const raw = r.roomRaw + r.headRaw + r.hostessRaw + foodRaw + drinkRaw;
  return { foodRaw, drinkRaw, fee: r.room + r.head + r.hostess + line - raw };
}

export const RANGE_PCT = 0.15; // budget range = median ± 15%

// Course group used for balance: 湯 (soups), 酒水 (kind=drink), 菜 (everything else). The menu has no dessert category.
export const groupOf = (m) => (m.kind === "drink" ? "酒水" : m.cat === "風味湯品" ? "湯" : "菜");
// Greedy fill within budget: most-wanted first. With `balanced`, a course group not yet taken wins only when the
// vote counts tie, so balance never outranks how many people want a dish.
function wantedFill(voted, fits, balanced) {
  const taken = new Set(), out = [];
  let sum = 0;
  const rest = [...voted];
  while (rest.length) {
    rest.sort((a, b) => weight(b) - weight(a) || (balanced ? taken.has(groupOf(a)) - taken.has(groupOf(b)) : 0) || a.line - b.line || a.id.localeCompare(b.id));
    const m = rest.shift();
    if (!fits(sum + m.line)) continue;
    out.push(m); sum += m.line; taken.add(groupOf(m));
  }
  return out;
}

// Dish-count target (cfg.dishes = K, 0/unset = off): trim a set to its K highest-weight dishes, or top it up from the
// rest of the floor's menu (unvoted dishes included) in the order wantedFill uses: weight, then a course group
// not yet taken, then cheaper. Topping up stops at the budget ceiling `fits`, so a set may end short of K.
export function fitCount(items, pool, K, fits) {
  if (!(K > 0)) return items;
  const byWeight = (a, b) => weight(b) - weight(a) || a.line - b.line || a.id.localeCompare(b.id);
  const out = [...items].sort(byWeight).slice(0, K);
  const have = new Set(out.map((m) => m.id));
  const taken = new Set(out.map(groupOf));
  let sum = out.reduce((s, m) => s + m.line, 0);
  const rest = pool.filter((m) => !have.has(m.id));
  while (out.length < K && rest.length) {
    rest.sort((a, b) => weight(b) - weight(a) || taken.has(groupOf(a)) - taken.has(groupOf(b)) || a.line - b.line || a.id.localeCompare(b.id));
    const m = rest.shift();
    if (!fits(sum + m.line)) continue;
    out.push(m); sum += m.line; taken.add(groupOf(m));
  }
  return out;
}

// Top-N dish/drink combinations across both floors x early-bird (finish by 20:00) / regular (hostess as in cfg).
// Score order: inside the budget range first, then how many people want each dish (agree), then course balance, then budget fit.
// With no budget entered there is no range: status "none", ordered by votes then price.
function topPlansRaw(people, menu, cfg, limit = 5) {
  const out = [];
  // Heads who picked each floor (1F/2F); "any" counts for neither. A voted floor earns a score bonus scaled by its share.
  const floorHeads = { 1: 0, 2: 0 };
  people.forEach((p) => { if (p.floor === "1" || p.floor === "2") floorHeads[p.floor] += heads(p); });
  const floorTotal = floorHeads[1] + floorHeads[2];
  for (const floor of ["2", "1"]) {
    for (const mode of ["late", "early", "noon"]) {
      const early = mode === "early", noon = mode === "noon";
      const r = plan(floor, people, menu, { ...cfg, early, noon });
      if (!r || (early && r.earlyCount === 0)) continue;
      const byVotes = (a, b) => weight(b) - weight(a) || a.line - b.line || a.id.localeCompare(b.id);
      const foods = r.voted.filter((m) => m.kind === "food").sort(byVotes);
      const drinks = r.voted.filter((m) => m.kind !== "food").sort(byVotes);
      const all = [...r.voted].sort(byVotes);
      // 抵扣最佳化: cheapest per vote first until the 2F head fee credit is used up (1F has no credit -> same as 精簡版).
      const credit = [...r.voted].sort((a, b) => a.line / a.votes - b.line / b.votes || a.id.localeCompare(b.id));
      const upTo = (list, cap) => { const o = []; let s = 0; for (const m of list) { if (s >= cap) break; o.push(m); s += m.line; } return o; };
      const fitsHi = (sum) => r.cap != null && planTotal(r, sum) <= Math.round(r.cap * r.n * (1 + RANGE_PCT));
      const sets = [
        ["最多人想吃", wantedFill(r.voted, fitsHi, false)],
        ["最多人想吃（均衡）", wantedFill(r.voted, fitsHi, true)],
        ["熱門全配", all],
        ["熱門餐點為主", [...foods, ...drinks.slice(0, 2)]],
        ["酒水為主", [...drinks, ...foods.slice(0, 2)]],
        ["抵扣最佳化", r.creditable ? upTo(credit, r.head) : credit.slice(0, 3)],
        ["精簡版", all.slice(0, 3)],
        ...r.combos.map((c, i) => [`預算內高票 ${i + 1}`, c.items]),
      ];
      // Dish-count target: typed by the user, never defaulted. K = 0 leaves every set as it was.
      const K = Math.floor(+cfg.dishes) > 0 ? Math.min(99, Math.floor(+cfg.dishes)) : 0;
      const fitsFill = (sum) => (r.cap == null ? true : fitsHi(sum));
      if (K) sets.push(["依餐點數", []]);
      if (!r.voted.length && !K) sets.push(["僅固定費用", []]);
      const seen = new Set();
      const voteSum = r.voted.reduce((s, m) => s + m.votes, 0);
      for (const [label, rawItems] of sets) {
        const items = K ? fitCount(rawItems, r.priced, K, fitsFill) : rawItems;
        const key = items.map((m) => m.id).sort().join();
        if (seen.has(key) || (!items.length && label !== "僅固定費用")) continue;
        seen.add(key);
        const sum = items.reduce((s, m) => s + m.line, 0);
        const total = planTotal(r, sum);
        const hits = items.reduce((s, m) => s + m.votes, 0);
        // Priority 1: how many heads want each chosen dish (mean share; 1 = every dish wanted by everyone).
        const agree = items.length ? hits / (items.length * r.n) : 0;
        const unanimous = items.filter((m) => m.votes >= r.n).length;
        // Priority 2: course-group balance, relative to the groups people actually voted for.
        const have = new Set(r.voted.map(groupOf));
        const balance = have.size ? new Set(items.map(groupOf)).size / have.size : 0;
        const budget = r.cap == null ? null : r.cap * r.n;
        const lo = budget == null ? null : Math.round(budget * (1 - RANGE_PCT));
        const hi = budget == null ? null : Math.round(budget * (1 + RANGE_PCT));
        const status = budget == null ? "none" : total <= hi ? "ok" : total <= Math.round(budget * (1 + 2 * RANGE_PCT)) ? "near" : "over";
        const over = hi == null ? 0 : Math.max(0, total - hi);
        const fit = budget == null ? 0 : Math.max(0, 1 - Math.abs(total - budget) / budget);
        out.push({
          ...feeRows(r, items), roomRaw: r.roomRaw, headRaw: r.headRaw, hostessRaw: r.hostessRaw,
          label, floor, early, noon, n: r.n, want: K, floorVotes: floorHeads[floor], items, agree, unanimous, balance, sum, foodSum: items.filter((m) => m.kind === "food").reduce((s, m) => s + m.line, 0),
          drinkSum: items.filter((m) => m.kind !== "food").reduce((s, m) => s + m.line, 0), total, perPerson: Math.ceil(total / r.n), hits, status, lo, hi, over,
          overPerPerson: Math.ceil(over / r.n), fixed: r.room + r.hostess + r.head, room: r.room, head: r.head, hostess: r.hostess, hours: r.hours, hostessUnits: r.hostessUnits, credit: r.creditable ? Math.min(r.head, sum) : 0,
          score: (status === "ok" ? (total >= lo ? 4 : 2) : 0) + // inside lo..hi beats merely under hi
 (floorTotal ? 1.5 * floorHeads[floor] / floorTotal : 0) + 2 * agree + 0.1 * Math.min(unanimous, 5) + 0.6 * balance + 0.4 * fit + 0.3 * hits / Math.max(1, voteSum) + (K ? 0.8 * Math.max(0, 1 - Math.abs(items.length - K) / K) : 0),
        });
      }
    }
  }
  out.sort((a, b) => b.score - a.score || a.total - b.total || a.label.localeCompare(b.label));
  return pickTop(out, limit);
}

// Floors somebody voted for get priority: at least FLOOR_VOTE_SLOTS of the cards come from them (when that many exist),
// the rest are filled by score. `list` must already be sorted best-first; order is preserved.
export const FLOOR_VOTE_SLOTS = 3;
export function pickTop(list, limit = 5) {
  const guaranteed = new Set(list.filter((p) => p.floorVotes > 0).slice(0, Math.min(FLOOR_VOTE_SLOTS, limit)));
  const chosen = new Set(guaranteed);
  for (const p of list) if (chosen.size < limit) chosen.add(p);
  return list.filter((p) => chosen.has(p));
}

/// cfg: { hours, early, noon, hostess, ktv } (ktv = 1F only: add the dance hall's KTV room fee; open tables are free) (noon = enter 13:00-18:00: no head fee, no half price) — hostess = number of hostess units (2F: 鐘, 1F: 10 min)
function planRaw(floor, people, menu, cfg) {
  const voters = people; // everyone counts on both floors
  // cfg.heads (optional, typed by the user) overrides the head count for room/head fees and the budget; dish votes are unchanged.
  const n = Math.floor(+cfg.heads) > 0 ? Math.min(99, Math.floor(+cfg.heads)) : headCount(voters);
  if (!voters.length) return null;
  // Each head carries its person's budget, so a group of 3 weighs 3 in the median.
  const cap = median(voters.flatMap((p) => Array(heads(p)).fill(p.budget)).filter((b) => b > 0));
  const early = !!cfg.early; // food half price when the meal is finished by FINISH_BY, both floors (社群.txt, confirmed 2026-12-19)
  const earlyCount = voters.reduce((s, p) => s + (p.early ? heads(p) : 0), 0);
  // Only 2F's official text limits the room fee to 1 hour in the pre-20:00 early-bird; 1F keeps its hours (ASSUMPTION).
  // Billed hours = the median "longest I can stay" (see stayHours).
  const hours = early && floor === "2" ? 1 : stayHours(voters);
  const ktv = floor === "1" && !!cfg.ktv;
  const roomRaw = floor === "1" && !ktv ? 0 : roomFee(floor, n) * hours;
  const room = withFee(roomRaw);
  // Official: entering 13:00-18:00 has no head fee (food stays full price); the evening head fee is 200 before the 10% fee.
  const noon = !!cfg.noon && !early;
  const headRaw = noon ? 0 : 200 * n;
  const head = withFee(headRaw);
  // 1F requires ordering a hostess; the default minimum is 6 units (= 1 hour, 1560) until the venue confirms the real minimum. cfg.hostess adds on top.
  const units = (floor === "1" ? HOSTESS_MIN_1F : 0) + hostessExtra(floor, cfg);
  const hostessRaw = (floor === "1" && noon ? HOSTESS_UNIT_1F_NOON : HOSTESS_UNIT[floor]) * units;
  const hostess = withFee(hostessRaw);
  const creditable = true; // head fee offsets food and drink on both floors (dance hall confirmed 1F too)

  const votes = {};
  // Votes saved before drinks were merged use "1-xxxx"/"2-xxxx"; map them to the shared "A-xxxx" row (once per person).
  const alias = {};
  menu.forEach((m) => { if (m.id.startsWith("A-")) { alias["1-" + m.id.slice(2)] = m.id; alias["2-" + m.id.slice(2)] = m.id; } });
  voters.forEach((p) => new Set((p.dishes || []).map((id) => alias[id] || id)).forEach((id) => (votes[id] = (votes[id] || 0) + heads(p))));
  const priced = menu
    .filter((m) => m.floor === floor || m.floor === "all") // food is shared, drinks are per floor
    .map((m) => ({ ...m, votes: votes[m.id] || 0, line: withFee(m.price * (early && m.kind === "food" ? 0.5 : 1)) }));
  const total = (sum) => planTotal({ room, hostess, head, creditable }, sum);

  const budget = cap == null ? null : cap * n;
  const voted = priced.filter((m) => m.votes > 0);
  const fits = (sum) => budget != null && total(sum) <= budget; // no budget entered -> nothing is picked
  const combos = topCombos(voted, fits, 3).map((c) => {
    const t = total(c.sum);
    return { ...c, total: t, perPerson: Math.ceil(t / n) };
  });
  const picked = combos[0]?.items || [];
  const sum = combos[0]?.sum || 0;
  const skipped = voted.filter((m) => !picked.includes(m));
  const grand = total(sum);
  // Shown as a minus line so room + head + hostess + items - credit == total on screen.
  const credit = creditable ? Math.min(head, sum) : 0;
  const raws = { early, noon, room, head, hostess, roomRaw, headRaw, hostessRaw };
  return {
    ...feeRows(raws, picked),
    roomRaw, headRaw, hostessRaw,
    floor, n, cap, hours, early, noon, ktv, earlyCount, room, roomRate: roomFee(floor, n), hostessUnits: units, roomName: roomName(floor, n), head, hostess, creditable, credit,
    picked, skipped, combos, voted, priced, itemsSum: sum, total: grand,
    perPerson: Math.ceil(grand / n), // round up so the share is never understated
    fixedOnly: total(0), // cost with no food at all
    overBudget: budget != null && total(0) > budget,
  };
}

// ---- result cache (single owner of "same input -> same answer") ----
// Every render used to recompute plan/topPlans/splitTwoGroups from scratch. They are pure functions of their arguments,
// so identical inputs (a view toggle, a poll that brought nothing new, a repeated click) reuse the last answer.
// Callers must treat results as read-only. The menu array is keyed by identity, everything else by JSON.
const menuIds = new WeakMap();
let menuSeq = 0;
const isMenu = (v) => Array.isArray(v) && v.length > 0 && v[0] && v[0].price !== undefined && v[0].floor !== undefined && v[0].id !== undefined;
const keyOf = (args) => JSON.stringify(args, (_k, v) => {
  if (!isMenu(v)) return v;
  if (!menuIds.has(v)) menuIds.set(v, ++menuSeq);
  return `menu#${menuIds.get(v)}`;
});
export const cacheStats = { hits: 0, misses: 0 };
const MEMO_MAX = 48;
function memo(fn) {
  const store = new Map();
  const wrapped = (...args) => {
    const k = keyOf(args);
    if (store.has(k)) { const v = store.get(k); store.delete(k); store.set(k, v); cacheStats.hits++; return v; }
    cacheStats.misses++;
    const v = fn(...args);
    store.set(k, v);
    if (store.size > MEMO_MAX) store.delete(store.keys().next().value);
    return v;
  };
  return wrapped;
}
export const splitTwoGroups = memo(splitTwoGroupsRaw);
export const topPlans = memo(topPlansRaw);
export const plan = memo(planRaw);

// Top plans for one split group: only its own members, and only time modes its shared slots allow
// (13–18 entry = noon, any slot before 20:00 = early bird; same rule as the split's cheapest-plan pick).
export function groupTopPlans(group, people, menu, cfg = {}, limit = 5) {
  const mine = people.filter((p) => group.nicks.includes(p.nick));
  if (!mine.length) return [];
  const has = (id) => group.slots.includes(id);
  const ok = (r) => (r.noon ? has("noon") : r.early ? has("noon") || has("early") : true);
  return pickTop(topPlans(mine, menu, cfg, 99).filter(ok), limit);
}
