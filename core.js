// Pure logic (no DOM, no network) so it can be unit-tested with node.
export const FEE = 1.1; // 10% service fee applies to every line
export const CAP_HOURS = 3; // room fee is charged for at most 3 hours
// Fillable window: 1/2 to 1/22 (2027), latest time 23:00.
export const FIRST_DATE = "2027-01-02";
export const LAST_DATE = "2027-01-22";
export const SLOTS = [
  { id: "noon", label: "13–18" },
  { id: "early", label: "18–20" },
  { id: "eve", label: "20–23" },
];
export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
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

// Person shape: { nick, floor: "1"|"2"|"any"|null, budget: number|null,
//   dishes: [id], offDates: {date: [slotId]}, offWeek: {weekday: [slotId]} }
export function isBlocked(p, date, slot) {
  return !!(p.offDates?.[date]?.includes(slot) || p.offWeek?.[weekdayOf(date)]?.includes(slot));
}

// For each date and slot: who cannot make it. Empty blocked = everyone can.
export function availability(people, dates) {
  return dates.map((date) => ({
    date,
    slots: SLOTS.map((s) => ({ id: s.id, blocked: people.filter((p) => isBlocked(p, date, s.id)).map((p) => p.nick) })),
  }));
}

// A date anyone has marked as not possible (any slot, or its weekday) is dropped from the
// fillable list, so nobody else can fill it in.
export const openDates = (people, dates) =>
  dates.filter((d) => !people.some((p) => (p.offDates?.[d]?.length || 0) > 0 || p.offWeek?.[weekdayOf(d)]?.length > 0));

export const commonDays = (rows) =>
  rows
    .map((r) => ({ date: r.date, slots: r.slots.filter((s) => !s.blocked.length).map((s) => s.id) }))
    .filter((r) => r.slots.length);

// When no slot suits everyone, show the slots with the fewest absentees.
export function nearMisses(rows, limit = 5) {
  return rows
    .flatMap((r) => r.slots.map((s) => ({ date: r.date, slot: s.id, blocked: s.blocked })))
    .filter((x) => x.blocked.length)
    .sort((a, b) => a.blocked.length - b.blocked.length || a.date.localeCompare(b.date))
    .slice(0, limit);
}

// Top date+slot combos: fewest people blocked first, then most "preferred date" hearts, then earliest.
export function topSlots(rows, people, limit = 5) {
  const hearts = {};
  people.forEach((p) => (p.prefDates || []).forEach((d) => (hearts[d] = (hearts[d] || 0) + 1)));
  return rows
    .flatMap((r) => r.slots.map((s) => ({ date: r.date, slot: s.id, blocked: s.blocked, hearts: hearts[r.date] || 0 })))
    .sort((a, b) => a.blocked.length - b.blocked.length || b.hearts - a.hearts || a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot))
    .slice(0, limit);
}

// Ranked plan cards: 1F, 2F entering after 20:00, 2F entering before 20:00 (early bird).
// Most voters first, then the lower per-person share. Floors nobody chose are left out.
export function rankPlans(people, menu, cfg, limit = 3) {
  const cands = [
    plan("2", people, menu, { ...cfg, early: false }),
    plan("2", people, menu, { ...cfg, early: true }),
    plan("1", people, menu, { ...cfg, early: false }),
  ].filter(Boolean);
  return cands.sort((a, b) => b.n - a.n || a.perPerson - b.perPerson).slice(0, limit);
}

export function roomFee(floor, n) {
  if (floor === "2") return n <= 5 ? 1200 : n <= 10 ? 1700 : n <= 15 ? 2200 : 3500; // 3500 = VIP, 2020 official page
  return 0; // 1F is a dance hall: no room fee
}

// cfg: { hours, early, hostess } — hostess = number of hostess units (2F: 鐘, 1F: 10 min)
export function plan(floor, people, menu, cfg) {
  const voters = people.filter((p) => p.floor === floor || p.floor === "any");
  const n = voters.length;
  if (!n) return null;
  const cap = median(voters.map((p) => p.budget).filter((b) => b > 0));
  const early = floor === "2" && !!cfg.early;
  const hours = floor === "1" ? 0 : early ? 1 : Math.min(Math.max(cfg.hours || 3, 1), CAP_HOURS);
  const room = withFee(roomFee(floor, n) * hours);
  const head = withFee(200 * n);
  // 1F requires ordering one hostess (site note, index.html), so at least 1 unit is always counted there.
  const units = floor === "1" ? Math.max(1, cfg.hostess || 0) : cfg.hostess || 0;
  const hostess = withFee((floor === "2" ? 1800 : 260) * units);
  const creditable = floor === "2"; // 2F head fee offsets food and drink; 1F does not

  const votes = {};
  voters.forEach((p) => (p.dishes || []).forEach((id) => (votes[id] = (votes[id] || 0) + 1)));
  const priced = menu
    .filter((m) => m.floor === floor || m.floor === "all") // food is shared, drinks are per floor
    .map((m) => ({ ...m, votes: votes[m.id] || 0, line: withFee(m.price * (early && m.kind === "food" ? 0.5 : 1)) }));
  const spend = (sum) => (creditable ? Math.max(head, sum) : head + sum);
  const total = (sum) => room + hostess + spend(sum);

  const picked = [];
  let sum = 0;
  const budget = cap == null ? null : cap * n;
  priced
    .filter((m) => m.votes > 0)
    .sort((a, b) => b.votes - a.votes || a.line - b.line || a.id.localeCompare(b.id))
    .forEach((m) => {
      if (budget != null && total(sum + m.line) <= budget) {
        picked.push(m);
        sum += m.line;
      }
    });
  const skipped = priced.filter((m) => m.votes > 0 && !picked.includes(m));
  const grand = total(sum);
  // Shown as a minus line so room + head + hostess + items - credit == total on screen.
  const credit = creditable ? Math.min(head, sum) : 0;
  return {
    floor, n, cap, hours, early, room, head, hostess, creditable, credit,
    picked, skipped, itemsSum: sum, total: grand,
    perPerson: Math.ceil(grand / n), // round up so the share is never understated
    fixedOnly: total(0), // cost with no food at all
    overBudget: budget != null && total(0) > budget,
  };
}
