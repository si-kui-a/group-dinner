// Floating "jump to top / bottom" buttons. fabState is pure so it can be unit-tested.
export const EDGE = 120; // px from an edge within which that button hides

export function fabState(y, viewH, docH) {
  const max = Math.max(0, docH - viewH);
  return { top: max > EDGE && y > EDGE, bottom: max > EDGE && y < max - EDGE };
}

export function mountScrollFab(doc = document, win = window) {
  if (doc.getElementById("scrollFab")) return;
  const box = doc.createElement("div");
  box.id = "scrollFab";
  box.className = "scroll-fab";
  for (const [k, label, arrow] of [["top", "回到頂部", "↑"], ["bottom", "跳到底部", "↓"]]) {
    const b = doc.createElement("button");
    b.type = "button";
    b.dataset.fab = k;
    b.setAttribute("aria-label", label);
    b.textContent = arrow;
    box.appendChild(b);
  }
  doc.body.appendChild(box);
  const btn = (k) => box.querySelector('[data-fab="' + k + '"]');
  const sync = () => {
    const s = fabState(win.scrollY, win.innerHeight, doc.documentElement.scrollHeight);
    btn("top").hidden = !s.top;
    btn("bottom").hidden = !s.bottom;
  };
  box.addEventListener("click", (e) => {
    const k = e.target.closest("[data-fab]")?.dataset.fab;
    if (!k) return;
    const calm = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    win.scrollTo({ top: k === "top" ? 0 : doc.documentElement.scrollHeight, behavior: calm ? "auto" : "smooth" });
  });
  win.addEventListener("scroll", sync, { passive: true });
  win.addEventListener("resize", sync);
  // Page height changes when sections render, so re-check on the same 3 s cadence.
  win.setInterval(sync, 3000);
  sync();
}
