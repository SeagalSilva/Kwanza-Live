import { loginWithGoogle, loginAnonymously } from "../systems/auth.js";
import { t } from "../i18n.js";
import { $ } from "../utils.js";

function fitLoginBauvalBanner() {
  const slot = document.getElementById("login-bauval-banner");
  if (!slot) return;
  const wrap = slot.closest?.(".login-banner-wrap") || slot.parentElement;
  const availW = Math.max(200, (wrap?.clientWidth || window.innerWidth - 28));
  const scale = Math.min(1, availW / 468);
  const visual = [...(slot.children || [])].filter((el) => el.tagName !== "SCRIPT");
  for (const el of visual) {
    if (scale < 0.999) {
      el.style.maxWidth = "none";
      el.style.transformOrigin = "center center";
      el.style.transform = `scale(${scale.toFixed(4)})`;
      el.style.flexShrink = "0";
    } else {
      el.style.maxWidth = "100%";
      el.style.transformOrigin = "";
      el.style.transform = "";
    }
  }
  slot.style.height = `${Math.round(60 * scale)}px`;
}

export function initLogin() {
  const btn = $("#btn-google");
  const guestBtn = $("#btn-guest");
  const msg = $("#login-msg");

  const slot = document.getElementById("login-bauval-banner");
  if (slot && typeof MutationObserver === "function") {
    const mo = new MutationObserver(() => fitLoginBauvalBanner());
    mo.observe(slot, { childList: true, subtree: true });
    window.addEventListener("resize", fitLoginBauvalBanner, { passive: true });
    fitLoginBauvalBanner();
  }

  btn.onclick = async () => {
    msg.textContent = "";
    btn.disabled = true;
    try {
      await loginWithGoogle();
    } catch (e) {
      const code = e.code || "";
      if (code === "auth/unauthorized-domain") msg.textContent = t("login.err.domain", { host: location.hostname });
      else if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") msg.textContent = "";
      else msg.textContent = t("login.err.generic", { msg: e.message || code });
    } finally {
      btn.disabled = false;
    }
  };

  if (guestBtn) {
    guestBtn.onclick = async () => {
      msg.textContent = "";
      guestBtn.disabled = true;
      try {
        await loginAnonymously();
      } catch (e) {
        msg.textContent = t("login.err.generic", { msg: e.message || e.code || e });
      } finally {
        guestBtn.disabled = false;
      }
    };
  }
}

