import { bal } from "../../state.js";
import { on, emit } from "../../bus.js";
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

const POLL_INTERVAL_MS = 10_000;
const CLOCK_INTERVAL_MS = 1_000;
const BOUNDARY_REFRESH_COOLDOWN_MS = 5_000;
const BOUNDARY_SETTLE_DELAY_MS = 600;

export function openWorkstation() {
  let clockInterval = null;
  let pollInterval = null;
  let boundaryTimeout = null;
  let offSave = null;
  let cachedStatus = null;
  let shiftEndAtMs = 0;
  let dailyEndAtMs = 0;
  let serverClockOffsetMs = 0;
  let lastBoundaryRefreshAt = 0;
  let lastAutoSyncAt = 0;
  let activeTab = "shift";
  let isBusyAction = false;
  let inFlightPromise = null;
  let refreshSeq = 0;
  let syncWarning = false;

  function clearTimers() {
    if (clockInterval) { clearInterval(clockInterval); clockInterval = null; }
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
    if (boundaryTimeout) { clearTimeout(boundaryTimeout); boundaryTimeout = null; }
    if (offSave) { offSave(); offSave = null; }
  }

  openModal({
    title: () => `🔨 ${t("place.workstation")}`,
    events: ["lang"],
    onClose() {
      clearTimers();
    },
    async render(body) {
      clearTimers();

      function getRemainingShiftMs(nowMs = Date.now()) {
        return shiftEndAtMs > 0 ? Math.max(0, shiftEndAtMs - nowMs) : 0;
      }

      function getRemainingDailyMs(nowMs = Date.now()) {
        return dailyEndAtMs > 0 ? Math.max(0, dailyEndAtMs - nowMs) : 0;
      }

      function applyStatus(next) {
        if (!next || next._fetchError) {
          syncWarning = true;
          return false;
        }
        const nowMs = Date.now();
        syncWarning = false;
        cachedStatus = next;
        if (typeof next.serverTimeUtc === "number" && Number.isFinite(next.serverTimeUtc)) {
          serverClockOffsetMs = next.serverTimeUtc - nowMs;
        }
        shiftEndAtMs = nowMs + Math.max(0, Number(next.cycleRemainingMs) || 0);
        dailyEndAtMs = nowMs + Math.max(0, Number(next.dailyPool?.nextResetMs) || 0);
        lastAutoSyncAt = nowMs;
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
        const prevLbScrolls = Array.from(body.querySelectorAll(".ws-lb")).map((el) => el.scrollTop);
        const prevInputEl = body.querySelector("#ws-deposit-input");
        const prevInputVal = prevInputEl ? prevInputEl.value : "";
        const wasInputFocused = Boolean(prevInputEl && document.activeElement === prevInputEl);
        const selStart = wasInputFocused ? prevInputEl.selectionStart : null;
        const selEnd = wasInputFocused ? prevInputEl.selectionEnd : null;

        const nowMs = Date.now();
        const remainingLocalMs = getRemainingShiftMs(nowMs);
        const dailyResetLocalMs = getRemainingDailyMs(nowMs);
        const shiftClaim = cachedStatus.readyToClaimBronze || 0;
        const dailyClaim = cachedStatus.dailyPool?.dailyReadyToClaimBronze || 0;

        body.dataset.wsTab = activeTab;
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
            : renderShiftTab(cachedStatus, remainingLocalMs, serverClockOffsetMs)}
        `;
        emit("tutorial:modalPaint", { kind: "workstation", tab: activeTab });

        body.scrollTop = prevScrollTop;
        body.querySelectorAll(".ws-lb").forEach((el, idx) => {
          if (typeof prevLbScrolls[idx] === "number" && prevLbScrolls[idx] > 0) {
            el.scrollTop = prevLbScrolls[idx];
          }
        });

        const nextInputEl = body.querySelector("#ws-deposit-input");
        if (nextInputEl) {
          if (prevInputVal !== "") nextInputEl.value = prevInputVal;
          if (wasInputFocused) {
            try {
              nextInputEl.focus({ preventScroll: true });
              if (selStart !== null && selEnd !== null && typeof nextInputEl.setSelectionRange === "function") {
                nextInputEl.setSelectionRange(selStart, selEnd);
              }
            } catch (_) {}
          }
        }

        body.querySelectorAll("[data-ws-tab], [data-jump-tab]").forEach((btn) => {
          btn.onclick = async () => {
            if (isBusyAction) return;
            const targetTab = btn.dataset.wsTab || btn.dataset.jumpTab;
            if (!targetTab || targetTab === activeTab) return;
            activeTab = targetTab;
            updateView();
            if (Date.now() - lastAutoSyncAt >= POLL_INTERVAL_MS) {
              await refreshStatus({ force: true });
              updateView();
            }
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
                applyStatus(res);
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

      // Update wallet PP balance in-place on save without triggering extra polls or wiping leaderboard scroll
      offSave = on("save", () => {
        if (!body.isConnected) return;
        const myPP = bal("pp");
        const ppEl = body.querySelector("#ws-my-pp");
        if (ppEl) ppEl.innerHTML = money(myPP, "pp");
        const inputEl = body.querySelector("#ws-deposit-input");
        if (inputEl) inputEl.max = String(myPP);
        const depositBtn = body.querySelector("#ws-deposit-btn");
        if (depositBtn) depositBtn.disabled = isBusyAction || myPP < 1;
      });

      // Lightweight 1s local clock text updates (zero API calls, zero DOM wipes)
      clockInterval = setInterval(() => {
        if (!body.isConnected) { clearTimers(); return; }
        const nowMs = Date.now();
        const remShift = getRemainingShiftMs(nowMs);
        const remDaily = getRemainingDailyMs(nowMs);

        const utcEl = body.querySelector("#ws-utc");
        if (utcEl) utcEl.textContent = `${new Date(nowMs + serverClockOffsetMs).toISOString().slice(11, 19)} UTC`;

        const timerEl = body.querySelector("#ws-timer");
        if (timerEl) timerEl.textContent = formatMs(remShift);

        const dailyTimerEl = body.querySelector("#ws-daily-timer");
        if (dailyTimerEl) dailyTimerEl.textContent = formatMs(remDaily);

        if (
          cachedStatus &&
          (remShift === 0 || remDaily === 0) &&
          !boundaryTimeout &&
          !inFlightPromise &&
          !isBusyAction &&
          nowMs - lastBoundaryRefreshAt >= BOUNDARY_REFRESH_COOLDOWN_MS
        ) {
          lastBoundaryRefreshAt = nowMs;
          boundaryTimeout = setTimeout(async () => {
            boundaryTimeout = null;
            if (!body.isConnected) return;
            await refreshStatus({ force: true });
            updateView();
          }, BOUNDARY_SETTLE_DELAY_MS);
        }
      }, CLOCK_INTERVAL_MS);

      // Strict 10-second server polling for pool totals and full player ranking
      pollInterval = setInterval(async () => {
        if (!body.isConnected) { clearTimers(); return; }
        if (inFlightPromise || isBusyAction) return;
        await refreshStatus({ force: true });
        if (body.isConnected) updateView();
      }, POLL_INTERVAL_MS);
    }
  });
}
