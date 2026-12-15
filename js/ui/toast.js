export function toast(msg, kind = "info", ms = 2600) {
  if (typeof document === "undefined") return;
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  el.onclick = () => { el.classList.add("out"); setTimeout(() => el.remove(), 250); };
  root.appendChild(el);
  while (root.children.length > 2) root.firstChild.remove();
  setTimeout(() => {
    if (el.isConnected && !el.classList.contains("out")) {
      el.classList.add("out");
      setTimeout(() => el.remove(), 250);
    }
  }, ms);
}
