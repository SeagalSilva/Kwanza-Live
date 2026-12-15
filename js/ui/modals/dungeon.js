// Dungeon Entrance Hall modal: multi-phase overview, 5-in-5 shortcut floor selector, and run entry/resume.
import { S, energy, equippedTool } from "../../state.js";
import { t, getLang } from "../../i18n.js";
import { esc } from "../../utils.js";
import { getToolSpec } from "../../data/tools.js";
import { getPlayerSkillSummary } from "../../systems/skills.js";
import { openModal, closeModal } from "../modal.js";
import { toast } from "../toast.js";
import { fetchDungeonState, enterDungeonRoomWithRun, markDungeonModalClosed } from "../../world/dungeonRoom.js";

let selectedFloorByPhase = { forest_entrance: 1, crystal_caverns: 11, ember_ruins: 31 };

function getPhaseIcon(phaseId) {
  if (phaseId === "crystal_caverns") return "💎";
  if (phaseId === "ember_ruins") return "🔥";
  return "🌲";
}

function getValidShortcutFloors(phase, maxUnlocked) {
  const startF = Math.max(1, Number(phase.startFloor) || 1);
  const endF = Math.max(startF, Number(phase.endFloor) || (startF + (Number(phase.totalFloors) || 10) - 1));
  const valid = [startF];
  for (let f = Math.ceil(startF / 5) * 5; f <= Math.min(maxUnlocked, endF); f += 5) {
    if (f > startF && f >= 5) valid.push(f);
  }
  return valid;
}

export function openDungeonModal({ me, exitEditFn } = {}) {
  let loading = true;
  let loadError = false;
  let closed = false;

  const api = openModal({
    title: () => `🌲 ${t("place.dungeon")}`,
    events: ["lang"],
    onClose: () => { closed = true; markDungeonModalClosed(me); },
    render(body) {
      if (loading) {
        body.innerHTML = `<div class="dun-loading">${esc(t("loading"))}</div>`;
        return;
      }
      if (loadError) {
        body.innerHTML = `<div class="dun-loading">${esc(t("msg.error"))}</div>`;
        return;
      }
      renderDungeonModal(body, { me, exitEditFn });
    }
  });

  fetchDungeonState().then((state) => {
    if (closed) return;
    loading = false;
    loadError = !state;
    api.repaint();
  });
}

function renderDungeonModal(body, { me, exitEditFn }) {
  const lang = getLang();
  const phases = S.dungeon?.phases || [];
  const activeRun = S.dungeon?.activeRun || null;

  const cardsHtml = phases.map((p) => {
    const phaseName = lang === "en" ? p.nameEn : p.namePt;
    const themeLabel = lang === "en" ? p.themeLabelEn : p.themeLabelPt;
    const desc = lang === "en" ? p.descEn : p.descPt;
    const startF = Math.max(1, Number(p.startFloor) || 1);
    const endF = Math.max(startF, Number(p.endFloor) || (startF + (Number(p.totalFloors) || 10) - 1));

    if (p.comingSoon || !p.unlocked) {
      const lockText = p.comingSoon ? t("dun.comingSoon") : t("dun.milestoneLocked", { floor: startF });
      return `
        <section class="dun-phase-card locked" aria-disabled="true">
          <div class="dun-phase-head">
            <div>
              <h3>${getPhaseIcon(p.id)} ${esc(t("dun.phaseTitle", { n: p.number, name: phaseName }))}</h3>
              <p class="dun-meta">${esc(themeLabel)} · ${esc(t("dun.phaseRange", { start: startF, end: endF, count: p.totalFloors }))} · ${esc(lockText)}</p>
            </div>
            <span class="dun-lock-ico" aria-hidden="true">🔒</span>
          </div>
          <p class="dun-desc">${esc(desc)}</p>
        </section>
      `;
    }

    const maxUnlocked = Math.max(startF, Math.min(endF, Number(p.highestFloor) || startF));
    const validShortcuts = getValidShortcutFloors(p, maxUnlocked);
    const prevChoice = Number(selectedFloorByPhase[p.id]);
    const chosenFloor = validShortcuts.includes(prevChoice)
      ? prevChoice
      : validShortcuts[validShortcuts.length - 1];
    selectedFloorByPhase[p.id] = chosenFloor;

    const floorButtons = Array.from({ length: p.totalFloors }, (_, i) => {
      const f = startF + i;
      const unlocked = f <= maxUnlocked;
      const isShortcut = f === startF || f % 5 === 0;
      const canSelect = unlocked && isShortcut;
      const isSelected = f === chosenFloor;
      const isBoss = f === endF;
      const isFiveShortcut = f % 5 === 0 && f % 10 !== 0;
      const label = isBoss ? `${f} 👑` : isFiveShortcut ? `${f} ⬇️` : `${f}`;
      return `
        <button
          type="button"
          class="dun-floor-btn ${isSelected ? "selected" : ""} ${isBoss ? "boss" : ""} ${unlocked && !isShortcut ? "progress-only" : ""}"
          data-phase="${esc(p.id)}"
          data-floor="${f}"
          ${canSelect ? "" : "disabled"}
        >${label}</button>
      `;
    }).join("");

    const hasRunHere = activeRun && activeRun.phaseId === p.id && activeRun.hp > 0;

    return `
      <section class="dun-phase-card active">
        <div class="dun-phase-head">
          <div>
            <h3>${getPhaseIcon(p.id)} ${esc(t("dun.phaseTitle", { n: p.number, name: phaseName }))}</h3>
            <p class="dun-meta">
              ${esc(themeLabel)} · ${esc(t("dun.phaseRange", { start: startF, end: endF, count: p.totalFloors }))} · ${esc(t("dun.maxUnlocked", { n: maxUnlocked, total: endF }))} · ${esc(t("dun.clearsCount", { n: p.clears || 0 }))}
            </p>
          </div>
        </div>

        <p class="dun-desc">${esc(desc)}</p>

        <div class="dun-floors-label">${esc(t("dun.selectShortcutFloor"))}</div>
        <div class="dun-floor-grid">${floorButtons}</div>
        <p class="dun-shortcut-hint">${esc(t("dun.shortcutRuleHint"))}</p>

        <div class="dun-actions">
          ${hasRunHere ? `
            <button type="button" class="btn ok dun-btn-resume" data-phase="${esc(p.id)}">
              ▶ ${esc(t("dun.resumeFloor", { n: activeRun.floor, hp: activeRun.hp, maxHp: activeRun.maxHp }))}
            </button>
          ` : ""}
          <button type="button" class="btn gold dun-btn-start" data-phase="${esc(p.id)}">
            ⚔️ ${esc(t("dun.enterFloor", { n: chosenFloor }))}
          </button>
        </div>
      </section>
    `;
  }).join("");

  body.innerHTML = `
    <div class="dun-wrap">
      <p class="dun-intro">${esc(t("dun.introDesc"))}</p>
      ${cardsHtml}
    </div>
  `;

  body.querySelectorAll(".dun-floor-btn:not([disabled])").forEach((btn) => {
    btn.onclick = () => {
      const pid = btn.dataset.phase;
      const fl = Number(btn.dataset.floor) || 1;
      selectedFloorByPhase[pid] = fl;
      renderDungeonModal(body, { me, exitEditFn });
    };
  });

  body.querySelectorAll(".dun-btn-resume").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      const entered = await launchRun(btn.dataset.phase, undefined, { me, exitEditFn });
      if (!entered && btn.isConnected) btn.disabled = false;
    };
  });

  body.querySelectorAll(".dun-btn-start").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      const pid = btn.dataset.phase;
      const phaseObj = phases.find((x) => x.id === pid);
      const fl = selectedFloorByPhase[pid] || phaseObj?.startFloor || 1;
      const entered = await launchRun(pid, fl, { me, exitEditFn });
      if (!entered && btn.isConnected) btn.disabled = false;
    };
  });
}

async function launchRun(phaseId, startFloor, { me, exitEditFn }) {
  try {
    const curEnergy = energy().current;
    if (curEnergy < 30) {
      toast(t("dun.notEnoughEnergy"), "bad");
      return false;
    }

    const swordId = equippedTool("sword");
    const armorId = equippedTool("armor");
    const swordSpec = getToolSpec(swordId, "sword");
    const armorSpec = getToolSpec(armorId, "armor");
    const skills = getPlayerSkillSummary();
    const payload = {
      uid: S.uid,
      name: S.profile?.username || "Jogador",
      phaseId,
      energyCurrent: curEnergy,
      gearBonus: {
        swordPower: swordSpec?.power || 0,
        armorPower: armorSpec?.power || 0,
        swordId: swordId || "",
        armorId: armorId || "",
        maxHpBonus: skills.maxHpBonus || 0,
        attackDmgBonus: skills.attackDmgBonus || 0,
        critChancePct: skills.critChancePct || 0,
        cookingHealBonus: skills.cookingHealBonus || 0
      }
    };
    if (startFloor !== undefined) payload.startFloor = startFloor;

    const res = await fetch("/api/dungeon/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.activeRun) {
      toast(data.error || t("msg.error"), "bad");
      return false;
    }
    S.dungeon.phases = data.phases || S.dungeon.phases;
    S.dungeon.activeRun = data.activeRun;
    S.dungeon.floorDrops = data.floorDrops || [];
    closeModal();
    enterDungeonRoomWithRun(me, data.activeRun, exitEditFn, data.floorDrops || []);
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}
