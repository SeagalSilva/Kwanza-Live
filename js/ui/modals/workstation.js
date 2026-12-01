import { bal } from "../../state.js";
import { on } from "../../bus.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { money } from "../../data/currencies.js";
import {
  getWorkstationStatus,
  depositWorkstationPP,
  claimWorkstationBronze,
  claimDailyPoolBronze
} from "../../systems/workstation.js";
import { openModal } from "../modal.js";
import { formatMs } from "./workstation/shared.js";
import { renderShiftTab } from "./workstation/shiftTab.js";
import { renderDailyTab } from "./workstation/dailyTab.js";

const BOUNDARY_REFRESH_COOLDOWN_MS = 5000;
const BOUNDARY_FAST_RETRY_MS = 800;

export function openWorkstation() {
  let timerInterval = null;
  let offSave = null;
  let cachedStatus = null;
  let remainingLocalMs = 0;
  let dailyResetLocalMs = 0;
  let lastFetchTime = Date.now();
  let lastBoundaryRefreshAt = 0;
  let lastAutoSyncAt = Date.now();
  let activeTab = "shift";
  let isBusyAction = false;
  let inFlightPromise = null;
  let refreshSeq = 0;
  let syncWarning = false;

  openModal({
    title: () => `🔨 ${t("place.workstation")}`,
    events: ["lang"],
    onClose() {
      if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
      if (offSave) { offSave(); offSave = null; }
    },
    async render(body) {
      if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
      if (offSave) { offSave(); offSave = null; }

      function applyStatus(next) {
        if (!next || next._fetchError) {
          syncWarning = true;
          return false;
        }
        syncWarning = false;
        cachedStatus = next;
        remainingLocalMs = Math.max(0, next.cycleRemainingMs || 0);
        dailyResetLocalMs = Math.max(0, next.dailyPool?.nextResetMs || 0);
        lastFetchTime = Date.now();
        lastAutoSyncAt = lastFetchTime;
        return true;
      }

      function refreshStatus({ force = false } = {}) {
        if (inFlightPromise && !force) {
          return inFlightPromise;
        }
        const seq = ++refreshSeq;
        const p = (async () => {
          const next = await getWorkstationStatus();
          if (seq !== refreshSeq) return Boolean(cachedStatus);
          return applyStatus(next);
        })().finally(() => {
          if (inFlightPromise === p) inFlightPromise = null;
        });
        inFlightPromise = p;
        return p;
      }

      if (!cachedStatus) {
        body.innerHTML = `<div class="center muted" style="padding: 24px;">${esc(t("loading"))}</div>`;
        await refreshStatus({ force: true });
        if (!body.isConnected) return;
        if (cachedStatus && (cachedStatus.readyToClaimBronze || 0) <= 0 && (cachedStatus.dailyPool?.dailyReadyToClaimBronze || 0) > 0) {
          activeTab = "daily";
        }
      }

      function updateView() {
        if (!body.isConnected) return;

        if (!cachedStatus) {
          body.innerHTML = `
            <div class="ws-stack" style="padding: 20px 10px; text-align: center;">
              <p class="muted" style="font-size: 13.5px;">${esc(t("ws.loadError"))}</p>
              <div>
                <button id="ws-retry-btn" class="btn gold" type="button">${esc(t("ws.retryBtn"))}</button>
              </div>
            </div>
          `;
          const retryBtn = body.querySelector("#ws-retry-btn");
          if (retryBtn) {
            retryBtn.onclick = async () => {
              retryBtn.disabled = true;
              await refreshStatus({ force: true });
              if (cachedStatus && (cachedStatus.readyToClaimBronze || 0) <= 0 && (cachedStatus.dailyPool?.dailyReadyToClaimBronze || 0) > 0) {
                activeTab = "daily";
              }
              updateView();
            };
          }
          return;
        }

        const prevScrollTop = body.scrollTop;
        const prevInputEl = body.querySelector("#ws-deposit-input");
        const prevInputVal = prevInputEl ? prevInputEl.value : "";
        const wasInputFocused = prevInputEl && document.activeElement === prevInputEl;

        const myPP = bal("pp");
        const shiftClaim = cachedStatus.readyToClaimBronze || 0;
        const dailyClaim = cachedStatus.dailyPool?.dailyReadyToClaimBronze || 0;

        body.innerHTML = `
          <div class="tabs">
            <button type="button" data-ws-tab="shift" class="${activeTab === "shift" ? "on" : ""}">
              ${esc(t("ws.tabShift"))}${shiftClaim > 0 ? `<span class="ws-tab-badge">+${shiftClaim}</span>` : ""}
            </button>
            <button type="button" data-ws-tab="daily" class="${activeTab === "daily" ? "on" : ""}">
              ${esc(t("ws.tabDaily"))}${dailyClaim > 0 ? `<span class="ws-tab-badge">+${dailyClaim}</span>` : ""}
            </button>
          </div>
          ${syncWarning ? `
            <div class="ws-rule-banner" style="margin-bottom: 8px; border-color: var(--gold); color: var(--gold);">
              ⚠️ ${esc(t("ws.syncWarning"))}
            </div>
          ` : ""}
          ${activeTab === "daily"
            ? renderDailyTab(cachedStatus, dailyResetLocalMs)
            : renderShiftTab(cachedStatus, remainingLocalMs)}
        `;

        body.scrollTop = prevScrollTop;

        const nextInputEl = body.querySelector("#ws-deposit-input");
        if (nextInputEl && prevInputVal) {
          nextInputEl.value = prevInputVal;
          if (wasInputFocused) nextInputEl.focus();
        }

        body.querySelectorAll("[data-ws-tab], [data-jump-tab]").forEach((btn) => {
          btn.onclick = async () => {
            if (isBusyAction) return;
            activeTab = btn.dataset.wsTab || btn.dataset.jumpTab;
            updateView();
            await refreshStatus({ force: true });
            updateView();
          };
        });

        const input = body.querySelector("#ws-deposit-input");
        const depositBtn = body.querySelector("#ws-deposit-btn");
        const claimBtn = body.querySelector("#ws-claim-btn");
        const dailyClaimBtn = body.querySelector("#ws-daily-claim-btn");

        body.querySelectorAll("[data-pct]").forEach((b) => {
          b.onclick = () => {
            const pct = parseFloat(b.dataset.pct);
            if (input) input.value = Math.max(1, Math.floor(bal("pp") * pct));
          };
        });

        if (depositBtn && input) {
          depositBtn.onclick = async () => {
            if (isBusyAction) return;
            const val = parseInt(input.value, 10);
            if (!val || val <= 0) return;
            isBusyAction = true;
            depositBtn.disabled = true;
            try {
              const res = await depositWorkstationPP(val);
              if (res && typeof res === "object") {
                input.value = "";
                cachedStatus = {
                  ...cachedStatus,
                  ...res,
                  shiftPool: res.shiftPool || cachedStatus.shiftPool,
                  dailyPool: res.dailyPool || cachedStatus.dailyPool
                };
                if (typeof res.cycleRemainingMs === "number") {
                  remainingLocalMs = Math.max(0, res.cycleRemainingMs);
                  lastFetchTime = Date.now();
                }
                updateView();
                await refreshStatus({ force: true });
              }
            } finally {
              isBusyAction = false;
              updateView();
            }
          };
        }

        if (claimBtn) {
          claimBtn.onclick = async () => {
            if (isBusyAction) return;
            isBusyAction = true;
            claimBtn.disabled = true;
            try {
              const res = await claimWorkstationBronze();
              if (res) await refreshStatus({ force: true });
            } finally {
              isBusyAction = false;
              updateView();
            }
          };
        }

        if (dailyClaimBtn) {
          dailyClaimBtn.onclick = async () => {
            if (isBusyAction) return;
            isBusyAction = true;
            dailyClaimBtn.disabled = true;
            try {
              const res = await claimDailyPoolBronze();
              if (res) await refreshStatus({ force: true });
            } finally {
              isBusyAction = false;
              updateView();
            }
          };
        }
      }

      updateView();

      offSave = on("save", () => {
        if (isBusyAction || !body.isConnected) return;
        const inputEl = body.querySelector("#ws-deposit-input");
        if (inputEl && document.activeElement === inputEl) {
          const ppEl = body.querySelector("#ws-my-pp");
          if (ppEl) ppEl.innerHTML = money(bal("pp"), "pp");
          return;
        }
        refreshStatus({ force: false }).then(() => updateView());
      });

      timerInterval = setInterval(async () => {
        if (!body.isConnected) { clearInterval(timerInterval); timerInterval = null; return; }
        const nowMs = Date.now();
        const delta = nowMs - lastFetchTime;
        lastFetchTime = nowMs;
        remainingLocalMs = Math.max(0, remainingLocalMs - delta);
        dailyResetLocalMs = Math.max(0, dailyResetLocalMs - delta);

        const utcEl = body.querySelector("#ws-utc");
        if (utcEl) utcEl.textContent = `${new Date(nowMs).toISOString().slice(11, 19)} UTC`;

        const timerEl = body.querySelector("#ws-timer");
        if (timerEl) timerEl.textContent = formatMs(remainingLocalMs);

        const dailyTimerEl = body.querySelector("#ws-daily-timer");
        if (dailyTimerEl) dailyTimerEl.textContent = formatMs(dailyResetLocalMs);

        const boundaryHit = remainingLocalMs <= 0 || dailyResetLocalMs <= 0;
        const boundaryCooldown = boundaryHit ? BOUNDARY_FAST_RETRY_MS : BOUNDARY_REFRESH_COOLDOWN_MS;
        const periodicSyncDue = nowMs - lastAutoSyncAt >= 10_000 && document.activeElement?.id !== "ws-deposit-input";

        if (!inFlightPromise && !isBusyAction && ((boundaryHit && nowMs - lastBoundaryRefreshAt >= boundaryCooldown) || periodicSyncDue)) {
          if (boundaryHit) lastBoundaryRefreshAt = nowMs;
          await refreshStatus({ force: true });
          updateView();
        }
      }, 1000);
    }
  });
}
