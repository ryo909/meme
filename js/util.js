export function clamp01(x) {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

export function weightClass(w) {
  if (w >= 0.75) return "w-4";
  if (w >= 0.60) return "w-3";
  if (w >= 0.45) return "w-2";
  return "w-1";
}

export function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
