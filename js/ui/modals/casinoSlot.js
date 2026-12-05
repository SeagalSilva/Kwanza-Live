import { S, bal } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { money } from "../../data/currencies.js";
import {
  SLOT_MACHINES,
  spinSlotMachine,
  heartbeatSlotMachine,
  releaseSlotMachine
} from "../../systems/casino.js";
import {
  playSlotLever,
  playReelStop,
  playHarvest,
  playCasinoLoss,
  playBonusTrigger,
  playScatterTrigger,
  playMegaWin
} from "../../systems/audio.js";
import { playSlotCelebration } from "./casinoFx.js";
import { renderSlotSymbolArt } from "./casinoIcons.js";
import { getMachineTheme } from "./casinoThemes.js";
import { openModal } from "../modal.js";
import { toast } from "../toast.js";

const BONUS_SYM = "🎁";
const WILD_SYM = "🌟";
const SCATTER_SYM = "💠";
const EXTRA_SPIN_SYM = "🎟️";

const PAYLINES_5 = [
  [0, 0, 0],
  [1, 1, 1],
  [2, 2, 2],
  [0, 1, 2],
  [2, 1, 0]
];

const PAYLINES_20 = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0], [2, 2, 1, 2, 2], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2], [1, 0, 1, 0, 1], [1, 2, 1, 2, 1], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 2, 0, 2, 0], [2, 0, 2, 0, 2], [0, 0, 2, 0, 0]
];

function computeWinCellSet(machine, winningLines, res = null) {
  const set = new Set();
  if (Array.isArray(winningLines) && winningLines.length) {
    for (const w of winningLines) {
      if (machine.set === 1) {
        for (let c = 0; c < 3; c++) set.add(`0,${c}`);
      } else if (machine.set === 2) {
        const pattern = PAYLINES_5[(w.line || 1) - 1];
        if (pattern) pattern.forEach((r, c) => set.add(`${r},${c}`));
      } else {
        const pattern = PAYLINES_20[(w.line || 1) - 1];
        const len = w.matchLen || 5;
        if (pattern) {
          for (let c = 0; c < len; c++) set.add(`${pattern[c]},${c}`);
        }
      }
    }
  }
  if (res?.freeSpinsAdded > 0 && Array.isArray(res.grid)) {
    const targetSym = res.freeSpinType === "scatter" ? SCATTER_SYM : res.freeSpinType === "bonus" ? BONUS_SYM : null;
    if (targetSym) {
      for (let r = 0; r < res.grid.length; r++) {
        for (let c = 0; c < res.grid[r].length; c++) {
          if (res.grid[r][c] === targetSym) set.add(`${r},${c}`);
        }
      }
    }
  }
  return set;
}

function buildInitialGrid(machine) {
  const syms = machine.symbols;
  return Array.from({ length: machine.rows }, (_, r) =>
    Array.from({ length: machine.cols }, (__, c) => syms[(r + c) % syms.length])
  );
}

function analyzeSet3Grid(grid, wildMults, res = null) {
  let bonusCount = 0;
  let scatterCount = 0;
  let wildCount = 0;
  let maxWildMult = 1;
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const sym = grid[r][c];
      if (sym === BONUS_SYM) bonusCount++;
      else if (sym === SCATTER_SYM) scatterCount++;
      else if (sym === WILD_SYM) {
        wildCount++;
        const wm = wildMults?.[r]?.[c] || 1;
        if (wm > maxWildMult) maxWildMult = wm;
      }
    }
  }
  return {
    bonusCount: res?.bonusCount ?? bonusCount,
    scatterCount: res?.scatterCount ?? scatterCount,
    wildCount,
    maxWildMult,
    freeSpinsAdded: res?.freeSpinsAdded || 0,
    freeSpinType: res?.freeSpinType || null
  };
}

function setBadgeInfo(machine) {
  if (machine.set === 1) return { odds: t("cas.set1Odds"), desc: t("cas.set1Desc") };
  if (machine.set === 2) return { odds: t("cas.set2Odds"), desc: t("cas.set2Desc") };
  return { odds: t("cas.set3Odds"), desc: t("cas.set3Desc") };
}

function modeLabel(mode) {
  if (mode === "scatter") return t("cas.slotModeScatter");
  if (mode === "extra") return t("cas.slotModeExtra");
  return t("cas.slotModeBonus");
}

function cellClassFor(sym, isWin, wildMult = 1) {
  let cls = "";
  if (sym === BONUS_SYM) cls += " bonus";
  else if (sym === WILD_SYM) {
    cls += " wild";
    if (wildMult > 1) cls += " wild-boosted";
  } else if (sym === SCATTER_SYM || sym === EXTRA_SPIN_SYM) cls += " scatter";
  if (isWin) cls += " win-line";
  return cls;
}

// Fixed-height (54px) Cabinet Status Deck for Sets 1 and 2
function renderSet12CabinetDeck({ machine, theme, freeSpins, lockedBet, betLocked, info, sess }) {
  if (betLocked) {
    const isSet1 = machine.set === 1;
    return `
      <div class="cas-cabinet-deck set-${machine.set}">
        <div class="cas-deck-fs set-${machine.set} is-active">
          <div class="cas-deck-fs-main">
            <span class="cas-deck-fs-tag">${esc(theme.freeSpinLabel)}</span>
            <span class="cas-deck-fs-counter">${esc(t(isSet1 ? "cas.fsBannerSet1" : "cas.fsBannerSet2", { n: freeSpins, bet: lockedBet }))}</span>
          </div>
          <div class="cas-deck-fs-warn">${esc(t("cas.freeSpinsWarn"))}</div>
        </div>
      </div>
    `;
  }
  return `
    <div class="cas-cabinet-deck set-${machine.set}">
      <div class="cas-deck-idle set-${machine.set}">
        <div class="cas-deck-row">
          <span class="cas-deck-pill">${machine.set === 1 ? "JACKPOT 8×" : "5 LINHAS"}</span>
          <span class="cas-deck-motto">${esc(t(theme.taglineKey, {}, theme.defaultTagline))}</span>
        </div>
        <div class="cas-deck-sub">${esc(info.desc)}</div>
      </div>
    </div>
  `;
}

// Fixed-height (72px) VIP Cabinet Status Deck for Set 3
function renderSet3CabinetDeck({ sess, freeSpins, lockedBet, betLocked, fsRound }) {
  if (betLocked) {
    const activeMode = sess?.mode === "scatter" ? "scatter" : "bonus";
    const total = Math.max(freeSpins, fsRound.totalGranted || freeSpins);
    const ratio = total > 0 ? Math.max(0.06, Math.min(1, freeSpins / total)) : 0;
    const isScatter = activeMode === "scatter";
    return `
      <div class="cas-cabinet-deck vip-deck">
        <div class="cas-vip-fs-panel mode-${activeMode}">
          <div class="cas-vip-fs-head">
            <div class="cas-vip-fs-title">
              <span>${isScatter ? "💠" : "🎁"}</span>
              <strong>${esc(t(isScatter ? "cas.set3ModeScatterTitle" : "cas.set3ModeBonusTitle"))}</strong>
            </div>
            <span class="cas-vip-fs-counter">${esc(t("cas.set3SpinsProgress", { left: freeSpins, total }))}</span>
          </div>
          <div class="cas-vip-progress-track" aria-hidden="true">
            <div class="cas-vip-progress-fill" style="transform: scaleX(${ratio.toFixed(3)});"></div>
          </div>
          <div class="cas-vip-fs-meta">
            <span>${esc(t(isScatter ? "cas.fxVipScatterSub" : "cas.fxVipBonusSub"))}</span>
            <span aria-hidden="true">·</span>
            <strong class="cas-vip-won-amt">${esc(t("cas.set3RoundWon", { amount: fmtNum(fsRound.totalWon || 0) }))}</strong>
            <span aria-hidden="true">·</span>
            <span>${esc(t("cas.set3LockedBetShort", { bet: lockedBet }))}</span>
          </div>
        </div>
      </div>
    `;
  }

  if (fsRound.finishedSummary) {
    const sum = fsRound.finishedSummary;
    const isScatter = sum.mode === "scatter";
    return `
      <div class="cas-cabinet-deck vip-deck">
        <div class="cas-vip-summary mode-${isScatter ? "scatter" : "bonus"}">
          <div class="cas-vip-summary-title">🏁 ${esc(t("cas.set3SummaryTitle", { mode: modeLabel(sum.mode) }))}</div>
          <div class="cas-vip-summary-body">${esc(t("cas.set3SummaryBody", { spins: sum.totalSpins, amount: fmtNum(sum.totalWon) }))}</div>
        </div>
      </div>
    `;
  }

  return `
    <div class="cas-cabinet-deck vip-deck">
      <div class="cas-vip-features">
        <div class="cas-vip-feat bonus">
          <div class="cas-vip-feat-top">
            <span>🎁 ${esc(t("cas.set3FeatBonusTitle"))}</span>
            <strong>${esc(t("cas.set3FeatBonusTiers"))}</strong>
          </div>
          <div class="cas-vip-feat-sub">${esc(t("cas.set3FeatBonusPerk"))}</div>
        </div>
        <div class="cas-vip-feat scatter">
          <div class="cas-vip-feat-top">
            <span>💠 ${esc(t("cas.set3FeatScatterTitle"))}</span>
            <strong>${esc(t("cas.set3FeatScatterTiers"))}</strong>
          </div>
          <div class="cas-vip-feat-sub">${esc(t("cas.set3FeatScatterPerk"))}</div>
        </div>
      </div>
    </div>
  `;
}

// Fixed-height (24px) Reserved Telemetry Strip for Set 3
function renderSet3Telemetry({ lastSpinMeta, betLocked, activeMode, theme }) {
  if (!lastSpinMeta) {
    if (betLocked) {
      const isScatter = activeMode === "scatter";
      return `
        <div class="cas-vip-telemetry mode-${isScatter ? "scatter" : "bonus"}">
          <span>${isScatter ? "💠" : "🎁"} ${esc(t(isScatter ? "cas.fxVipScatterSub" : "cas.fxVipBonusSub"))}</span>
        </div>
      `;
    }
    const defaultTag = theme.id === "slot_10"
      ? "🐉 20 Linhas VIP · Dinastia do Dragão"
      : "💎 20 Linhas VIP · Cofre Real de Safiras";
    return `
      <div class="cas-vip-telemetry idle">
        <span>${esc(defaultTag)}</span>
      </div>
    `;
  }

  if (lastSpinMeta.freeSpinsAdded > 0) {
    const isScatter = lastSpinMeta.freeSpinType === "scatter";
    const key = isScatter ? "cas.set3TriggerTelemetryScatter" : "cas.set3TriggerTelemetryBonus";
    const cnt = isScatter ? lastSpinMeta.scatterCount : lastSpinMeta.bonusCount;
    return `
      <div class="cas-vip-telemetry highlight ${isScatter ? "scatter" : "bonus"}">
        <span>${isScatter ? "💠" : "🎁"} ${esc(t(key, { count: cnt || 3, n: lastSpinMeta.freeSpinsAdded }))}</span>
      </div>
    `;
  }

  const parts = [];
  let tone = "";
  if (!betLocked && lastSpinMeta.scatterCount === 2) {
    parts.push(`💠 ${t("cas.set3TeaserScatter")}`);
    tone = "teaser-scatter";
  } else if (!betLocked && lastSpinMeta.bonusCount === 2) {
    parts.push(`🎁 ${t("cas.set3TeaserBonus")}`);
    tone = "teaser-bonus";
  }
  if (lastSpinMeta.wildCount > 0) {
    parts.push(t("cas.set3WildStats", { count: lastSpinMeta.wildCount }));
    if (lastSpinMeta.maxWildMult > 1) {
      parts.push(t("cas.set3WildMultStat", { mult: lastSpinMeta.maxWildMult }));
    }
  }
  if (!parts.length) {
    return `
      <div class="cas-vip-telemetry idle">
        <span>${esc(t(theme.taglineKey, {}, theme.defaultTagline))}</span>
      </div>
    `;
  }

  return `
    <div class="cas-vip-telemetry ${tone}">
      <span>${esc(parts.join(" · "))}</span>
    </div>
  `;
}

export function openCasinoSlot(machineId) {
  const machine = SLOT_MACHINES.find((m) => m.id === machineId);
  if (!machine) return;

  const initSess = S.casino.slotSession?.machineId === machine.id ? S.casino.slotSession : null;
  let betAmount = 1;
  let spinning = false;
  let grid = buildInitialGrid(machine);
  let wildMults = null;
  let winCells = new Set();
  let lastMsg = null;
  let lastSpinMeta = null;
  let cycleTimer = null;
  let pendingResult = null;
  let celebratingUntil = 0;
  let fsRound = initSess && initSess.freeSpins > 0
    ? {
        active: true,
        mode: initSess.mode || "bonus",
        totalGranted: initSess.freeSpins,
        spinsPlayed: 0,
        totalWon: 0,
        finishedSummary: null
      }
    : {
        active: false,
        mode: null,
        totalGranted: 0,
        spinsPlayed: 0,
        totalWon: 0,
        finishedSummary: null
      };

  const hbTimer = setInterval(() => {
    heartbeatSlotMachine(machine.id);
  }, 20_000);

  openModal({
    title: () => `${machine.symbols[0]} ${machine.name}`,
    events: ["save", "lang", "casino"],
    shouldRepaint: (evt) => !spinning && ((evt !== "save" && evt !== "casino") || Date.now() >= celebratingUntil),
    onClose() {
      clearInterval(hbTimer);
      if (cycleTimer) { clearInterval(cycleTimer); cycleTimer = null; }
      const p = pendingResult;
      pendingResult = null;
      Promise.resolve(p?.settle ? p.settle() : null).finally(() => {
        releaseSlotMachine(machine.id);
      });
    },
    render(body, api) {
      const sess = S.casino.slotSession?.machineId === machine.id ? S.casino.slotSession : null;
      const freeSpins = sess?.freeSpins || 0;
      const lockedBet = sess?.lockedBet || 0;
      const betLocked = freeSpins > 0 && lockedBet > 0;
      if (betLocked && !fsRound.active) {
        fsRound = {
          active: true,
          mode: sess.mode || "bonus",
          totalGranted: freeSpins,
          spinsPlayed: 0,
          totalWon: 0,
          finishedSummary: null
        };
      }
      const activeMode = sess?.mode || fsRound.mode || "bonus";
      const activeBet = betLocked ? lockedBet : betAmount;
      const myBronze = bal("bronze");
      const info = setBadgeInfo(machine);
      const theme = getMachineTheme(machine.id);
      const maxMult = machine.set === 1 ? 8 : machine.set === 2 ? 3 : 5;
      const isSet3 = machine.set === 3;

      // Apply stability & theme classes to the outer modal box
      const modalEl = body.closest(".modal");
      if (modalEl) {
        modalEl.classList.add("modal-slot-cabinet", `theme-${machine.id}`, `theme-set-${machine.set}`);
        modalEl.classList.toggle("is-freespins", betLocked);
        modalEl.classList.toggle("is-spinning", spinning);
        modalEl.classList.toggle("mode-bonus", betLocked && activeMode === "bonus");
        modalEl.classList.toggle("mode-scatter", betLocked && activeMode === "scatter");
        modalEl.classList.toggle("mode-extra", betLocked && activeMode === "extra");
        modalEl.style.setProperty("--theme-accent", theme.accent);
        modalEl.style.setProperty("--theme-accent-light", theme.accentLight);
        modalEl.style.setProperty("--theme-glow", theme.glowColor);
      }

      const spinPool = [...machine.symbols];
      if (machine.set === 1) spinPool.push(EXTRA_SPIN_SYM);
      if (machine.set >= 2) spinPool.push(BONUS_SYM);
      if (isSet3) spinPool.push(WILD_SYM, SCATTER_SYM);

      body.innerHTML = `
        <div class="cas-wrap ${theme.themeClass}${isSet3 ? " vip-set3" : ""}${betLocked ? " is-freespins" : ""}">
          <div class="cas-slot-head theme-head">
            <div class="cas-slot-head-left">
              <span class="cas-slot-badge" style="background: ${machine.color};">🎰 ${esc(machine.name)}</span>
              <span class="cas-theme-marquee">${esc(theme.marqueeLabel)}</span>
            </div>
            <span class="cas-slot-odds muted">${esc(info.odds)}</span>
          </div>

          ${isSet3
            ? renderSet3CabinetDeck({ sess, freeSpins, lockedBet, betLocked, fsRound })
            : renderSet12CabinetDeck({ machine, theme, freeSpins, lockedBet, betLocked, info, sess })}

          <div class="cas-stage${isSet3 ? " vip-stage" : ""}${isSet3 && betLocked ? ` mode-${activeMode}` : ""}">
            <div class="cas-grid c${machine.cols}">
              ${grid.map((row, r) =>
                row.map((sym, c) => {
                  const wMult = wildMults?.[r]?.[c] || 1;
                  const badge = sym === WILD_SYM && wMult > 1 ? `<span class="cas-wild-mult">×${wMult}</span>` : "";
                  return `
                    <div class="cas-cell${cellClassFor(sym, winCells.has(`${r},${c}`), wMult)} theme-${machine.id}" data-r="${r}" data-c="${c}" data-sym="${sym}">
                      <div class="cas-icon-art">${renderSlotSymbolArt(sym, machine.id)}</div>
                      ${badge}
                    </div>
                  `;
                }).join("")
              ).join("")}
            </div>
            ${isSet3 ? `
              <div class="cas-vip-telemetry-slot">
                ${renderSet3Telemetry({ lastSpinMeta, betLocked, activeMode, theme })}
              </div>
            ` : ""}
          </div>

          <button id="cas-slot-spin" class="btn gold big cas-spin-primary${isSet3 && betLocked ? ` mode-${activeMode}` : ""}${betLocked ? " is-freespin-btn" : ""}" type="button" ${spinning || (!betLocked && myBronze < activeBet) ? "disabled" : ""}>
            ${betLocked
              ? `<span>🎟️ ${esc(t("cas.slotBtnFree", { n: freeSpins }))}</span>`
              : `<span>🎰 ${esc(t("cas.btnSpin"))} (${activeBet} 🥉 · ${machine.lines === 1 ? "8×" : `${machine.lines}L · ${maxMult}×`})</span>`}
          </button>

          <div id="cas-slot-msg" class="cas-outcome ${lastMsg ? lastMsg.kind : ""}">
            <span>${lastMsg ? esc(lastMsg.text) : esc(t("cas.slotHint"))}</span>
          </div>

          <div class="cas-bet-card">
            <div class="cas-bet-bar">
              <span class="money">${money(myBronze, "bronze")}</span>
              <div class="cas-bet-row">
                <span class="muted" style="font-size:12px;">${esc(t("cas.betAmount"))}${betLocked ? " 🔒" : ""}:</span>
                <input id="cas-slot-bet" type="number" min="1" max="10000" value="${activeBet}" ${betLocked || spinning ? "disabled" : ""} />
                <span>🥉</span>
              </div>
            </div>
            <div class="cas-presets">
              ${[1, 5, 10, 25, 50, 100].map((v) => `
                <button type="button" class="btn alt small${activeBet === v ? " on" : ""}" data-sbet="${v}" ${betLocked || spinning ? "disabled" : ""}>${v} 🥉</button>
              `).join("")}
            </div>
          </div>
        </div>
      `;

      const betInput = body.querySelector("#cas-slot-bet");
      const spinBtn = body.querySelector("#cas-slot-spin");
      const msgEl = body.querySelector("#cas-slot-msg");

      const syncBet = () => {
        if (betLocked) return;
        betAmount = Math.max(1, Math.min(10000, Math.floor(Number(betInput.value) || 1)));
        if (spinBtn) {
          spinBtn.disabled = spinning || bal("bronze") < betAmount;
          spinBtn.innerHTML = `<span>🎰 ${esc(t("cas.btnSpin"))} (${betAmount} 🥉 · ${machine.lines === 1 ? "8×" : `${machine.lines}L · ${maxMult}×`})</span>`;
        }
      };
      if (betInput && !betLocked) betInput.oninput = syncBet;

      body.querySelectorAll("[data-sbet]").forEach((b) => {
        b.onclick = () => {
          if (betLocked || spinning) return;
          betAmount = Number(b.dataset.sbet);
          if (betInput) betInput.value = betAmount;
          body.querySelectorAll("[data-sbet]").forEach((x) => x.classList.toggle("on", Number(x.dataset.sbet) === betAmount));
          syncBet();
        };
      });

      if (spinBtn) {
        spinBtn.onclick = async () => {
          if (spinning) return;
          const chosenBet = betLocked ? lockedBet : Math.max(1, Math.min(10000, Math.floor(Number(betInput?.value) || betAmount)));
          if (!betLocked && bal("bronze") < chosenBet) {
            toast(t("msg.notEnough"), "bad");
            return;
          }

          if (!betLocked) {
            fsRound.finishedSummary = null;
          }

          spinning = true;
          winCells = new Set();
          celebratingUntil = 0;
          spinBtn.disabled = true;
          if (betInput) betInput.disabled = true;
          body.querySelectorAll("[data-sbet]").forEach((x) => { x.disabled = true; });
          if (msgEl) {
            msgEl.className = "cas-outcome";
            msgEl.innerHTML = `<span>${esc(t("cas.spinning"))}</span>`;
          }
          playSlotLever();

          const cells = Array.from(body.querySelectorAll(".cas-cell"));
          cells.forEach((el) => {
            el.classList.remove("bonus", "wild", "wild-boosted", "scatter", "win-line", "landed", "vip-special-hit");
            el.classList.add("spinning");
          });

          if (cycleTimer) clearInterval(cycleTimer);
          cycleTimer = setInterval(() => {
            if (!body.isConnected) { clearInterval(cycleTimer); cycleTimer = null; return; }
            cells.forEach((el) => {
              if (el.classList.contains("spinning")) {
                const sym = spinPool[Math.floor(Math.random() * spinPool.length)];
                el.dataset.sym = sym;
                el.innerHTML = `<div class="cas-icon-art spinning-art">${renderSlotSymbolArt(sym, machine.id)}</div>`;
              }
            });
          }, 65);

          const res = await spinSlotMachine(machine.id, chosenBet);
          if (!res) {
            if (cycleTimer) { clearInterval(cycleTimer); cycleTimer = null; }
            cells.forEach((el) => el.classList.remove("spinning"));
            spinning = false;
            if (body.isConnected) api.repaint();
            return;
          }
          pendingResult = res;

          // Staggered column stops left-to-right with bounce landing & reel lock sound
          const stopCol = (colIdx, delayMs) =>
            new Promise((resolve) =>
              setTimeout(() => {
                if (!body.isConnected) return resolve();
                playReelStop(colIdx);
                for (let r = 0; r < machine.rows; r++) {
                  const el = body.querySelector(`.cas-cell[data-r="${r}"][data-c="${colIdx}"]`);
                  if (!el) continue;
                  el.classList.remove("spinning");
                  el.classList.add("landed");
                  const sym = res.grid[r][colIdx];
                  const wMult = res.wildMults?.[r]?.[colIdx] || 1;
                  const cls = cellClassFor(sym, false, wMult).trim();
                  if (cls) cls.split(" ").forEach((c) => el.classList.add(c));
                  if (isSet3 && (sym === BONUS_SYM || sym === SCATTER_SYM || sym === WILD_SYM)) {
                    el.classList.add("vip-special-hit");
                  }
                  el.dataset.sym = sym;
                  el.innerHTML = `<div class="cas-icon-art landed-art">${renderSlotSymbolArt(sym, machine.id)}</div>${sym === WILD_SYM && wMult > 1 ? `<span class="cas-wild-mult">×${wMult}</span>` : ""}`;
                }
                resolve();
              }, delayMs)
            );

          for (let c = 0; c < machine.cols; c++) {
            await stopCol(c, c === 0 ? 380 : 180);
          }
          if (cycleTimer) { clearInterval(cycleTimer); cycleTimer = null; }

          // All reels have stopped: settle coins/session & reveal winning highlights
          const settled = pendingResult;
          pendingResult = null;
          if (settled?.settle) await settled.settle();

          grid = res.grid;
          wildMults = res.wildMults || null;
          winCells = computeWinCellSet(machine, res.winningLines, res);
          lastSpinMeta = isSet3 ? analyzeSet3Grid(res.grid, res.wildMults, res) : null;

          if (res.wasFreeSpin) {
            fsRound.spinsPlayed += 1;
            fsRound.totalWon += (res.payout || 0);
            if (res.freeSpinsAdded > 0) {
              fsRound.totalGranted += res.freeSpinsAdded;
            }
            const rem = res.session?.freeSpins || 0;
            if (rem <= 0) {
              fsRound.finishedSummary = {
                mode: fsRound.mode || res.freeSpinType || "bonus",
                totalSpins: fsRound.spinsPlayed || fsRound.totalGranted || 1,
                totalWon: fsRound.totalWon
              };
              fsRound.active = false;
            }
          } else if (res.freeSpinsAdded > 0) {
            fsRound = {
              active: true,
              mode: res.freeSpinType || "bonus",
              totalGranted: res.session?.freeSpins || res.freeSpinsAdded,
              spinsPlayed: 0,
              totalWon: res.payout || 0,
              finishedSummary: null
            };
          }

          const isMega = res.payout > 0 && res.bet > 0 && res.payout >= res.bet * 10;
          const isScatter = res.freeSpinType === "scatter";
          const isBonus = res.freeSpinType === "bonus" || res.freeSpinType === "extra";

          if (res.payout > 0 || res.freeSpinsAdded > 0) {
            if (isMega) playMegaWin();
            else if (isScatter) playScatterTrigger();
            else if (isBonus) playBonusTrigger();
            else playHarvest();

            const parts = [];
            if (res.payout > 0) {
              parts.push(
                machine.set === 1
                  ? t("cas.slotWin", { amount: res.payout })
                  : t("cas.slotWinMulti", { lines: res.winningLines?.length || 1, amount: res.payout })
              );
            }
            if (res.freeSpinsAdded > 0) {
              parts.push(t("cas.slotFreeTriggered", { n: res.freeSpinsAdded, mode: modeLabel(res.freeSpinType) }));
            }
            lastMsg = { kind: "win", text: parts.join(" · ") };
            celebratingUntil = Date.now() + (isSet3 && res.freeSpinsAdded > 0 ? 2450 : 1900);
          } else if (isSet3 && fsRound.finishedSummary) {
            playCasinoLoss();
            lastMsg = {
              kind: fsRound.finishedSummary.totalWon > 0 ? "win" : "lose",
              text: t("cas.set3SummaryBody", {
                spins: fsRound.finishedSummary.totalSpins,
                amount: fmtNum(fsRound.finishedSummary.totalWon)
              })
            };
            celebratingUntil = Date.now() + 2100;
          } else {
            playCasinoLoss();
            lastMsg = { kind: "lose", text: t("cas.slotLose") };
          }

          spinning = false;
          if (body.isConnected) {
            api.repaint();
            if (res.payout > 0 || res.freeSpinsAdded > 0 || (isSet3 && fsRound.finishedSummary && fsRound.finishedSummary.totalWon > 0)) {
              playSlotCelebration(body.querySelector(".cas-stage"), {
                set: machine.set,
                payout: res.payout,
                bet: res.bet,
                freeSpinsAdded: res.freeSpinsAdded,
                freeSpinType: res.freeSpinType,
                bonusCount: lastSpinMeta?.bonusCount || 0,
                scatterCount: lastSpinMeta?.scatterCount || 0,
                bonusSummary: isSet3 ? fsRound.finishedSummary : null
              });
            }
          }
        };
      }
    }
  });
}
