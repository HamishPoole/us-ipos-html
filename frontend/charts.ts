const $ = (s: string) => document.querySelector<HTMLInputElement>(s)!;
const NS = "http://www.w3.org/2000/svg";
const css = (v: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const pct = (v: number | null, d = 1) =>
  v == null
    ? "–"
    : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%";
const share = (v: number) => (v * 100).toFixed(0) + "%";
const fmtN = (v: number) => v.toLocaleString("en-US");
const esc = (s: unknown) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null;
};
function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, String(value));
  parent.appendChild(node);
  return node;
}
function niceTicks(lo: number, hi: number, n = 5) {
  const span = hi - lo,
    step0 = span / n,
    mag = 10 ** Math.floor(Math.log10(step0));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ||
    10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step)
    out.push(+v.toFixed(10));
  return out;
}
function tipFor(host: Element) {
  const t = document.createElement("div");
  t.className = "tip";
  host.appendChild(t);
  return {
    show(html: string, ev: PointerEvent) {
      t.innerHTML = html;
      const b = host.getBoundingClientRect();
      let l = ev.clientX - b.left + 12;
      if (l + t.offsetWidth > b.width) l -= t.offsetWidth + 24;
      t.style.left = l + "px";
      t.style.top = Math.max(0, ev.clientY - b.top - 10) + "px";
      t.style.opacity = "1";
    },
    hide() {
      t.style.opacity = "0";
    },
  };
}

const sw = (c: string) =>
  `<span class="sw" style="background:${css(c)}"></span>`;
export { $, css, pct, share, fmtN, esc, median, el, niceTicks, tipFor, sw };
