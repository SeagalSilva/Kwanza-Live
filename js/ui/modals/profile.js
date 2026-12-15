// Player Profile & 6-Slot Equipment Modal (opened when clicking the HUD character portrait).
import { S, inv, equippedTool, energy, getLocalEquippedGear } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { sanitizeLook } from "../../data/character.js";
import { getToolSpec, listOwnedToolVariants, getToolMaxDurability } from "../../data/tools.js";
import { BACKPACK_IDS, getBackpackSpec, getEncumbranceState, formatWeightKg } from "../../data/weight.js";
import { RARITIES, TOOL_CLASSES } from "../../data/skills.js";
import { itemIcon, itemName } from "../../data/items.js";
import { svgUiIcon } from "../../data/icons.js";
import { equipTool, unequipTool, fetchToolDurabilityMap } from "../../systems/blacksmith.js";
import { getPlayerSkillSummary } from "../../systems/skills.js";
import { drawCharacter } from "../../world/character.js";
import { openModal } from "../modal.js";

const EQUIP_SLOTS = [
  { cat: "backpack", labelKey: "profile.slot.backpack", emptyEmoji: "🎒" },
  { cat: "pickaxe",  labelKey: "profile.slot.pickaxe",  emptyEmoji: "⛏️" },
  { cat: "axe",      labelKey: "profile.slot.axe",      emptyEmoji: "🪓" },
  { cat: "rod",      labelKey: "profile.slot.rod",      emptyEmoji: "🎣" },
  { cat: "sword",    labelKey: "profile.slot.sword",    emptyEmoji: "⚔️" },
  { cat: "armor",    labelKey: "profile.slot.armor",    emptyEmoji: "🛡️" }
];

export function openProfileModal() {
  let cachedDurabilityMap = null;
  let durabilityPromise = null;
  let renderSeq = 0;

  openModal({
    icon: () => svgUiIcon("profile"),
    title: () => t("profile.title"),
    events: ["save", "lang", "durability"],
    shouldRepaint: (evt) => {
      if (evt === "save" || evt === "durability") {
        cachedDurabilityMap = null;
        durabilityPromise = null;
      }
      return true;
    },
    async render(body) {
      if (!S.profile) return;
      const seq = ++renderSeq;
      const eqToolIds = EQUIP_SLOTS
        .filter((s) => s.cat !== "backpack")
        .map((s) => equippedTool(s.cat))
        .filter(Boolean);
      if (cachedDurabilityMap === null) {
        if (!durabilityPromise) {
          durabilityPromise = fetchToolDurabilityMap(eqToolIds)
            .catch(() => ({}))
            .then((fetched) => {
              cachedDurabilityMap = fetched || {};
              durabilityPromise = null;
              return cachedDurabilityMap;
            });
        }
        await durabilityPromise;
        if (seq !== renderSeq || !body.isConnected) return;
      }
      const durabilityMap = cachedDurabilityMap || {};
      const invMap = S.save?.inv || {};
      const skills = getPlayerSkillSummary();
      const en = energy();
      const enc = getEncumbranceState(invMap, equippedTool("backpack"), skills.carryCapacityBonusKg || 0);

      const swordSpec = getToolSpec(equippedTool("sword"), "sword");
      const armorSpec = getToolSpec(equippedTool("armor"), "armor");
      const rodSpec = getToolSpec(equippedTool("rod"), "rod");

      const baseAtkMin = 16 + (skills.attackDmgBonus || 0) + (swordSpec ? swordSpec.power * 3 : 0);
      const baseAtkMax = 24 + (skills.attackDmgBonus || 0) + (swordSpec ? swordSpec.power * 4 : 0);
      const armorDef = armorSpec ? armorSpec.power * 2 : 0;
      const totalHp = 100 + (skills.maxHpBonus || 0) + (armorSpec ? armorSpec.power * 8 : 0);
      const xpPct = Math.min(100, Math.round((skills.xp / Math.max(1, skills.nextXp)) * 100));

      const slotsHtml = EQUIP_SLOTS.map(({ cat, labelKey, emptyEmoji }) => {
        const eqId = equippedTool(cat);
        let curHtml = `<div class="prof-slot-empty">${emptyEmoji} <span>${esc(t("profile.emptySlot"))}</span></div>`;
        let owned = [];

        if (cat === "backpack") {
          const bpSpec = eqId ? getBackpackSpec(eqId) : null;
          owned = BACKPACK_IDS
            .filter((id) => inv(id) > 0)
            .map((id) => ({ itemId: id, spec: getBackpackSpec(id) }))
            .filter((entry) => !!entry.spec);

          if (bpSpec) {
            curHtml = `
              <div class="prof-slot-eq">
                <span class="ico-lg">${itemIcon(bpSpec.id)}</span>
                <div class="grow">
                  <div><b style="color:${bpSpec.trimColor};">${esc(t(bpSpec.i18nKey))}</b></div>
                  <small>${esc(t("inv.bonusKg", { kg: bpSpec.bonusKg }))}</small>
                </div>
                <button class="btn small alt" data-prof-uneq="backpack" type="button">${esc(t("profile.unequip"))}</button>
              </div>`;
          }
        } else {
          const eqSpec = eqId ? getToolSpec(eqId, cat) : null;
          owned = listOwnedToolVariants(invMap, cat);
          if (eqSpec) {
            const rar = RARITIES[eqSpec.rarity] || RARITIES.common;
            const cls = TOOL_CLASSES[eqSpec.itemClass] || TOOL_CLASSES.C;
            const maxDur = getToolMaxDurability(eqSpec.id);
            const dur = durabilityMap[eqSpec.id] || { current: maxDur, max: maxDur, broken: false };
            const durText = dur.broken
              ? `<span style="color:#ef4444; font-weight:700;">💔 ${esc(t("inv.broken"))}</span>`
              : `<span style="color:var(--mut);">🔧 ${dur.current}/${dur.max}</span>`;
            curHtml = `
              <div class="prof-slot-eq">
                <span class="ico-lg">${itemIcon(eqSpec.id)}</span>
                <div class="grow">
                  <div>
                    <b style="color:${rar.color};">${esc(t(eqSpec.i18nKey))}</b>
                    <span class="inv-tag" style="color:${rar.color}; border-color:${rar.border};">${esc(t(rar.i18nKey))}</span>
                    <span class="inv-tag" style="color:${cls.color}; border-color:${cls.color};">${esc(eqSpec.itemClass)}</span>
                  </div>
                  <small>${esc(t("smith.statsLine", { power: eqSpec.power, save: eqSpec.energySave, bonus: eqSpec.lootBonusPct }))} · ${durText}</small>
                </div>
                <button class="btn small alt" data-prof-uneq="${cat}" type="button">${esc(t("profile.unequip"))}</button>
              </div>`;
          }
        }

        const otherChoices = owned.filter((o) => o.itemId !== eqId);
        const selectHtml = owned.length ? `
          <div class="prof-slot-swap">
            <select data-prof-sel="${cat}" ${otherChoices.length === 0 ? "disabled" : ""}>
              ${otherChoices.length
                ? otherChoices.map((o) => cat === "backpack"
                  ? `<option value="${esc(o.itemId)}">${esc(itemName(o.itemId))} (+${o.spec.bonusKg} KG)</option>`
                  : `<option value="${esc(o.itemId)}">${esc(itemName(o.itemId))} (⚡-${o.spec.energySave} · +${o.spec.power})</option>`).join("")
                : `<option value="">${esc(eqId ? t("inv.equipped") : t("profile.noOwnedForSlot"))}</option>`}
            </select>
            <button class="btn small gold" data-prof-eq="${cat}" type="button" ${otherChoices.length === 0 ? "disabled" : ""}>${esc(t("inv.equip"))}</button>
          </div>` : `<small class="muted" style="padding:2px 0;">${esc(t("profile.noOwnedForSlot"))}</small>`;

        return `
          <div class="prof-slot-card">
            <div class="prof-slot-head">
              <b>${esc(t(labelKey))}</b>
            </div>
            ${curHtml}
            ${selectHtml}
          </div>`;
      }).join("");

      body.innerHTML = `
        <div class="prof-hero">
          <div class="prof-avatar-wrap">
            <canvas id="prof-char-canvas" width="96" height="108"></canvas>
          </div>
          <div class="prof-hero-info">
            <div class="prof-name-row">
              <strong>${esc(S.profile.username)}</strong>
              <span class="prof-lvl-pill">${esc(t("skills.levelLabel", { level: skills.level }))}</span>
            </div>
            <div class="sk-xp-bar" title="${fmtNum(skills.xp)} / ${fmtNum(skills.nextXp)} XP">
              <div class="sk-xp-fill" style="width:${xpPct}%;"></div>
            </div>
            <small class="muted" style="padding:0; font-size:11.5px;">⚡ ${en.current}/${en.max} · ⭐ ${fmtNum(skills.xp)}/${fmtNum(skills.nextXp)} XP</small>
            <div class="prof-stats-row">
              <span class="prof-stat-pill">❤️ HP: <b>${totalHp}</b></span>
              <span class="prof-stat-pill">⚔️ ATK: <b>${baseAtkMin}-${baseAtkMax}</b></span>
              <span class="prof-stat-pill">🛡️ DEF: <b>+${armorDef}</b></span>
              <span class="prof-stat-pill">⚖️ <b>${esc(formatWeightKg(enc.totalKg))} / ${esc(formatWeightKg(enc.capacityKg))}</b></span>
              <span class="prof-stat-pill">💥 CRIT: <b>${24 + (skills.critChancePct || 0)}%</b></span>
              <span class="prof-stat-pill">🍀 ${esc(t("skills.luckShort"))}: <b>${skills.luckPct}%</b></span>
              <span class="prof-stat-pill">🎣 ${esc(t("skills.fishBonusShort"))}: <b>+${rodSpec ? rodSpec.lootBonusPct + (skills.fishingBonusPct || 0) : (skills.fishingBonusPct || 0)}%</b></span>
            </div>
          </div>
        </div>
        <h3>${esc(t("profile.equipment"))}</h3>
        <div class="prof-slots-grid">${slotsHtml}</div>`;

      const canvas = body.querySelector("#prof-char-canvas");
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawCharacter(ctx, canvas.width / 2, canvas.height - 10, sanitizeLook(S.profile.look), {
          dir: "down",
          phase: 0,
          moving: false,
          scale: 2.35,
          equipped: getLocalEquippedGear()
        });
      }

      body.onclick = async (e) => {
        const uneqBtn = e.target.closest("[data-prof-uneq]");
        if (uneqBtn && !uneqBtn.disabled) {
          uneqBtn.disabled = true;
          try { await unequipTool(uneqBtn.dataset.profUneq); } finally { if (uneqBtn.isConnected) uneqBtn.disabled = false; }
          return;
        }
        const eqBtn = e.target.closest("[data-prof-eq]");
        if (eqBtn && !eqBtn.disabled) {
          const cat = eqBtn.dataset.profEq;
          const sel = body.querySelector(`[data-prof-sel="${cat}"]`);
          const toolId = sel?.value;
          if (!toolId) return;
          eqBtn.disabled = true;
          try { await equipTool(toolId); } finally { if (eqBtn.isConnected) eqBtn.disabled = false; }
        }
      };
    }
  });
}
