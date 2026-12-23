// Share image card: one Top-5 slot + one Top-5 plan drawn onto a canvas, then copied / downloaded / shared.
// cardModel is pure (tested); drawCard needs a canvas. Fonts and colours mirror style.css; the CSP forbids
// web fonts, so like the page this uses the same installed-font stack.
export const W = 1080;
export const FONT = '"Zen Maru Gothic", "M PLUS Rounded 1c", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';
export const FONT_NUM = 'Fredoka, Quicksand, "Zen Maru Gothic", "Noto Sans TC", system-ui, sans-serif';
// Canvas cannot use CSS variables, so drawCard reads them from :root at draw time; the fallback only covers
// a missing variable (and is pinned to style.css by a test so the two cannot drift).
const VARS = { bg: "--bg-page", card: "--bg-card", border: "--blue-border", text: "--text-main", muted: "--text-muted", deep: "--blue-deep", chip: "--bg-soft", chipLine: "--blue-border", total: "--bg-soft", rule: "--blue-light", pink: "--pink-ink", pinkBg: "--pink-soft", okBg: "--success-soft", ok: "--success", missBg: "--bg-soft", miss: "--blue-strong", gradFrom: "--blue-main", gradTo: "--blue-deep" };
export const PALETTE_FALLBACK = { bg: "#f2f8ff", card: "#fff", border: "#b8daff", text: "#435b78", muted: "#7a94b2", deep: "#5b9ce6", chip: "#ebf4ff", chipLine: "#b8daff", total: "#ebf4ff", rule: "#d9ebff", pink: "#b0517f", pinkBg: "#ffebf2", okBg: "#e6f8f1", ok: "#3f8f73", missBg: "#ebf4ff", miss: "#3a78c8", gradFrom: "#8ec5ff", gradTo: "#5b9ce6" };
export const PALETTE_VARS = VARS;
const readPalette = () => {
  if (typeof document === "undefined") return PALETTE_FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(Object.entries(VARS).map(([k, v]) => [k, cs.getPropertyValue(v).trim() || PALETTE_FALLBACK[k]]));
};
let C = PALETTE_FALLBACK;

// slot: { text, lostHeads, total, canNicks:[string], nicks:[string] (blocked), notEarly:[string] }  plan: a topPlans item
// opts: { showNicks, menu: "brief"|"full", floorName, earlyLabel, noonLabel, statusText }
export const BRIEF_MAX = 8;
export const cardModel = (slot, plan, opts) => {
  const cats = [...new Set(plan.items.map((m) => m.cat || "其他"))];
  const groups = cats.map((c) => ({ cat: c, names: plan.items.filter((m) => (m.cat || "其他") === c).map((m) => m.name + (plan.early && m.kind === "food" ? " ½" : "")) }));
  const flat = groups.flatMap((g) => g.names);
  const brief = opts.menu !== "full" && flat.length > BRIEF_MAX;
  const can = slot.total - slot.lostHeads;
  const rows = [[`包廂／座位（計 ${plan.hours} 小時）`, plan.roomRaw], ["人頭費", plan.headRaw]];
  if (plan.hostessRaw) rows.push(["公關", plan.hostessRaw]);
  rows.push(["餐點", plan.foodRaw], ["酒水", plan.drinkRaw], ["服務費 10%", plan.fee]);
  if (plan.credit) rows.push(["人頭費抵餐飲", -plan.credit]);
  return {
    when: slot.text,
    attend: slot.lostHeads ? `${can}／${slot.total} 人可` : "全員可",
    all: !slot.lostHeads,
    canNicks: opts.showNicks && slot.canNicks?.length ? `可：${slot.canNicks.join("、")}` : "",
    nicks: opts.showNicks && slot.nicks.length ? `不行：${slot.nicks.join("、")}` : "",
    late: opts.showNicks && slot.notEarly.length ? `20:00 前未到：${slot.notEarly.join("、")}` : "",
    head: `${opts.floorName} • ${plan.early ? opts.earlyLabel : plan.noon ? opts.noonLabel : "原價"}`,
    status: opts.statusText || "",
    label: plan.label,
    brief, more: brief ? flat.length - BRIEF_MAX : 0,
    groups: brief ? [{ cat: `精選 ${BRIEF_MAX} 道`, names: flat.slice(0, BRIEF_MAX) }] : groups, rows, total: plan.total, perPerson: plan.perPerson,
  };
};

const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
const font = (g, size, weight = 400, num = false) => { g.font = `${weight} ${size}px ${num ? FONT_NUM : FONT}`; };

// Draw in two passes (measure, then paint) so the height fits the dish list.
export const drawCard = (canvas, m) => {
  C = readPalette();
  const g = canvas.getContext("2d");
  const PAD = 56, IN = W - PAD * 2;
  const wrap = (text, size, weight, maxW) => {
    font(g, size, weight);
    const out = []; let line = "";
    for (const ch of text) { if (g.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch; }
    return line ? [...out, line] : out;
  };
  const layoutChips = (names, x0, maxW) => {
    font(g, 26, 500);
    const pos = []; let x = 0, y = 0;
    for (const n of names) {
      const w = g.measureText(n).width + 36;
      if (x && x + w > maxW) { x = 0; y += 50; }
      pos.push({ n, x: x0 + x, y, w }); x += w + 10;
    }
    return { pos, h: y + 42 };
  };
  const steps = [];
  let y = PAD + 24;
  const add = (h, paint) => { const top = y; steps.push((o) => paint(top + o)); y += h; };
  const text = (s, size, weight, color, x = PAD + 30, num = false) => (top) => { font(g, size, weight, num); g.fillStyle = color; g.textBaseline = "alphabetic"; g.fillText(s, x, top + size); };
  const inW = IN - 60;

  add(40, text("聚餐日期＋方案", 26, 700, C.deep));
  const whenLines = wrap(m.when, 44, 900, inW);
  whenLines.forEach((s) => add(58, text(s, 44, 900, C.text)));
  add(56, (t) => {
    font(g, 26, 700);
    const w = g.measureText(m.attend).width + 40;
    g.fillStyle = m.all ? C.okBg : C.missBg; rr(g, PAD + 30, t + 4, w, 40, 20); g.fill();
    g.fillStyle = m.all ? C.ok : C.miss; g.textBaseline = "middle"; g.fillText(m.attend, PAD + 50, t + 25);
  });
  for (const s of [m.canNicks, m.nicks, m.late].filter(Boolean)) wrap(s, 24, 400, inW).forEach((l) => add(34, text(l, 24, 400, C.muted)));
  add(20, () => {});
  add(14, (t) => { g.strokeStyle = C.border; g.setLineDash([8, 6]); g.lineWidth = 2; g.beginPath(); g.moveTo(PAD + 30, t); g.lineTo(W - PAD - 30, t); g.stroke(); g.setLineDash([]); });
  add(24, () => {});
  add(52, (t) => {
    font(g, 28, 700);
    const w = g.measureText(m.head).width + 44;
    const grd = g.createLinearGradient(PAD + 30, 0, PAD + 30 + w, 0); grd.addColorStop(0, C.gradFrom); grd.addColorStop(1, C.gradTo);
    g.fillStyle = grd; rr(g, PAD + 30, t, w, 44, 22); g.fill();
    g.fillStyle = C.card; g.textBaseline = "middle"; g.fillText(m.head, PAD + 52, t + 23);
    if (m.status) {
      font(g, 24, 600);
      const sw = g.measureText(m.status).width + 36;
      g.fillStyle = C.missBg; rr(g, PAD + 30 + w + 14, t, sw, 44, 22); g.fill();
      g.fillStyle = C.miss; g.textBaseline = "middle"; g.fillText(m.status, PAD + 30 + w + 32, t + 23);
    }
  });
  wrap(m.label, 24, 400, inW).forEach((l) => add(34, text(l, 24, 400, C.muted)));
  add(10, () => {});
  for (const grp of m.groups) {
    add(34, text(grp.cat, 24, 700, C.muted));
    const { pos, h } = layoutChips(grp.names, PAD + 30, inW);
    add(h + 14, (t) => pos.forEach((c) => {
      g.fillStyle = C.chip; rr(g, c.x, t + c.y, c.w, 42, 21); g.fill();
      g.strokeStyle = C.chipLine; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = C.text; font(g, 26, 500); g.textBaseline = "middle"; g.fillText(c.n, c.x + 18, t + c.y + 22);
    }));
  }
  if (m.more) add(52, (t) => {
    font(g, 26, 700);
    const label = `+${m.more} 道餐點`, w = g.measureText(label).width + 36;
    g.fillStyle = C.pinkBg; rr(g, PAD + 30, t + 4, w, 42, 21); g.fill();
    g.fillStyle = C.pink; g.textBaseline = "middle"; g.fillText(label, PAD + 48, t + 26);
  });
  if (!m.groups.length) add(44, text("只有固定費用", 26, 400, C.muted));
  add(12, () => {});
  for (const [label, n] of m.rows) {
    add(46, (t) => {
      const credit = n < 0;
      font(g, 26, credit ? 700 : 400); g.fillStyle = credit ? C.pink : C.text; g.textBaseline = "middle";
      g.fillText(label, PAD + 30, t + 22);
      font(g, 28, 600, true); g.textAlign = "right"; g.fillText(String(n < 0 ? "−" + -n : n), W - PAD - 30, t + 22); g.textAlign = "left";
      g.strokeStyle = C.rule; g.lineWidth = 1.5; g.setLineDash([6, 5]); g.beginPath(); g.moveTo(PAD + 30, t + 45); g.lineTo(W - PAD - 30, t + 45); g.stroke(); g.setLineDash([]);
    });
  }
  add(84, (t) => {
    g.fillStyle = C.total; rr(g, PAD + 30, t + 14, inW, 66, 20); g.fill();
    g.textBaseline = "middle";
    font(g, 26, 400); g.fillStyle = C.text; g.fillText("合計", PAD + 56, t + 48);
    font(g, 38, 900, true); g.fillStyle = C.deep; g.fillText(String(m.total), PAD + 116, t + 47);
    font(g, 26, 400); g.fillStyle = C.text; g.fillText("每人", PAD + 400, t + 48);
    font(g, 38, 900, true); g.fillStyle = C.deep; g.fillText(String(m.perPerson), PAD + 460, t + 47);
  });
  add(40, (t) => { font(g, 22, 400); g.fillStyle = C.muted; g.textBaseline = "alphabetic"; g.fillText("價格以現場為準。", PAD + 30, t + 22); });

  const H = Math.ceil(y + PAD);
  canvas.width = W; canvas.height = H; // resizing resets the context state
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = C.card; rr(g, PAD, PAD - 20, IN, H - PAD * 2 + 40, 36); g.fill();
  g.strokeStyle = C.border; g.lineWidth = 3; g.stroke();
  steps.forEach((s) => s(0));
  return { width: W, height: H };
};

const toBlob = (canvas) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("toBlob"))), "image/png"));

export async function renderBlob(model) {
  const canvas = document.createElement("canvas");
  drawCard(canvas, model);
  return toBlob(canvas);
}
export const fileName = (m) => `聚餐圖卡-${m.when.replace(/[／/:：\s（）]/g, "").slice(0, 16) || "card"}.png`;

export async function copyImage(blob) {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const canCopy = () => !!(navigator.clipboard && window.ClipboardItem);
export const canShareFile = (blob, name) => { try { return !!navigator.canShare?.({ files: [new File([blob], name, { type: "image/png" })] }); } catch { return false; } };
export const shareFile = (blob, name) => navigator.share({ files: [new File([blob], name, { type: "image/png" })] });

// UI glue shared by both sites: picks live here so a re-render of the page keeps them.
const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function createShare({ STATUS, FLOOR_NAME, EARLY_LABEL, NOON_LABEL }) {
  const s = { ctx: { slots: [], plans: [] }, share: { slot: 0, plan: 0, nicks: false, menu: "brief" } };
  const model = () => {
    const p = s.ctx.plans[s.share.plan], sl = s.ctx.slots[s.share.slot];
    if (!p || !sl) return null;
    const st = STATUS[p.status] || STATUS.none;
    return cardModel(sl, p, { showNicks: s.share.nicks, menu: s.share.menu, floorName: FLOOR_NAME[p.floor], earlyLabel: EARLY_LABEL, noonLabel: NOON_LABEL, statusText: st[1] + (p.over && p.status !== "ok" ? ` +$${p.over}` : "") });
  };
  s.paint = () => {
    const cv = document.getElementById("scPreview"), m = model();
    if (cv && m) drawCard(cv, m);
  };
  s.setMenu = (mode) => {
    s.share.menu = mode === "full" ? "full" : "brief";
    document.querySelectorAll("[data-sc-menu]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scMenu === s.share.menu)));
    s.paint();
  };
  s.action = async (act) => {
    const msg = document.getElementById("scMsg"), m = model();
    if (!m) return;
    const say = (t) => msg && (msg.textContent = t);
    try {
      const blob = await renderBlob(m), name = fileName(m);
      if (act === "copy") { await copyImage(blob); say("已複製圖片，可直接貼上。"); }
      else if (act === "share") { if (canShareFile(blob, name)) await shareFile(blob, name); else { download(blob, name); say("此裝置不支援直接分享，已改為下載。"); } }
      else { download(blob, name); say("已下載圖片。"); }
    } catch (e) { if (e?.name !== "AbortError") say("無法完成，請改用「下載圖片」。"); }
  };
  s.box = ({ slots5, plans5, example, when, heads, named, validNick, total }) => {
    // The picks live in module state so the 3-second re-render keeps them.
    const rawWho = (nick) => nick + (heads(named.find((p) => p.nick === nick) || {}) > 1 ? `＋${heads(named.find((p) => p.nick === nick)) - 1}` : "");
    s.ctx = {
      slots: slots5.map((x) => ({ text: when(x), lostHeads: x.lostHeads, total, canNicks: named.filter((p) => validNick(p.nick) && !x.blocked.includes(p.nick)).map((p) => rawWho(p.nick)), nicks: x.blocked.filter(validNick).map(rawWho), notEarly: x.notEarly.filter(validNick).map(rawWho) })),
      plans: example ? [] : plans5,
    };
    s.share.slot = Math.min(s.share.slot, Math.max(0, s.ctx.slots.length - 1));
    s.share.plan = Math.min(s.share.plan, Math.max(0, s.ctx.plans.length - 1));
    const opt = (list, cur, label) => list.map((x, i) => `<option value="${i}"${i === cur ? " selected" : ""}>${escHtml(label(x, i))}</option>`).join("");
    return s.ctx.slots.length && s.ctx.plans.length
      ? `<h3>分享圖卡</h3>
      <div class="sc-box">
        <label>日期時段 <select data-sc="slot">${opt(s.ctx.slots, s.share.slot, (x, i) => `${i + 1}. ${x.text}`)}</select></label>
        <label>方案 <select data-sc="plan">${opt(s.ctx.plans, s.share.plan, (p, i) => `${i + 1}. ${FLOOR_NAME[p.floor]}・合計 ${p.total}`)}</select></label>
        <label class="sc-check"><input type="checkbox" data-sc="nicks"${s.share.nicks ? " checked" : ""}> 圖卡顯示暱稱（預設不顯示）</label>
        <div class="seg" role="group" aria-label="圖卡菜單"><button type="button" class="chip" data-sc-menu="brief" aria-pressed="${s.share.menu !== "full"}">精簡菜單</button><button type="button" class="chip" data-sc-menu="full" aria-pressed="${s.share.menu === "full"}">完整菜單</button></div>
        <div class="chips sc-actions"><button type="button" class="chip" data-sc-act="copy"${canCopy() ? "" : " disabled"}>複製圖片</button><button type="button" class="chip" data-sc-act="download">下載圖片</button>${navigator.share ? '<button type="button" class="chip" data-sc-act="share">分享</button>' : ""}</div>
        <p class="note-grey" id="scMsg"></p>
        <canvas id="scPreview" class="sc-preview" aria-label="分享圖卡預覽"></canvas>
      </div>`
      : "";
  };
  return s;
}
