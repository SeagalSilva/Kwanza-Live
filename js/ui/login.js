import { loginWithGoogle } from "../systems/auth.js";
import { queuePendingLoginAdClick } from "../systems/rewards.js";
import { t } from "../i18n.js";
import { $ } from "../utils.js";
import { initLoginShowcase } from "./loginShowcase.js";
import { initLoginCityTour } from "./loginCityTour.js";

function fitLoginBannerSlot(slot) {
  if (!slot) return;
  if (slot.style?.display === "none") {
    slot.style.height = "";
    return;
  }
  const wrap = slot.closest?.(".ad-spot-body") || slot.closest?.(".login-banner-wrap") || slot.parentElement;
  const availW = Math.max(200, (wrap?.clientWidth || window.innerWidth - 40) - 10);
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

function fitLoginBanners() {
  fitLoginBannerSlot(document.getElementById("login-bauval-banner"));
  fitLoginBannerSlot(document.getElementById("ZerAds468"));
}

function openExternalAdTab(url) {
  try {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch (_) {
    return false;
  }
}

function resolveLoginBoxAdUrl(box, provider) {
  const directHref = box?.querySelector?.("a[href^='http']")?.href;
  if (directHref) return directHref;
  try {
    const frame = box?.querySelector?.("iframe");
    const frameHref = frame?.contentDocument?.querySelector?.("a[href^='http']")?.href;
    if (frameHref) return frameHref;
  } catch (_) {}
  if (provider === "zerads") {
    return "https://zerads.com/index.php?view=site&id=12580";
  }
  return "https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9";
}

function wireLoginAdBoxes() {
  const boxes = [...document.querySelectorAll(".login-banner-wrap .ad-spot-box")];
  const boundFrames = new WeakSet();
  let lastPressBox = null;
  let lastPressAt = 0;

  const markBoxClicked = (box, provider) => {
    queuePendingLoginAdClick(provider);
    box.classList.add("is-clicked");
    const actionLbl = box.querySelector(".ad-spot-action");
    if (actionLbl) actionLbl.textContent = t("captcha.adBoxClickedTag");
  };

  const bindFramesInBox = (box, provider) => {
    const frames = box.querySelectorAll("iframe");
    for (const frame of frames) {
      if (boundFrames.has(frame)) continue;
      boundFrames.add(frame);
      const attachInner = () => {
        try {
          const doc = frame.contentDocument;
          if (doc && typeof doc.addEventListener === "function") {
            const onInner = () => markBoxClicked(box, provider);
            doc.addEventListener("click", onInner, { capture: true, once: true });
            doc.addEventListener("pointerdown", onInner, { capture: true, once: true });
            doc.addEventListener("touchstart", onInner, { capture: true, once: true, passive: true });
          }
        } catch (_) {}
        try {
          const win = frame.contentWindow;
          if (win && typeof win.addEventListener === "function") {
            win.addEventListener("blur", () => {
              if (lastPressBox === box && Date.now() - lastPressAt < 4000) {
                markBoxClicked(box, provider);
              }
            });
          }
        } catch (_) {}
      };
      frame.addEventListener("load", attachInner);
      attachInner();
    }
  };

  for (const box of boxes) {
    const provider = box.dataset?.adProvider || "bauval";
    const activate = (targetEl = null) => {
      const clickedAnchor = targetEl && typeof targetEl.closest === "function" ? targetEl.closest("a[href]") : null;
      if (!clickedAnchor) {
        openExternalAdTab(resolveLoginBoxAdUrl(box, provider));
      }
      markBoxClicked(box, provider);
    };
    const notePress = () => {
      lastPressBox = box;
      lastPressAt = Date.now();
    };
    box.addEventListener("pointerdown", notePress);
    box.addEventListener("touchstart", notePress, { passive: true });
    box.addEventListener("click", (e) => {
      if (e.target && e.target.tagName !== "IFRAME") {
        activate(e.target);
      }
    });
    box.addEventListener("keydown", (e) => {
      if (e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        activate(null);
      }
    });
    bindFramesInBox(box, provider);
  }

  const refreshFrames = () => {
    for (const box of boxes) {
      bindFramesInBox(box, box.dataset?.adProvider || "bauval");
    }
  };

  window.addEventListener("blur", () => {
    const screenLogin = document.getElementById("screen-login");
    if (screenLogin && !screenLogin.classList.contains("active")) return;
    const active = document.activeElement;
    for (const box of boxes) {
      const provider = box.dataset?.adProvider || "bauval";
      const focusedInside = Boolean(active && box.contains(active) && active.tagName === "IFRAME");
      const pressedRecently = lastPressBox === box && lastPressAt > 0 && Date.now() - lastPressAt < 4000;
      if (focusedInside || pressedRecently) {
        markBoxClicked(box, provider);
        if (pressedRecently) {
          lastPressBox = null;
          lastPressAt = 0;
        }
        break;
      }
    }
  });

  return refreshFrames;
}

export function initLogin() {
  const btn = $("#btn-google");
  const msg = $("#login-msg");

  initLoginShowcase();
  initLoginCityTour();
  const refreshLoginFrames = wireLoginAdBoxes();
  const slots = [
    document.getElementById("login-bauval-banner"),
    document.getElementById("ZerAds468")
  ].filter(Boolean);
  if (slots.length > 0 && typeof MutationObserver === "function") {
    const mo = new MutationObserver(() => {
      fitLoginBanners();
      refreshLoginFrames();
    });
    for (const slot of slots) {
      mo.observe(slot, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    }
    window.addEventListener("resize", fitLoginBanners, { passive: true });
    fitLoginBanners();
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
}

