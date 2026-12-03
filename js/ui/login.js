import { loginWithGoogle, loginAnonymously } from "../systems/auth.js";
import { t } from "../i18n.js";
import { $, computeResponsiveBannerFit } from "../utils.js";

function measureBannerElement(el) {
  const prevTransform = el.style.transform;
  const prevMaxWidth = el.style.maxWidth;
  el.style.transform = "";
  if (el.tagName !== "IMG") el.style.maxWidth = "none";

  const attrW = parseFloat(el.getAttribute?.("width") || "0") || 0;
  const attrH = parseFloat(el.getAttribute?.("height") || "0") || 0;
  const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
  const natW = el.tagName === "IMG"
    ? (el.naturalWidth || attrW || el.offsetWidth || rect?.width || 0)
    : (attrW || el.offsetWidth || el.scrollWidth || rect?.width || 0);
  const natH = el.tagName === "IMG"
    ? (el.naturalHeight || attrH || el.offsetHeight || rect?.height || 0)
    : (attrH || el.offsetHeight || el.scrollHeight || rect?.height || 0);

  el.style.transform = prevTransform;
  el.style.maxWidth = prevMaxWidth;
  return { natW, natH };
}

export function fitLoginBanner() {
  const unit = document.getElementById("adslab-banner-unit-o92dih8jw");
  if (!unit) return false;
  const wrap = unit.closest?.(".login-banner-wrap") || unit.parentElement;

  const visualChildren = [...(unit.children || [])].filter((el) => el.tagName !== "SCRIPT");
  if (!visualChildren.length) {
    unit.style.height = "";
    wrap?.classList?.remove("has-ad");
    return false;
  }

  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const availW = Math.max(120, (wrap?.clientWidth || unit.clientWidth || vw - 28) - 12);

  let applied = false;
  let maxScaledH = 0;

  for (const el of visualChildren) {
    const { natW, natH } = measureBannerElement(el);
    if (natW <= 0 || natH <= 0) continue;

    const fit = computeResponsiveBannerFit(natW, natH, availW, vw, vh);
    if (fit.scale < 0.999) {
      if (el.tagName !== "IMG") el.style.maxWidth = "none";
      el.style.transformOrigin = "center center";
      el.style.transform = `scale(${fit.scale.toFixed(4)})`;
      el.style.flexShrink = "0";
    } else {
      el.style.maxWidth = "100%";
      el.style.transformOrigin = "";
      el.style.transform = "";
    }
    if (fit.height > maxScaledH) maxScaledH = fit.height;
    applied = true;
  }

  if (applied && maxScaledH > 0) {
    unit.style.height = `${maxScaledH}px`;
    wrap?.classList?.add("has-ad");
  } else {
    unit.style.height = "";
    wrap?.classList?.remove("has-ad");
  }
  return applied;
}

export function initResponsiveLoginBanner() {
  const unit = document.getElementById("adslab-banner-unit-o92dih8jw");
  if (!unit) return () => {};

  let rafId = 0;
  const scheduleFit = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      fitLoginBanner();
    });
  };

  const attachLoadListeners = () => {
    for (const node of unit.querySelectorAll?.("img, iframe") || []) {
      if (!node.dataset.fitBound) {
        node.dataset.fitBound = "1";
        node.addEventListener("load", scheduleFit, { passive: true });
      }
    }
  };

  let mo = null;
  if (typeof MutationObserver === "function") {
    mo = new MutationObserver(() => {
      attachLoadListeners();
      scheduleFit();
    });
    mo.observe(unit, { childList: true, subtree: true });
  }

  let ro = null;
  const wrap = unit.closest?.(".login-banner-wrap") || unit.parentElement;
  if (typeof ResizeObserver === "function" && wrap) {
    ro = new ResizeObserver(scheduleFit);
    ro.observe(wrap);
  }

  window.addEventListener("resize", scheduleFit, { passive: true });
  attachLoadListeners();
  fitLoginBanner();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    mo?.disconnect();
    ro?.disconnect();
    window.removeEventListener("resize", scheduleFit);
  };
}

export function initLogin() {
  const btn = $("#btn-google");
  const guestBtn = $("#btn-guest");
  const msg = $("#login-msg");

  initResponsiveLoginBanner();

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

