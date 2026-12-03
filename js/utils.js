export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Deterministic pseudo-random number in [0,1) for a tile coordinate. */
export function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Stable colour from a string (used to tag crop owners). */
export function colorFromString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 70% 55%)`;
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}

export const isTouch =
  (typeof window !== "undefined") &&
  (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window);

export function debounce(fn, ms) {
  let id;
  return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); };
}

export function getLoginBannerMaxHeight(viewportWidth = 1024, viewportHeight = 768) {
  const w = Math.max(200, Number(viewportWidth) || 1024);
  const h = Math.max(200, Number(viewportHeight) || 768);
  if (h <= 540) return 50;
  if (h <= 740 || w <= 480) return 62;
  if (w >= 900 && h >= 700) return 90;
  return Math.min(84, Math.max(46, Math.round(h * 0.115)));
}

export function computeResponsiveBannerFit(naturalWidth, naturalHeight, availWidth, viewportWidth = 1024, viewportHeight = 768) {
  const maxHeight = getLoginBannerMaxHeight(viewportWidth, viewportHeight);
  const nw = Number(naturalWidth) || 0;
  const nh = Number(naturalHeight) || 0;
  const aw = Math.max(120, Number(availWidth) || 320);
  if (nw <= 0 || nh <= 0) {
    return { scale: 1, width: 0, height: 0, maxHeight };
  }
  const scale = Math.min(1, aw / nw, maxHeight / nh);
  return {
    scale,
    width: Math.max(1, Math.round(nw * scale)),
    height: Math.max(1, Math.round(nh * scale)),
    maxHeight
  };
}

