// Redesigned RPG Inventory with 8-direction live character preview,
// weight encumbrance gauge (10 KG base + backpacks), 6 equipped gear slots,
// category filters, and drop-to-ground controls.
import { S, inv, selectSeed, equippedTool, getLocalEquippedGear } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { sanitizeLook } from "../../data/character.js";
import { CROP_IDS } from "../../data/crops.js";
import { ORE_IDS, WOOD_IDS, ANIMAL_PRODUCT_IDS, FISH_IDS } from "../../data/resources.js";
import { DISH_IDS } from "../../data/dishes.js";
import { FOOD_ITEM_IDS, getConsumableSpec } from "../../data/consumables.js";
import { listOwnedToolVariants, listOwnedPartVariants, getToolMaxDurability } from "../../data/tools.js";
import { RARITIES, TOOL_CLASSES } from "../../data/skills.js";
import { seedId, cropItemId, itemIcon, itemName } from "../../data/items.js";
import { svgUiIcon } from "../../data/icons.js";
import {
  BACKPACKS,
  BACKPACK_IDS,
  getBackpackSpec,
  getItemWeightKg,
  formatWeightKg,
  getEncumbranceState
} from "../../data/weight.js";
import { CHAR_DIRS, drawCharacter } from "../../world/character.js";
import { equipTool, unequipTool, fetchToolDurabilityMap } from "../../systems/blacksmith.js";
import { consumeInventoryItem } from "../../systems/consumables.js";
import { getPlayerSkillSummary } from "../../systems/skills.js";
import { dropItemToGround } from "../../systems/groundDrops.js";
import { toast } from "../toast.js";
import { openModal } from "../modal.js";

const EQUIP_SLOTS = [
  { cat: "backpack", labelKey: "profile.slot.backpack", empty: "🎒" },
  { cat: "sword", labelKey: "profile.slot.sword", empty: "⚔️" },
  { cat: "armor", labelKey: "profile.slot.armor", empty: "🛡️" },
  { cat: "pickaxe", labelKey: "profile.slot.pickaxe", empty: "⛏️" },
  { cat: "axe", labelKey: "profile.slot.axe", empty: "🪓" },
  { cat: "rod", labelKey: "profile.slot.rod", empty: "🎣" }
];

const DIR_LABELS = {
  down: "↓",
  "down-left": "↙",
  left: "←",
  "up-left": "↖",
  up: "↑",
  "up-right": "↗",
  right: "→",
  "down-right": "↘"
};

function getInventoryRenderSignature() {
  const invObj = S.save?.inv || {};
  const toolsObj = S.save?.tools || {};
  const invSig = Object.keys(invObj)
    .filter((k) => (Number(invObj[k]) || 0) > 0)
    .sort()
    .map((k) => `${k}:${invObj[k]}`)
    .join(",");
  const toolSig = EQUIP_SLOTS.map((s) => `${s.cat}:${toolsObj[s.cat] || ""}`).join(",");
  const capBonus = getPlayerSkillSummary().carryCapacityBonusKg || 0;
  return `${invSig}|${toolSig}|sel:${S.selectedSeed || ""}|cap:${capBonus}`;
}

export function openInventory() {
  let activeCat = "all";
  let previewDirIdx = 0;
  let previewMoving = false;
  let renderSeq = 0;
  let lastRenderedSig = null;
  let cachedDurabilityMap = null;
  let durabilityPromise = null;
  const dropQtyMap = new Map();

  openModal({
    icon: () => svgUiIcon("inv"),
    title: () => t("inv.title"),
    wide: true,
    events: ["save", "lang", "selected", "durability"],
    shouldRepaint: (evt) => {
      if (evt === "lang" || evt === "selected") return true;
      if (evt === "durability") {
        cachedDurabilityMap = null;
        durabilityPromise = null;
        return true;
      }
      if (evt === "save") {
        const nextSig = getInventoryRenderSignature();
        if (nextSig === lastRenderedSig) return false;
        cachedDurabilityMap = null;
        durabilityPromise = null;
        return true;
      }
      return true;
    },
    async render(body, api) {
      const seq = ++renderSeq;
      lastRenderedSig = getInventoryRenderSignature();

      const invMap = S.save?.inv || {};
      if (cachedDurabilityMap === null) {
        if (!durabilityPromise) {
          const ownedToolIds = listOwnedToolVariants(invMap).map((v) => v.itemId);
          durabilityPromise = fetchToolDurabilityMap(ownedToolIds)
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

      const wornBpId = equippedTool("backpack");
      const skills = getPlayerSkillSummary();
      const enc = getEncumbranceState(invMap, wornBpId, skills.carryCapacityBonusKg || 0);
      const wornBpSpec = getBackpackSpec(wornBpId);
      const gearSnapshot = getLocalEquippedGear();

      // Build unified item entries per category
      const gearItems = [];
      for (const bpId of BACKPACK_IDS) {
        const qty = inv(bpId);
        if (qty < 1) continue;
        gearItems.push({ kind: "backpack", itemId: bpId, qty, spec: BACKPACKS[bpId] });
      }
      for (const entry of listOwnedToolVariants(invMap)) {
        gearItems.push({ kind: "tool", ...entry });
      }

      const partItems = listOwnedPartVariants(invMap).map((entry) => ({
        kind: "part",
        ...entry
      }));

      const foodItems = [];
      for (const fId of [...FOOD_ITEM_IDS, ...DISH_IDS]) {
        const qty = inv(fId);
        if (qty > 0) foodItems.push({ kind: "food", itemId: fId, qty });
      }

      const cropItems = [];
      for (const crop of CROP_IDS) {
        const sId = seedId(crop);
        if (inv(sId) > 0) cropItems.push({ kind: "seed", itemId: sId, qty: inv(sId), crop });
      }
      for (const crop of CROP_IDS) {
        const cId = cropItemId(crop);
        if (inv(cId) > 0) cropItems.push({ kind: "crop", itemId: cId, qty: inv(cId), crop });
      }

      const resourceItems = [];
      for (const rId of [...ANIMAL_PRODUCT_IDS, ...ORE_IDS, ...WOOD_IDS, ...FISH_IDS]) {
        const qty = inv(rId);
        if (qty > 0) resourceItems.push({ kind: "resource", itemId: rId, qty });
      }

      const edibleEntries = [
        ...foodItems,
        ...cropItems.filter((e) => getConsumableSpec(e.itemId)),
        ...resourceItems.filter((e) => getConsumableSpec(e.itemId))
      ];

      const allItems = [...gearItems, ...foodItems, ...resourceItems, ...cropItems, ...partItems];
      const countByCat = {
        all: allItems.length,
        gear: gearItems.length,
        food: edibleEntries.length,
        resources: resourceItems.length,
        crops: cropItems.length,
        parts: partItems.length
      };
      const visibleItems = activeCat === "gear"
        ? gearItems
        : activeCat === "food"
          ? edibleEntries
          : activeCat === "resources"
            ? resourceItems
            : activeCat === "crops"
              ? cropItems
              : activeCat === "parts"
                ? partItems
                : allItems;

      // Weight bar & status color
      const barPct = Math.max(0, Math.min(100, Math.round((enc.percent / 300) * 100)));
      const weightColor = enc.status === "immobilized"
        ? "#ef4444"
        : enc.status === "overweight"
          ? "#f97316"
          : enc.status === "heavy"
            ? "#f5c518"
            : "#22c55e";
      const statusText = enc.status === "immobilized"
        ? t("inv.weightStatusImmobilized")
        : enc.status === "overweight"
          ? t("inv.weightStatusSlow", { spd: Math.round(enc.speedMultiplier * 100) })
          : enc.status === "heavy"
            ? t("inv.weightStatusHeavy")
            : t("inv.weightStatusNormal");

      // Equipment matrix
      const equipSlotsHtml = EQUIP_SLOTS.map((slot) => {
        const eqId = equippedTool(slot.cat);
        const eqName = eqId ? itemName(eqId) : t("inv.slotEmpty");
        return `
          <div class="inv-equip-slot ${eqId ? "is-filled" : ""}">
            <div class="inv-equip-ico">${eqId ? itemIcon(eqId) : `<span>${slot.empty}</span>`}</div>
            <div class="inv-equip-meta">
              <span class="inv-equip-cat">${esc(t(slot.labelKey))}</span>
              <strong title="${esc(eqName)}">${esc(eqName)}</strong>
            </div>
            ${eqId ? `<button class="inv-slot-uneq" data-uneq="${esc(slot.cat)}" type="button" title="${esc(t("profile.unequip"))}">×</button>` : ""}
          </div>`;
      }).join("");

      const renderDropBar = (itemId, maxQty) => {
        const savedVal = dropQtyMap.get(itemId);
        const curQty = Math.max(1, Math.min(maxQty, Math.floor(Number(savedVal) || 1)));
        dropQtyMap.set(itemId, curQty);
        return `
          <div class="inv-drop-bar">
            <input
              class="inv-qty-input"
              type="number"
              min="1"
              max="${maxQty}"
              step="1"
              value="${curQty}"
              data-drop-qty="${esc(itemId)}"
              aria-label="${esc(t("inv.dropBtn"))}"
            />
            ${maxQty > 1 ? `<button class="btn small alt inv-max-btn" data-drop-max="${esc(itemId)}" data-max="${maxQty}" type="button">${esc(t("inv.dropMax"))}</button>` : ""}
            <button class="btn small alt inv-drop-btn" data-drop-btn="${esc(itemId)}" type="button">📦 ${esc(t("inv.dropBtn"))}</button>
          </div>`;
      };

      const renderItemCard = (entry) => {
        const { itemId, qty, kind } = entry;
        const unitKg = getItemWeightKg(itemId);
        const isWornBp = kind === "backpack" && wornBpId === itemId;
        const countedQty = isWornBp ? Math.max(0, qty - 1) : qty;
        const totalKg = Math.round(unitKg * countedQty * 100) / 100;

        if (kind === "backpack") {
          const bp = entry.spec;
          return `
            <article class="inv-card is-gear">
              <div class="inv-card-top">
                <div class="inv-card-ico">${itemIcon(itemId)}</div>
                <div class="inv-card-info">
                  <div class="inv-card-title">
                    <strong style="color:${bp.trimColor};">${esc(t(bp.i18nKey))}</strong>
                    <span class="inv-qty-num">×${fmtNum(qty)}</span>
                  </div>
                  <div class="inv-card-sub">${esc(t("inv.bonusKg", { kg: bp.bonusKg }))}${isWornBp ? ` · ${esc(t("inv.wornFree"))}` : ""}</div>
                  <div class="inv-card-weights">
                    <span>⚖️ ${esc(t("inv.unitWeight", { w: formatWeightKg(unitKg) }))}</span>
                    <span>${esc(t("inv.totalWeight", { w: formatWeightKg(totalKg) }))}</span>
                  </div>
                </div>
              </div>
              <div class="inv-card-actions">
                ${isWornBp
                  ? `<button class="btn small gold" data-uneq="backpack" type="button">★ ${esc(t("inv.equipped"))}</button>`
                  : `<button class="btn small" data-eq="${esc(itemId)}" type="button">${esc(t("inv.equip"))}</button>`}
                ${renderDropBar(itemId, qty)}
              </div>
            </article>`;
        }

        if (kind === "tool") {
          const { spec } = entry;
          const isEq = equippedTool(spec.category) === itemId;
          const rar = RARITIES[spec.rarity] || RARITIES.common;
          const cls = TOOL_CLASSES[spec.itemClass] || TOOL_CLASSES.F;
          const maxDur = getToolMaxDurability(itemId);
          const dur = durabilityMap[itemId] || { current: maxDur, max: maxDur, broken: false };
          const pct = Math.max(0, Math.min(100, Math.round((dur.current / (dur.max || maxDur)) * 100)));
          const barColor = dur.broken ? "#ef4444" : pct < 30 ? "#f59e0b" : "#22c55e";

          return `
            <article class="inv-card is-gear">
              <div class="inv-card-top">
                <div class="inv-card-ico">${itemIcon(itemId)}</div>
                <div class="inv-card-info">
                  <div class="inv-card-title">
                    <strong style="color:${rar.color};">${esc(t(spec.i18nKey))}</strong>
                    <span class="inv-qty-num">×${fmtNum(qty)}</span>
                  </div>
                  <div class="inv-card-sub">
                    <span style="color:${rar.color};">${esc(t(rar.i18nKey))}</span> ·
                    <span style="color:${cls.color};">${esc(t("smith.classShort", { cls: spec.itemClass }))}</span>
                  </div>
                  <div class="inv-card-stats">${esc(t("smith.statsLine", { power: spec.power, save: spec.energySave, bonus: spec.lootBonusPct }))}</div>
                  <div class="inv-dur-row">
                    <div class="inv-dur-track"><div class="inv-dur-fill" style="width:${pct}%; background:${barColor};"></div></div>
                    <span class="inv-dur-txt" style="color:${dur.broken ? "#ef4444" : "var(--mut)"};">
                      ${dur.broken ? `${esc(t("inv.broken"))}` : `${dur.current}/${dur.max}`}
                    </span>
                  </div>
                  <div class="inv-card-weights">
                    <span>⚖️ ${esc(t("inv.unitWeight", { w: formatWeightKg(unitKg) }))}</span>
                    <span>${esc(t("inv.totalWeight", { w: formatWeightKg(totalKg) }))}</span>
                  </div>
                </div>
              </div>
              <div class="inv-card-actions">
                <div class="inv-gear-btns">
                  <button class="btn small alt" data-repair-hint="${esc(itemId)}" type="button" title="${esc(t("smith.repairVisitHint"))}">🛠️</button>
                  ${isEq
                    ? `<button class="btn small gold" data-uneq="${esc(spec.category)}" type="button">★ ${esc(t("inv.equipped"))}</button>`
                    : `<button class="btn small" data-eq="${esc(itemId)}" type="button">${esc(t("inv.equip"))}</button>`}
                </div>
                ${renderDropBar(itemId, qty)}
              </div>
            </article>`;
        }

        if (kind === "part") {
          const { spec } = entry;
          const rar = RARITIES[spec.rarity] || RARITIES.common;
          return `
            <article class="inv-card">
              <div class="inv-card-top">
                <div class="inv-card-ico">${itemIcon(itemId)}</div>
                <div class="inv-card-info">
                  <div class="inv-card-title">
                    <strong style="color:${rar.color};">${esc(t(spec.i18nKey))}</strong>
                    <span class="inv-qty-num">×${fmtNum(qty)}</span>
                  </div>
                  <div class="inv-card-sub" style="color:${rar.color};">${esc(t(rar.i18nKey))}</div>
                  <div class="inv-card-weights">
                    <span>⚖️ ${esc(t("inv.unitWeight", { w: formatWeightKg(unitKg) }))}</span>
                    <span>${esc(t("inv.totalWeight", { w: formatWeightKg(totalKg) }))}</span>
                  </div>
                </div>
              </div>
              <div class="inv-card-actions">
                ${renderDropBar(itemId, qty)}
              </div>
            </article>`;
        }

        const isSeed = kind === "seed";
        const sel = isSeed && S.selectedSeed === entry.crop;
        const edibleSpec = getConsumableSpec(itemId);
        const cookBonus = edibleSpec?.kind === "dish" ? (skills.cookingHealBonus || 0) : 0;
        const edibleEnergy = edibleSpec ? edibleSpec.energyGain + cookBonus : 0;
        const edibleHp = edibleSpec ? edibleSpec.hpGain + cookBonus : 0;
        return `
          <article class="inv-card">
            <div class="inv-card-top">
              <div class="inv-card-ico">${itemIcon(itemId)}</div>
              <div class="inv-card-info">
                <div class="inv-card-title">
                  <strong>${esc(itemName(itemId))}</strong>
                  <span class="inv-qty-num">×${fmtNum(qty)}</span>
                </div>
                ${edibleSpec ? `<div class="inv-card-sub" style="color:var(--ok);">⚡ +${edibleEnergy} · ❤️ +${edibleHp}</div>` : ""}
                <div class="inv-card-weights">
                  <span>⚖️ ${esc(t("inv.unitWeight", { w: formatWeightKg(unitKg) }))}</span>
                  <span>${esc(t("inv.totalWeight", { w: formatWeightKg(totalKg) }))}</span>
                </div>
              </div>
            </div>
            <div class="inv-card-actions">
              ${isSeed ? `<button class="btn small ${sel ? "gold" : ""}" data-sel="${esc(entry.crop)}" type="button">${sel ? "✔" : esc(t("inv.use"))}</button>` : ""}
              ${edibleSpec ? `<button class="btn small gold" data-eat="${esc(itemId)}" type="button">🍽️ ${esc(t("inv.eatBtn"))}</button>` : ""}
              ${renderDropBar(itemId, qty)}
            </div>
          </article>`;
      };

      const curDir = CHAR_DIRS[previewDirIdx] || "down";

      body.innerHTML = `
        <section class="inv-dashboard">
          <div class="inv-char-stage">
            <canvas id="inv-char-canvas" width="128" height="140"></canvas>
            <div class="inv-char-controls">
              <button class="btn small alt" id="inv-dir-prev" type="button" aria-label="Turn left">◀</button>
              <button class="btn small alt" id="inv-walk-toggle" type="button">${previewMoving ? `⏸ ${esc(t("inv.idleBtn"))}` : `🚶 ${esc(t("inv.walkBtn"))}`}</button>
              <button class="btn small alt" id="inv-dir-next" type="button" aria-label="Turn right">▶</button>
            </div>
            <div class="inv-dir-readout">${esc(t("inv.dirLabel"))}: <b id="inv-dir-txt">${DIR_LABELS[curDir] || "↓"} ${esc(curDir)}</b></div>
          </div>

          <div class="inv-telemetry-col">
            <div class="inv-weight-card is-${enc.status}">
              <div class="inv-weight-head">
                <strong>⚖️ ${esc(t("inv.weightTitle"))}</strong>
                <span class="inv-weight-nums">
                  <b style="color:${weightColor};">${esc(formatWeightKg(enc.totalKg))}</b> / ${esc(formatWeightKg(enc.capacityKg))}
                  <small>(${enc.percent}%)</small>
                </span>
              </div>
              <div class="inv-weight-track" title="100% = ${esc(formatWeightKg(enc.capacityKg))} · 300% = ${esc(formatWeightKg(enc.capacityKg * 3))}">
                <div class="inv-weight-fill" style="width:${barPct}%; background:${weightColor};"></div>
                <span class="inv-weight-tick" title="100%"></span>
              </div>
              <div class="inv-weight-foot">
                <span style="color:${weightColor};">${esc(statusText)}</span>
                <small>${wornBpSpec ? `🎒 ${esc(t(wornBpSpec.i18nKey))}` : `🎒 10 kg base`}</small>
              </div>
            </div>

            <div class="inv-slots-wrap">
              <div class="inv-slots-title">${esc(t("inv.slotsTitle"))}</div>
              <div class="inv-equip-grid">${equipSlotsHtml}</div>
            </div>
          </div>
        </section>

        <nav class="inv-filter-bar" role="tablist">
          ${[
            ["all", t("inv.tabAll")],
            ["gear", t("inv.tabGear")],
            ["food", t("inv.tabFood")],
            ["resources", t("inv.tabResources")],
            ["crops", t("inv.tabCrops")],
            ["parts", t("inv.tabParts")]
          ].map(([catKey, label]) => `
            <button class="inv-filter-btn ${activeCat === catKey ? "on" : ""}" data-cat="${catKey}" type="button">
              ${esc(label)} <span class="inv-filter-cnt">${fmtNum(countByCat[catKey] || 0)}</span>
            </button>
          `).join("")}
        </nav>

        <section class="inv-grid">
          ${visibleItems.length
            ? visibleItems.map(renderItemCard).join("")
            : `<p class="muted inv-empty-msg">${esc(t("inv.emptyFilter"))}</p>`}
        </section>

        <p class="muted small-note">${esc(t("inv.dropNote"))} · ${esc(t("inv.tip"))}</p>
      `;

      const updateDirReadout = () => {
        const d = CHAR_DIRS[previewDirIdx] || "down";
        const dirEl = body.querySelector("#inv-dir-txt");
        if (dirEl) dirEl.textContent = `${DIR_LABELS[d] || "↓"} ${d}`;
        const walkBtn = body.querySelector("#inv-walk-toggle");
        if (walkBtn) walkBtn.textContent = previewMoving ? `⏸ ${t("inv.idleBtn")}` : `🚶 ${t("inv.walkBtn")}`;
      };

      // Animated 8-dir character canvas with live equipped gear
      const canvas = body.querySelector("#inv-char-canvas");
      if (canvas) {
        const ctx = canvas.getContext("2d");
        const look = sanitizeLook(S.profile?.look);
        let rafId = 0;
        let lastTs = performance.now();
        let phase = 0;

        const drawFrame = (now) => {
          if (!canvas.isConnected) return;
          const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
          lastTs = now;
          if (previewMoving) phase += dt * 9.5;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          drawCharacter(ctx, canvas.width / 2, canvas.height - 14, look, {
            dir: CHAR_DIRS[previewDirIdx] || "down",
            phase,
            moving: previewMoving,
            scale: 2.85,
            equipped: gearSnapshot
          });
          rafId = requestAnimationFrame(drawFrame);
        };
        rafId = requestAnimationFrame(drawFrame);
        api.onCleanup(() => cancelAnimationFrame(rafId));
      }

      body.oninput = (e) => {
        const inp = e.target.closest("[data-drop-qty]");
        if (!inp) return;
        const max = Math.max(1, Math.floor(Number(inp.max) || 1));
        const val = Math.max(1, Math.min(max, Math.floor(Number(inp.value) || 1)));
        dropQtyMap.set(inp.dataset.dropQty, val);
      };

      body.onclick = async (e) => {
        if (e.target.closest("#inv-dir-prev")) {
          previewDirIdx = (previewDirIdx - 1 + CHAR_DIRS.length) % CHAR_DIRS.length;
          updateDirReadout();
          return;
        }
        if (e.target.closest("#inv-dir-next")) {
          previewDirIdx = (previewDirIdx + 1) % CHAR_DIRS.length;
          updateDirReadout();
          return;
        }
        if (e.target.closest("#inv-walk-toggle")) {
          previewMoving = !previewMoving;
          updateDirReadout();
          return;
        }

        const catBtn = e.target.closest("[data-cat]");
        if (catBtn) {
          activeCat = catBtn.dataset.cat;
          api.repaint();
          return;
        }

        const maxBtn = e.target.closest("[data-drop-max]");
        if (maxBtn) {
          const itemId = maxBtn.dataset.dropMax;
          const maxQty = Math.max(1, Math.floor(Number(maxBtn.dataset.max) || 1));
          dropQtyMap.set(itemId, maxQty);
          const inp = body.querySelector(`[data-drop-qty="${CSS.escape(itemId)}"]`);
          if (inp) inp.value = String(maxQty);
          return;
        }

        const dropBtn = e.target.closest("[data-drop-btn]");
        if (dropBtn && !dropBtn.disabled) {
          const itemId = dropBtn.dataset.dropBtn;
          const inp = body.querySelector(`[data-drop-qty="${CSS.escape(itemId)}"]`);
          const maxQty = Math.max(1, inv(itemId));
          const qty = Math.max(1, Math.min(maxQty, Math.floor(Number(inp?.value || dropQtyMap.get(itemId) || 1))));
          dropBtn.disabled = true;
          try {
            const ok = await dropItemToGround(itemId, qty);
            if (ok) dropQtyMap.delete(itemId);
          } finally {
            if (dropBtn.isConnected) dropBtn.disabled = false;
          }
          return;
        }

        const b = e.target.closest("[data-sel]");
        if (b) { selectSeed(b.dataset.sel); return; }

        const eatBtn = e.target.closest("[data-eat]");
        if (eatBtn && !eatBtn.disabled) {
          eatBtn.disabled = true;
          try { await consumeInventoryItem(eatBtn.dataset.eat); } finally { if (eatBtn.isConnected) eatBtn.disabled = false; }
          return;
        }

        const repairHint = e.target.closest("[data-repair-hint]");
        if (repairHint) {
          toast(t("smith.repairMustVisitBlacksmith"), "info", 4200);
          return;
        }

        const eq = e.target.closest("[data-eq]");
        if (eq && !eq.disabled) {
          eq.disabled = true;
          try { await equipTool(eq.dataset.eq); } finally { if (eq.isConnected) eq.disabled = false; }
          return;
        }

        const uneq = e.target.closest("[data-uneq]");
        if (uneq && !uneq.disabled) {
          uneq.disabled = true;
          try { await unequipTool(uneq.dataset.uneq); } finally { if (uneq.isConnected) uneq.disabled = false; }
        }
      };
    }
  });
}
