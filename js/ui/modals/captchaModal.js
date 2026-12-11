// Confirmation & Verification Modal — Explicit Action Confirmation, Risk Warnings, Direct Verification Links & 320x50 Banner
import { S } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { toast } from "../toast.js";
import { setExternalOverlayOpen, applyMacModalOrigin, closeModalWithMacAnimation } from "../modal.js";
import { reportRewardActivity } from "../../systems/rewards.js";

export const VERIFICATION_LINKS = [
  "https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9"
];

export const ZERADS_POP_URL = "https://zerads.com/ad/pop.php?ref=12580";

const CONFIRM_BANNER_SRCDOC = `<!doctype html>
<html>
<head><meta charset="utf-8"><base target="_blank"></head>
<body style="margin:0;padding:0;overflow:hidden;background:transparent;display:flex;justify-content:center;align-items:center;">
<div id="bauval-fallback" style="display:none;width:320px;height:50px;">
  <a href="https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;width:320px;height:50px;background:rgba(245,197,24,0.12);border:1px solid rgba(245,197,24,0.45);border-radius:6px;color:#ffd84d;font-family:Arial,sans-serif;font-size:13px;font-weight:700;text-decoration:none;">
    📢 Publicidade · Sponsor
  </a>
</div>
<script>
  atOptions = {
    'key' : '7d71851ca37050e528552a2e64f6620c',
    'format' : 'iframe',
    'height' : 50,
    'width' : 320,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bauval.org/22/7d71851ca37050e528552a2e64f6620c" onerror="var el=document.getElementById('bauval-fallback');if(el)el.style.display='block';"></script>
</body>
</html>`;

let activeCaptchaPromise = null;

export function extractFirstHttpLinkFromHtml(html) {
  if (typeof html !== "string" || !html) return "";
  const match = html.match(/href\s*=\s*["'](https?:\/\/[^"'\s>]+)["']/i);
  return match ? match[1] : "";
}

function openExternalVerificationTab(url) {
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

export function parseZerAdsPopResponse(resul) {
  if (typeof resul !== "string" || !resul.includes("script")) return null;
  let pageUrl = "";
  if (resul.includes('open("')) {
    pageUrl = (resul.split('open("')[1] || "").split('",')[0] || "";
  } else if (resul.includes("open('")) {
    pageUrl = (resul.split("open('")[1] || "").split("',")[0] || "";
  }
  pageUrl = String(pageUrl).trim();
  if (!/^https?:\/\//i.test(pageUrl)) return null;
  return {
    url: pageUrl,
    useBlank: resul.includes("_blank")
  };
}

export function openZerAdsPop(popConfig) {
  if (!popConfig || !popConfig.url) return false;
  try {
    let opened = null;
    if (typeof window !== "undefined" && typeof window.open === "function") {
      opened = popConfig.useBlank
        ? window.open(popConfig.url, "_blank")
        : window.open(popConfig.url, "Advertisment", "menubar, scrollbars, resizable, location");
    }
    if (opened) return true;
  } catch (_) {
    // Fallback below when popup windows are blocked
  }
  return openExternalVerificationTab(popConfig.url);
}

export function createZerAdsConfirmationPopSession() {
  let adClicked = 0;
  let resolvedConfig = null;
  let canceled = false;
  let pendingClickHandler = null;

  const prefetchPromise = typeof fetch === "function"
    ? fetch(ZERADS_POP_URL, { cache: "no-store" })
        .then((res) => res.text())
        .then((resul) => {
          resolvedConfig = parseZerAdsPopResponse(resul);
          return resolvedConfig;
        })
        .catch(() => null)
    : Promise.resolve(null);

  const detach = () => {
    if (pendingClickHandler && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("click", pendingClickHandler);
      pendingClickHandler = null;
    }
  };

  const triggerOnce = (cfg = resolvedConfig) => {
    if (canceled || adClicked !== 0 || !cfg) return false;
    adClicked = 1;
    detach();
    return openZerAdsPop(cfg);
  };

  return {
    triggerOnConfirm() {
      if (canceled || adClicked !== 0) return;
      if (resolvedConfig) {
        triggerOnce(resolvedConfig);
        return;
      }
      prefetchPromise.then((cfg) => {
        if (canceled || adClicked !== 0 || !cfg) return;
        if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
          pendingClickHandler = () => triggerOnce(cfg);
          document.addEventListener("click", pendingClickHandler, { once: true });
        }
      });
    },
    destroy() {
      canceled = true;
      detach();
    }
  };
}

const VERIF_COUNT_KEY_PREFIX = "kwanza_verif_count_v1_";
const memoryVerificationCounts = new Map();

function normalizeVerifUid(uid = S.uid) {
  return String(uid || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "guest";
}

export function getVerificationCount(uid = S.uid) {
  const cleanUid = normalizeVerifUid(uid);
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(`${VERIF_COUNT_KEY_PREFIX}${cleanUid}`);
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.floor(parsed);
      }
    }
  } catch (_) {
    // Ignore storage read failure
  }
  return memoryVerificationCounts.get(cleanUid) || 0;
}

export function incrementVerificationCount(uid = S.uid) {
  const cleanUid = normalizeVerifUid(uid);
  const next = getVerificationCount(cleanUid) + 1;
  memoryVerificationCounts.set(cleanUid, next);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(`${VERIF_COUNT_KEY_PREFIX}${cleanUid}`, String(next));
    }
  } catch (_) {
    // Ignore storage write failure
  }
  return next;
}

export function shouldRequireAdClickForVerification(uid = S.uid) {
  return false;
}

export function getVerificationAdOrder(uid = S.uid) {
  const completed = getVerificationCount(uid);
  return completed % 2 === 0 ? ["bauval", "zerads"] : ["zerads", "bauval"];
}

function canShowConfirmationAds() {
  try {
    const lastShown = Number(localStorage.getItem("kwanza_last_conf_ad_shown_at") || 0);
    return Date.now() - lastShown >= 2 * 60 * 1000;
  } catch (_) {
    return true;
  }
}

function markConfirmationAdsShown() {
  try {
    localStorage.setItem("kwanza_last_conf_ad_shown_at", String(Date.now()));
  } catch (_) {}
}

function canOpenConfirmationLink() {
  try {
    const lastOpened = Number(localStorage.getItem("kwanza_last_conf_link_opened_at") || 0);
    return Date.now() - lastOpened >= 2 * 60 * 1000;
  } catch (_) {
    return true;
  }
}

function recordAndOpenConfirmationAdLink() {
  if (!canOpenConfirmationLink()) return false;
  
  const now = Date.now();
  const tenMinsAgo = now - 10 * 60 * 1000;

  let alt = 0;
  try {
    alt = Number(localStorage.getItem("kwanza_conf_ad_alt") || 0) % 2;
  } catch (_) {}

  const getProviderHistory = (key) => {
    try {
      const arr = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(arr) ? arr.map(Number).filter(ts => ts > tenMinsAgo) : [];
    } catch (_) {
      return [];
    }
  };

  const setProviderHistory = (key, history) => {
    try {
      localStorage.setItem(key, JSON.stringify(history));
    } catch (_) {}
  };

  const adsterraHistory = getProviderHistory("kwanza_conf_links_adsterra");
  const zeradsHistory = getProviderHistory("kwanza_conf_links_zerads");

  let chosenProvider = alt === 0 ? "adsterra" : "zerads";
  if (chosenProvider === "adsterra" && adsterraHistory.length >= 10) {
    if (zeradsHistory.length < 10) chosenProvider = "zerads";
    else return false;
  } else if (chosenProvider === "zerads" && zeradsHistory.length >= 10) {
    if (adsterraHistory.length < 10) chosenProvider = "adsterra";
    else return false;
  }

  const url = chosenProvider === "adsterra" 
    ? (VERIFICATION_LINKS[0] || "https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9")
    : (ZERADS_POP_URL || "https://zerads.com/ad/pop.php?ref=12580");

  const opened = openExternalVerificationTab(url);
  if (opened) {
    try {
      localStorage.setItem("kwanza_last_conf_link_opened_at", String(now));
      localStorage.setItem("kwanza_conf_ad_alt", String((alt + 1) % 2));
      if (chosenProvider === "adsterra") {
        adsterraHistory.push(now);
        setProviderHistory("kwanza_conf_links_adsterra", adsterraHistory);
      } else {
        zeradsHistory.push(now);
        setProviderHistory("kwanza_conf_links_zerads", zeradsHistory);
      }
    } catch (_) {}
  }
  return opened;
}

/**
 * Prompts the player to explicitly confirm the action (plus optional risk notice),
 * shows both confirmation banners (Bauval 320x50 & ZerAds 468x60) in alternating order,
 * informs them that clicking verify opens external ad screens they can close.
 *
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {string} [options.confirmQuestion]
 * @param {string} [options.detailsText]
 * @param {string} [options.warningText]
 * @param {string} [options.confirmLabel]
 * @param {string} [options.confirmBtnLabel]
 * @returns {Promise<string|null>} Resolved verification token string, or null if canceled/failed
 */
export function requestCaptchaVerification(options = {}) {
  if (activeCaptchaPromise) return activeCaptchaPromise;

  const opts = options && typeof options === "object" ? options : {};
  const titleText = String(opts.title || t("captcha.title"));
  const confirmQuestion = String(opts.confirmQuestion || t("captcha.defaultQuestion"));
  const detailsText = opts.detailsText ? String(opts.detailsText) : "";
  const warningText = opts.warningText ? String(opts.warningText) : "";
  const confirmLabel = String(opts.confirmLabel || t("captcha.confirmCheckbox"));
  const confirmBtnLabel = String(opts.confirmBtnLabel || t("captcha.verifyBtn"));

  activeCaptchaPromise = new Promise((resolve) => {
    const uid = normalizeVerifUid(S.uid);
    const subId = `user_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const suppressAdsForTutorial = Boolean(S._tutorialActive);
    const showAdsForConf = suppressAdsForTutorial ? false : canShowConfirmationAds();
    if (showAdsForConf) {
      markConfirmationAdsShown();
    }
    const suppressAds = suppressAdsForTutorial || !showAdsForConf;
    const requireAdClick = false;
    const adOrder = getVerificationAdOrder(uid);

    let initError = "";

    const initPromise = fetch("/api/captcha/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub_id: subId })
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data?.token) {
          throw new Error(data?.error || "Erro ao preparar verificação");
        }
        return String(data.token).trim();
      })
      .catch((err) => {
        initError = err?.message || "Falha na rede ao preparar verificação";
        return null;
      });

    const zerAdsPopSession = suppressAds ? null : createZerAdsConfirmationPopSession();

    setExternalOverlayOpen(true);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.style.zIndex = "110";

    const warningHtml = warningText
      ? `
        <div id="captcha-warning-box" style="
          flex-shrink: 0;
          background: rgba(235, 87, 87, 0.14);
          border: 1.5px solid rgba(235, 87, 87, 0.65);
          border-radius: 10px;
          padding: 9px 11px;
          color: #ffd4d4;
          font-size: 12.2px;
          line-height: 1.42;
          font-weight: 600;
        ">${esc(warningText)}</div>`
      : "";

    const detailsHtml = detailsText
      ? `<div style="font-size: 11.5px; color: var(--mut); margin-top: 3px;">${esc(detailsText)}</div>`
      : "";

    const adClickCardHtml = requireAdClick
      ? `
        <div id="captcha-ad-click-card" style="
          flex-shrink: 0;
          background: rgba(245, 197, 24, 0.12);
          border: 1.5px solid rgba(245, 197, 24, 0.72);
          border-radius: 10px;
          padding: 9px 11px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        ">
          <div id="captcha-ad-click-title" style="font-size: 12.5px; font-weight: 700; color: #ffd84d; line-height: 1.35;">
            ${esc(t("captcha.adClickRequiredPrompt"))}
          </div>
          <div id="captcha-ad-click-status" style="font-size: 11.5px; font-weight: 600; color: #f4f7f4;">
            ${esc(t("captcha.adClickWaiting"))}
          </div>
        </div>
      `
      : "";

    const bauvalSlotHtml = `
      <iframe
        id="captcha-bauval-frame"
        title="Publicidade"
        width="320"
        height="50"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
        referrerpolicy="origin-when-cross-origin"
        style="width: 320px; height: 50px; min-height: 50px; max-width: 100%; border: 0; display: block; background: transparent; flex-shrink: 0;"
      ></iframe>
    `;

    const zerAdsSlotHtml = `
      <div
        id="ZerAds468-captcha"
        class="login-zerads-slot"
        style="display: flex; justify-content: center; align-items: center; width: 100%; max-width: 468px; min-height: 60px; flex-shrink: 0;"
      ></div>
    `;

    const orderedAdsHtml = adOrder
      .map((provider, idx) => {
        const slotHtml = provider === "zerads" ? zerAdsSlotHtml : bauvalSlotHtml;
        return `
          <div class="ad-spot-box ${idx === 1 ? "ad-spot-box--second" : ""} ${requireAdClick ? "is-required" : ""}" data-ad-provider="${esc(provider)}" tabindex="0">
            <div class="ad-spot-head">
              <span class="ad-spot-label">📢 ${esc(t("captcha.adBoxLabel"))}</span>
              <span class="ad-spot-action" data-ad-action-label>${esc(t("captcha.adBoxTapHint"))}</span>
            </div>
            <div class="ad-spot-body">
              ${slotHtml}
            </div>
          </div>
        `;
      })
      .join("");

    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="width: min(490px, 96vw); max-height: 94vh; border-top-color: #f5c518; display: flex; flex-direction: column;">
        <header>
          <h2 style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span>🛡️ ${esc(titleText)}</span>
            <span id="captcha-status-badge" style="font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgba(245, 197, 24, 0.18); color: var(--gold); font-weight: 700;">${esc(t("captcha.badgeWaiting"))}</span>
          </h2>
          <button class="x" id="captcha-close-btn" type="button">✕</button>
        </header>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 10px; padding-top: 10px; overflow-y: auto;">
          ${warningHtml}

          <div id="captcha-confirm-card" style="
            flex-shrink: 0;
            background: rgba(245, 197, 24, 0.08);
            border: 1.5px solid rgba(245, 197, 24, 0.42);
            border-radius: 10px;
            padding: 11px 12px;
            display: flex;
            flex-direction: column;
            gap: 8px;
          ">
            <div>
              <div style="font-size: 13.5px; font-weight: 700; color: #fff; line-height: 1.35;">${esc(confirmQuestion)}</div>
              ${detailsHtml}
            </div>
            <label for="captcha-confirm-checkbox" style="
              display: flex;
              align-items: flex-start;
              gap: 8px;
              cursor: pointer;
              font-size: 12.2px;
              color: #f4f7f4;
              font-weight: 600;
              line-height: 1.35;
              margin: 0;
              padding: 7px 9px;
              border-radius: 8px;
              background: rgba(0, 0, 0, 0.24);
              border: 1px solid rgba(255, 255, 255, 0.14);
            ">
              <input id="captcha-confirm-checkbox" type="checkbox" style="width: 16px; height: 16px; margin-top: 1px; accent-color: #f5c518; flex-shrink: 0; cursor: pointer;" />
              <span>${esc(confirmLabel)}</span>
            </label>
            <div id="captcha-confirm-hint" style="display: none; font-size: 11.5px; color: #ffd84d; font-weight: 700;"></div>
          </div>

          ${suppressAds ? "" : `
          <div id="captcha-links-notice" style="
            flex-shrink: 0;
            background: rgba(26, 46, 34, 0.65);
            border: 1px solid rgba(45, 75, 58, 0.9);
            border-radius: 10px;
            padding: 9px 11px;
            font-size: 12px;
            color: var(--mut);
            line-height: 1.42;
          ">
            ${esc(t("captcha.frameDesc"))}
          </div>

          ${adClickCardHtml}

          <div id="captcha-banner-wrap" class="ad-boxes-stack" data-ad-order="${esc(adOrder.join(","))}">
            ${orderedAdsHtml}
          </div>`}

          <div style="flex-shrink: 0; display: flex; gap: 8px; justify-content: flex-end; margin-top: 2px;">
            <button id="captcha-cancel-btn" class="btn alt" type="button" style="flex: 1; padding: 10px;">
              ${esc(t("captcha.cancelBtn"))}
            </button>
            <button id="captcha-confirm-btn" class="btn gold" type="button" style="flex: 1.3; padding: 10px;" ${!suppressAds ? "disabled" : ""}>
              ${esc(!suppressAds ? "Aguarde (15s)..." : confirmBtnLabel)}
            </button>
          </div>
        </div>
      </div>
    `;

    applyMacModalOrigin(backdrop.querySelector(".modal"));
    document.body.appendChild(backdrop);

    const bannerWrap = backdrop.querySelector("#captcha-banner-wrap");
    const bannerFrame = backdrop.querySelector("#captcha-bauval-frame");
    const zerAdsSlot = backdrop.querySelector("#ZerAds468-captcha");
    const adSpotBoxes = [...backdrop.querySelectorAll(".ad-spot-box")];
    const adClickCard = backdrop.querySelector("#captcha-ad-click-card");
    const adClickTitle = backdrop.querySelector("#captcha-ad-click-title");
    const adClickStatus = backdrop.querySelector("#captcha-ad-click-status");
    const confirmBtn = backdrop.querySelector("#captcha-confirm-btn");
    const badge = backdrop.querySelector("#captcha-status-badge");
    const confirmCheckbox = backdrop.querySelector("#captcha-confirm-checkbox");
    const confirmCard = backdrop.querySelector("#captcha-confirm-card");
    const confirmHint = backdrop.querySelector("#captcha-confirm-hint");

    let closed = false;
    let verifying = false;
    let waitSecondsLeft = suppressAds ? 0 : 15;
    let waitTimer = null;
    if (waitSecondsLeft > 0) {
      waitTimer = setInterval(() => {
        if (closed) {
          clearInterval(waitTimer);
          return;
        }
        waitSecondsLeft--;
        if (waitSecondsLeft > 0) {
          if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = `Aguarde (${waitSecondsLeft}s)...`;
          }
          if (badge) {
            badge.textContent = `Aguarde ${waitSecondsLeft}s`;
          }
        } else {
          clearInterval(waitTimer);
          if (confirmBtn && !verifying) {
            confirmBtn.disabled = !isConfirmed();
            confirmBtn.textContent = confirmBtnLabel;
          }
          if (badge) {
            badge.textContent = t("captcha.badgeWaiting");
          }
        }
      }, 1000);
    }
    let adClickedForVerify = !requireAdClick;
    let adClickReported = false;
    let suppressBlurAdClick = false;
    let pointerInAdWrap = false;
    let activeProviderHover = null;
    let lastAdInteractionAt = 0;
    let blurCheckTimer = null;
    let zerAdsResolvedHref = "";

    const resolveBoxAdUrl = (provider) => {
      if (provider === "zerads") {
        const directHref = zerAdsSlot?.querySelector?.("a[href^='http']")?.href;
        if (directHref) return directHref;
        try {
          const zFrame = zerAdsSlot?.querySelector?.("iframe");
          const frameHref = zFrame?.contentDocument?.querySelector?.("a[href^='http']")?.href;
          if (frameHref) return frameHref;
        } catch (_) {}
        if (zerAdsResolvedHref) return zerAdsResolvedHref;
        return "https://zerads.com/index.php?view=site&id=12580";
      }
      try {
        const bHref = bannerFrame?.contentDocument?.querySelector?.("a[href^='http']")?.href;
        if (bHref) return bHref;
      } catch (_) {}
      return VERIFICATION_LINKS[0] || "https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9";
    };

    const markAdClicked = (provider = null) => {
      if (closed) return;
      const targetProvider = provider || activeProviderHover;
      for (const box of adSpotBoxes) {
        box.classList.remove("is-required");
        if (!targetProvider || box.dataset.adProvider === targetProvider) {
          box.classList.add("is-clicked");
          const actionLbl = box.querySelector("[data-ad-action-label]");
          if (actionLbl) actionLbl.textContent = t("captcha.adBoxClickedTag");
        }
      }
      if (!adClickReported) {
        adClickReported = true;
        reportRewardActivity("ad_click", { source: targetProvider || "captcha" }).catch(() => {});
      }
      if (adClickedForVerify) return;
      adClickedForVerify = true;
      if (confirmBtn && !verifying) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = confirmBtnLabel;
      }
      if (adClickCard) {
        adClickCard.style.background = "rgba(89, 209, 122, 0.12)";
        adClickCard.style.borderColor = "rgba(89, 209, 122, 0.65)";
      }
      if (adClickTitle) {
        adClickTitle.style.color = "var(--ok)";
      }
      if (adClickStatus) {
        adClickStatus.textContent = t("captcha.adClickCompleted");
        adClickStatus.style.color = "var(--ok)";
      }
    };

    const noteAdInteraction = (provider = null, isPress = false) => {
      if (provider) activeProviderHover = provider;
      if (isPress) {
        pointerInAdWrap = true;
        lastAdInteractionAt = Date.now();
      }
    };

    const bindFrameClickDetection = (frameEl, provider = null) => {
      if (!frameEl) return;
      const attachInner = () => {
        if (closed) return;
        try {
          const doc = frameEl.contentDocument;
          if (doc && typeof doc.addEventListener === "function") {
            const onInnerClick = () => {
              if (!closed && !verifying && !suppressBlurAdClick) {
                markAdClicked(provider);
              }
            };
            doc.addEventListener("click", onInnerClick, { capture: true, once: true });
            doc.addEventListener("pointerdown", onInnerClick, { capture: true, once: true });
            doc.addEventListener("touchstart", onInnerClick, { capture: true, once: true, passive: true });
          }
        } catch (_) {
          // Cross-origin nested iframe
        }
        try {
          const win = frameEl.contentWindow;
          if (win && typeof win.addEventListener === "function") {
            win.addEventListener("blur", () => {
              if (!closed && !verifying && !suppressBlurAdClick && (pointerInAdWrap || (lastAdInteractionAt > 0 && Date.now() - lastAdInteractionAt < 4000))) {
                markAdClicked(provider);
              }
            });
          }
        } catch (_) {
          // Cross-origin access blocked
        }
      };
      frameEl.addEventListener("load", attachInner);
      attachInner();
    };

    const fitZerAdsSlot = () => {
      if (!zerAdsSlot || closed) return;
      const hostBox = zerAdsSlot.closest?.(".ad-spot-body") || bannerWrap;
      const availW = Math.max(200, (hostBox?.clientWidth || window.innerWidth - 48) - 12);
      const scale = Math.min(1, availW / 468);
      for (const child of zerAdsSlot.children || []) {
        if (child.tagName === "SCRIPT") continue;
        if (scale < 0.999) {
          child.style.maxWidth = "none";
          child.style.transformOrigin = "center center";
          child.style.transform = `scale(${scale.toFixed(4)})`;
          child.style.flexShrink = "0";
        } else {
          child.style.maxWidth = "100%";
          child.style.transformOrigin = "";
          child.style.transform = "";
        }
      }
      const scaledHeight = Math.round(60 * scale);
      zerAdsSlot.style.height = `${scaledHeight}px`;
      zerAdsSlot.style.minHeight = `${scaledHeight}px`;
    };

    const renderZerAdsFallbackLink = () => {
      if (!zerAdsSlot || closed) return;
      zerAdsSlot.style.display = "flex";
      zerAdsSlot.innerHTML = "<a href='https://zerads.com/index.php?view=site&id=12580' target='_blank' rel='noopener noreferrer' style='display:block;width:468px;max-width:100%;text-decoration:none;'><div style='width: 468px; max-width: 100%; height: 60px; background-color: rgba(200, 200, 200, 0.12); position: relative; margin: 0 auto; border-radius: 6px;'><div style='position: absolute; color: #bbb; font-size: 24px; top: 24%; left: 0; right: 0; text-align: center; font-family: Arial;'><i>Advertise Here · ZerAds</i></div></div></a>";
      fitZerAdsSlot();
    };

    if (!suppressAds) {
      // Show clickable ZerAds slot immediately while live ad creative loads
      renderZerAdsFallbackLink();

      fetch("https://zerads.com/ad/ad.php?ref=12580&width=468")
        .then((response) => response.text())
        .then((data) => {
          if (closed || !zerAdsSlot) return;
          const cleanRaw = typeof data === "string" ? data.trim() : "";
          zerAdsSlot.style.display = "flex";
          if (cleanRaw.length > 0 && cleanRaw.includes("*BLANK*") === false) {
            const clean = cleanRaw.replace('<meta http-equiv="refresh" content="280">', "");
            zerAdsResolvedHref = extractFirstHttpLinkFromHtml(clean);
            zerAdsSlot.innerHTML = "<iframe style='border:none;display:block;' width='468' height='60'></iframe>";
            const iframe = zerAdsSlot.querySelector("iframe");
            if (iframe) {
              iframe.srcdoc = clean;
              bindFrameClickDetection(iframe, "zerads");
            }
            fitZerAdsSlot();
          } else {
            zerAdsResolvedHref = "";
            renderZerAdsFallbackLink();
          }
        })
        .catch(() => {
          zerAdsResolvedHref = "";
          renderZerAdsFallbackLink();
        });

      window.addEventListener("resize", fitZerAdsSlot, { passive: true });

      if (bannerFrame) {
        bannerFrame.srcdoc = CONFIRM_BANNER_SRCDOC;
        bindFrameClickDetection(bannerFrame, "bauval");
      }
    }

    if (zerAdsSlot) {
      zerAdsSlot.addEventListener("pointerdown", () => noteAdInteraction("zerads", true));
      zerAdsSlot.addEventListener("touchstart", () => noteAdInteraction("zerads", true), { passive: true });
    }

    const openSurroundAd = (boxProvider, targetEl = null) => {
      if (closed) return;
      noteAdInteraction(boxProvider, true);
      const clickedAnchor = targetEl && typeof targetEl.closest === "function" ? targetEl.closest("a[href]") : null;
      if (!clickedAnchor) {
        openExternalVerificationTab(resolveBoxAdUrl(boxProvider));
      }
      markAdClicked(boxProvider);
    };

    for (const box of adSpotBoxes) {
      const boxProvider = box.dataset.adProvider || null;
      box.addEventListener("pointerenter", () => noteAdInteraction(boxProvider, false));
      box.addEventListener("pointerdown", () => noteAdInteraction(boxProvider, true));
      box.addEventListener("touchstart", () => noteAdInteraction(boxProvider, true), { passive: true });
      box.addEventListener("click", (e) => {
        if (e.target && e.target.tagName !== "IFRAME") {
          openSurroundAd(boxProvider, e.target);
        }
      });
      box.addEventListener("keydown", (e) => {
        if (e.code === "Enter" || e.code === "Space") {
          e.preventDefault();
          openSurroundAd(boxProvider, null);
        }
      });
      box.addEventListener("pointerleave", () => {
        pointerInAdWrap = false;
      });
    }

    const checkIframeAdFocusOrBlur = () => {
      if (closed || verifying || suppressBlurAdClick) return;
      const active = document.activeElement;
      const focusedBox = bannerWrap && active ? active.closest?.(".ad-spot-box") : null;
      const focusedAdIframe = Boolean(
        bannerWrap &&
        active &&
        bannerWrap.contains(active) &&
        active.tagName === "IFRAME"
      );
      if (focusedAdIframe || (lastAdInteractionAt > 0 && Date.now() - lastAdInteractionAt < 4000)) {
        markAdClicked(focusedBox?.dataset?.adProvider || activeProviderHover);
      }
    };

    const onWindowBlur = () => {
      if (closed) return;
      checkIframeAdFocusOrBlur();
      if (blurCheckTimer) clearTimeout(blurCheckTimer);
      blurCheckTimer = setTimeout(checkIframeAdFocusOrBlur, 40);
    };

    const onVisibilityChange = () => {
      if (closed) return;
      if (document.visibilityState === "hidden") {
        checkIframeAdFocusOrBlur();
      }
    };

    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);

    const isConfirmed = () => Boolean(confirmCheckbox && confirmCheckbox.checked);

    const highlightConfirmationNeeded = (msg) => {
      if (confirmCard) {
        confirmCard.style.borderColor = "#f5c518";
        confirmCard.style.background = "rgba(245, 197, 24, 0.16)";
      }
      if (confirmHint) {
        confirmHint.textContent = msg;
        confirmHint.style.display = "block";
      }
    };

    const onKeyDown = (e) => {
      if (e.code === "Escape") {
        e.stopPropagation();
        cleanup(null);
      }
    };

    const cleanup = (result) => {
      if (closed) return;
      closed = true;
      if (waitTimer) {
        clearInterval(waitTimer);
        waitTimer = null;
      }
      if (blurCheckTimer) {
        clearTimeout(blurCheckTimer);
        blurCheckTimer = null;
      }
      if (!result && zerAdsPopSession) {
        zerAdsPopSession.destroy();
      }
      window.removeEventListener("resize", fitZerAdsSlot);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown, true);
      closeModalWithMacAnimation(backdrop, { immediate: false });
      setExternalOverlayOpen(false);
      activeCaptchaPromise = null;
      resolve(result);
    };

    const handleVerifyClick = async () => {
      if (closed || verifying) return false;

      if (waitSecondsLeft > 0) {
        toast(`Aguarde ${waitSecondsLeft}s para poder confirmar.`, "bad");
        return false;
      }

      if (!isConfirmed()) {
        highlightConfirmationNeeded(t("captcha.mustConfirm"));
        toast(t("captcha.mustConfirm"), "bad");
        return false;
      }

      // Open confirmation ad links respecting 2-min interval and alternating Adsterra / ZerAds
      suppressBlurAdClick = true;
      try {
        if (!suppressAds) {
          if (zerAdsPopSession) {
            zerAdsPopSession.triggerOnConfirm();
          }
          recordAndOpenConfirmationAdLink();
        }
      } finally {
        setTimeout(() => {
          suppressBlurAdClick = false;
        }, 350);
      }

      verifying = true;
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = t("captcha.verifyingBtn");
      }
      if (badge) {
        badge.textContent = t("captcha.badgeValidating");
      }

      try {
        const initToken = await initPromise;
        if (closed) return false;
        if (!initToken) {
          toast(initError || "Falha ao iniciar verificação.", "bad");
          return false;
        }

        const res = await fetch("/api/captcha/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            captchaToken: initToken,
            linksOpened: true
          })
        });
        const data = await res.json().catch(() => ({}));
        if (closed) return false;

        if (res.ok && data.success && data.token) {
          incrementVerificationCount(uid);
          if (badge) {
            badge.textContent = t("captcha.badgeSolved");
            badge.style.background = "rgba(89, 209, 122, 0.22)";
            badge.style.color = "var(--ok)";
          }
          toast(t("captcha.verifiedToast"), "good");
          cleanup(String(data.token).trim());
          return true;
        }

        toast(data.error || t("captcha.requiredError"), "bad");
        return false;
      } catch (_) {
        if (!closed) {
          toast("Erro de conexão ao verificar confirmação.", "bad");
        }
        return false;
      } finally {
        verifying = false;
        if (!closed && confirmBtn) {
          confirmBtn.disabled = waitSecondsLeft > 0 || !isConfirmed();
          confirmBtn.textContent = waitSecondsLeft > 0 ? `Aguarde (${waitSecondsLeft}s)...` : confirmBtnLabel;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);

    if (confirmCheckbox) {
      confirmCheckbox.onchange = () => {
        if (confirmCheckbox.checked && confirmCard) {
          confirmCard.style.borderColor = "rgba(89, 209, 122, 0.55)";
          confirmCard.style.background = "rgba(89, 209, 122, 0.09)";
          if (confirmHint) confirmHint.style.display = "none";
        } else if (confirmCard) {
          confirmCard.style.borderColor = "rgba(245, 197, 24, 0.42)";
          confirmCard.style.background = "rgba(245, 197, 24, 0.08)";
        }
        if (confirmBtn && !verifying && waitSecondsLeft <= 0) {
          confirmBtn.disabled = !confirmCheckbox.checked;
        }
      };
    }

    backdrop.querySelector("#captcha-close-btn").onclick = () => cleanup(null);
    backdrop.querySelector("#captcha-cancel-btn").onclick = () => cleanup(null);
    if (confirmBtn) {
      confirmBtn.onclick = () => handleVerifyClick();
    }
  });

  return activeCaptchaPromise;
}

