// Separated Blacksmith Station Modals:
// 1. openBlacksmithPartsModal()    -> Left Forge Station (Thermal Forge Minigame -> Part Rarity)
// 2. openBlacksmithAssembleModal() -> Right Assembly Bench (Choose Parts -> Anvil Minigame -> Rarity + Class + Instant Equip)
// 3. openBlacksmithGuideModal()    -> Mestre Ferreiro NPC (Standalone Explanation)
// Equipping owned tools is kept exclusively in Inventory or immediately upon crafting!
import { S, inv, bal, equippedTool } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import {
  PARTS,
  PART_IDS,
  TOOLS,
  TOOL_IDS,
  BLACKSMITH_SHOP_TOOL_IDS,
  isBlacksmithBuyableTool,
  calcToolRepairCost,
  canCraftPart,
  canCraftTool,
  countOwnedBaseItem,
  listOwnedPartVariants,
  listOwnedToolVariants,
  getToolMaxDurability,
  parsePartId
} from "../../data/tools.js";
import {
  RARITIES,
  TOOL_CLASSES,
  computeAssembledToolRarity
} from "../../data/skills.js";
import { itemIcon, itemName } from "../../data/items.js";
import { svgUiIcon } from "../../data/icons.js";
import { money } from "../../data/currencies.js";
import {
  refinePart,
  craftTool,
  buyTool,
  equipTool,
  fetchToolDurabilityMap,
  repairToolAction
} from "../../systems/blacksmith.js";
import { getPlayerSkillSummary } from "../../systems/skills.js";
import { isAdmin } from "../../systems/government.js";
import { syncMarketConfigFromServer, updateBlacksmithConfigAdmin } from "../../systems/economy.js";
import { playAnvilForge } from "../../systems/audio.js";
import { toast } from "../toast.js";
import { openModal } from "../modal.js";

function buildBlacksmithAdminDraft() {
  const parts = {};
  for (const id of PART_IDS) {
    parts[id] = {
      craftFeeBronze: String(Math.max(0, Math.round(Number(PARTS[id]?.craftFeeBronze) || 0)))
    };
  }
  const tools = {};
  for (const id of TOOL_IDS) {
    tools[id] = {
      buyBronze: String(Math.max(1, Math.round(Number(TOOLS[id]?.buyBronze) || 1))),
      craftFeeBronze: String(Math.max(0, Math.round(Number(TOOLS[id]?.craftFeeBronze) || 0))),
      repairFeeBronze: String(Math.max(1, Math.round(Number(TOOLS[id]?.repairFeeBronze) || 10)))
    };
  }
  return { parts, tools };
}

function renderReqPills(recipe, feeBronze, invMap, bronzeBal, countVariants = false) {
  const ing = Object.entries(recipe || {}).map(([resId, req]) => {
    const have = countVariants ? countOwnedBaseItem(invMap, resId) : inv(resId);
    const okColor = have >= req ? "var(--ok)" : "var(--bad)";
    return `<span class="smith-req-pill" style="border:1px solid ${okColor}; color:${okColor};">
      ${itemIcon(resId)} ${esc(itemName(resId))}: ${fmtNum(have)}/${req}
    </span>`;
  }).join(" ");
  const feeOk = bronzeBal >= feeBronze;
  const feeColor = feeOk ? "var(--gold)" : "var(--bad)";
  const feePill = `<span class="smith-req-pill" style="border:1px solid ${feeColor}; color:${feeColor};">
    ${money(feeBronze, "bronze")}
  </span>`;
  return `${ing} ${feePill}`;
}

function renderSkillBanner(skills) {
  return `
    <div class="smith-skill-bar">
      <span>🍀 ${esc(t("skills.luckShort"))}: <b>${skills.luckPct}%</b></span>
      <span>🔥 ${esc(t("skills.forgeShort"))}: <b>+${Math.round(skills.forgeSkillRank * 10) / 10}</b></span>
      <span>⚒️ ${esc(t("skills.craftShort"))}: <b>+${Math.round(skills.craftSkillRank * 10) / 10}</b></span>
    </div>`;
}

// ── 1. Left Station: Forja de Peças (Parts Forge + Thermal Minigame) ────────
export function openBlacksmithPartsModal() {
  let mode = "list"; // "list" | "minigame" | "result"
  let activePartId = null;
  let lastResult = null;

  syncMarketConfigFromServer();

  openModal({
    icon: () => svgUiIcon("forge"),
    title: () => t("smith.stationParts"),
    events: ["save", "lang", "marketConfig"],
    shouldRepaint: (evt) => evt === "lang" || mode === "list",
    render(body, api) {
      const bronzeBal = bal("bronze");
      const invMap = S.save?.inv || {};
      const skills = getPlayerSkillSummary();

      if (mode === "minigame" && activePartId && PARTS[activePartId]) {
        const spec = PARTS[activePartId];
        const zoneHalf = Math.min(24, 13 + (skills.forgeZoneBonusPct || 0));
        const maxStrikes = 3;
        const strikes = [];
        let cursor = 12;
        let dir = 1;
        let speed = 1.45; // % per 16ms frame
        let lastTs = performance.now();
        let rafId = null;
        let busy = false;

        body.innerHTML = `
          <div class="mg-card forge-theme">
            <div class="mg-head">
              <span class="ico-lg">${itemIcon(spec.id)}</span>
              <div class="grow">
                <b>${esc(t("smith.mgForgeTitle", { part: t(spec.i18nKey) }))}</b>
                <small>${esc(t("smith.mgForgeDesc"))}</small>
              </div>
              <span class="mg-counter" id="mg-round">1 / ${maxStrikes}</span>
            </div>
            ${renderSkillBanner(skills)}
            <div class="mg-gauge-wrap">
              <div class="mg-track forge">
                <div class="mg-zone rare" style="left:${50 - zoneHalf * 1.7}%; width:${zoneHalf * 3.4}%;"></div>
                <div class="mg-zone ideal" style="left:${50 - zoneHalf}%; width:${zoneHalf * 2}%;"></div>
                <div class="mg-zone perfect" style="left:45%; width:10%;"></div>
                <div class="mg-cursor" id="mg-cursor" style="left:12%;"></div>
              </div>
              <div class="mg-scale-labels">
                <span>${esc(t("rarity.common"))}</span>
                <span style="color:var(--gold); font-weight:800;">★ ${esc(t("smith.mgHotSpot"))}</span>
                <span>${esc(t("rarity.common"))}</span>
              </div>
            </div>
            <div class="mg-pips" id="mg-pips">
              ${Array.from({ length: maxStrikes }, (_, i) => `<div class="mg-pip" data-pip="${i}">#${i + 1}</div>`).join("")}
            </div>
            <div class="mg-actions">
              <button class="btn alt" id="mg-cancel" type="button">${esc(t("act.cancel"))}</button>
              <button class="btn gold big grow" id="mg-strike" type="button">🔨 ${esc(t("smith.mgHammerBtn"))} (Espaço)</button>
            </div>
          </div>`;

        const cursorEl = body.querySelector("#mg-cursor");
        const roundEl = body.querySelector("#mg-round");
        const strikeBtn = body.querySelector("#mg-strike");

        const stopLoop = () => {
          if (rafId != null) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          window.removeEventListener("keydown", onKey);
        };

        const tick = (now) => {
          const dt = Math.min(48, Math.max(4, now - lastTs)) / 16.67;
          lastTs = now;
          cursor += dir * speed * dt;
          if (cursor >= 98) { cursor = 98; dir = -1; }
          else if (cursor <= 2) { cursor = 2; dir = 1; }
          if (cursorEl) cursorEl.style.left = `${cursor}%`;
          rafId = requestAnimationFrame(tick);
        };

        const doStrike = async () => {
          if (busy || strikes.length >= maxStrikes) return;
          const dist = Math.abs(cursor - 50);
          const accuracy = Math.max(0, Math.round(100 - dist * 2.15));
          strikes.push(accuracy);
          playAnvilForge();

          const pip = body.querySelector(`[data-pip="${strikes.length - 1}"]`);
          if (pip) {
            pip.textContent = `${accuracy}%`;
            pip.classList.add(accuracy >= 82 ? "perfect" : accuracy >= 55 ? "good" : "ok");
          }

          if (strikes.length < maxStrikes) {
            speed += 0.35;
            if (roundEl) roundEl.textContent = `${strikes.length + 1} / ${maxStrikes}`;
            return;
          }

          busy = true;
          stopLoop();
          if (strikeBtn) strikeBtn.disabled = true;
          const avgScore = Math.round(strikes.reduce((a, b) => a + b, 0) / strikes.length);
          const res = await refinePart(activePartId, { minigameScore: avgScore });
          if (res?.ok) {
            lastResult = res;
            mode = "result";
          } else {
            mode = "list";
          }
          api.repaint();
        };

        const onKey = (e) => {
          if (e.code === "Space" && mode === "minigame") {
            e.preventDefault();
            doStrike();
          }
        };

        window.addEventListener("keydown", onKey);
        api.onCleanup(stopLoop);
        rafId = requestAnimationFrame(tick);

        body.onclick = (e) => {
          if (e.target.closest("#mg-strike")) { doStrike(); return; }
          if (e.target.closest("#mg-cancel")) {
            stopLoop();
            mode = "list";
            api.repaint();
          }
        };
        return;
      }

      if (mode === "result" && lastResult) {
        const rar = RARITIES[lastResult.rarity] || RARITIES.common;
        const canAgain = canCraftPart(lastResult.baseId, invMap, bronzeBal);
        body.innerHTML = `
          <div class="mg-result-card" style="border-color:${rar.border}; background:${rar.bg};">
            <span class="ico-lg">${itemIcon(lastResult.variantId)}</span>
            <h3 style="color:${rar.color};">${esc(itemName(lastResult.variantId))}</h3>
            <div class="mg-result-meta">
              <span>✨ ${esc(t("smith.rarityLabel"))}: <b style="color:${rar.color};">${esc(t(rar.i18nKey))}</b></span>
              <span>🎯 ${esc(t("smith.mgPrecisionLabel"))}: <b>${lastResult.minigameScore}%</b></span>
              <span>⭐ +${lastResult.gainedXp} XP</span>
              ${lastResult.savedFee ? `<span style="color:var(--ok);">🪙 ${esc(t("smith.feeSaved"))}</span>` : ""}
            </div>
            <div class="mg-actions">
              <button class="btn alt" id="res-back" type="button">${esc(t("smith.backToList"))}</button>
              <button class="btn gold" id="res-again" type="button" ${canAgain ? "" : "disabled"}>🔥 ${esc(t("smith.forgeAnother"))}</button>
            </div>
          </div>`;
        body.onclick = (e) => {
          if (e.target.closest("#res-back")) { mode = "list"; api.repaint(); return; }
          if (e.target.closest("#res-again") && canAgain) {
            activePartId = lastResult.baseId;
            mode = "minigame";
            api.repaint();
          }
        };
        return;
      }

      // List view (strictly Parts Forge only!)
      body.innerHTML = `
        <div class="balance" style="justify-content:space-between; flex-wrap:wrap;">
          <div style="display:flex; gap:8px; align-items:center;">
            <span>${esc(t("gm.balance"))}</span>
            ${money(bronzeBal, "bronze")}
          </div>
          <span class="qty">🍀 ${esc(t("skills.luckShort"))}: ${skills.luckPct}%</span>
        </div>
        <p class="muted" style="font-size:12px; padding:0 2px 6px;">${esc(t("smith.partsIntro"))}</p>
        ${PART_IDS.map((id) => {
          const spec = PARTS[id];
          const ownedTotal = countOwnedBaseItem(invMap, id);
          const can = canCraftPart(id, invMap, bronzeBal);
          return `
            <div class="row" style="align-items:flex-start;">
              <span class="ico-lg">${itemIcon(id)}</span>
              <div class="grow" style="display:grid; gap:4px;">
                <div>
                  <b>${esc(t(spec.i18nKey))}</b>
                  ${ownedTotal > 0 ? `<span class="qty">×${fmtNum(ownedTotal)}</span>` : ""}
                </div>
                <small>${esc(t(`smith.partRole.${spec.category}`))}</small>
                <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:2px;">
                  ${renderReqPills(spec.recipe, spec.craftFeeBronze, invMap, bronzeBal, false)}
                </div>
              </div>
              <div class="btns col">
                <button class="btn small gold" data-start-forge="${id}" type="button" ${can ? "" : "disabled"}>${svgUiIcon("forge")} ${esc(t("smith.btnRefine"))}</button>
              </div>
            </div>`;
        }).join("")}`;

      body.onclick = (e) => {
        const btn = e.target.closest("[data-start-forge]");
        if (btn && !btn.disabled) {
          activePartId = btn.dataset.startForge;
          mode = "minigame";
          api.repaint();
        }
      };
    }
  });
}

// ── 2. Right Station: Bancada de Montagem (Assembly + Anvil Minigame + Quick Shop + Repair) ──
export function openBlacksmithAssembleModal(opts = {}) {
  let mode = opts?.tab === "repair" ? "repair" : "list"; // "list" | "prepare" | "minigame" | "result" | "repair" | "admin"
  let activeToolId = null;
  let slotChoices = []; // array of { basePartId, chosenVariantId }
  let lastResult = null;
  let equippedImmediate = false;
  let savingAdmin = false;
  let adminDraft = buildBlacksmithAdminDraft();
  let cachedDurabilityMap = null;
  let durabilityPromise = null;
  let repairRenderSeq = 0;

  syncMarketConfigFromServer();

  const initSlotChoices = (toolId, invMap) => {
    const spec = TOOLS[toolId];
    const slots = [];
    if (!spec) return slots;
    const tempCounts = { ...invMap };
    for (const [partBaseId, reqQty] of Object.entries(spec.recipe || {})) {
      const variants = listOwnedPartVariants(invMap, partBaseId);
      for (let i = 0; i < reqQty; i++) {
        // Pick best still-available variant as default
        let picked = variants[0]?.itemId || partBaseId;
        for (const v of variants) {
          if ((tempCounts[v.itemId] || 0) > 0) {
            picked = v.itemId;
            tempCounts[v.itemId] -= 1;
            break;
          }
        }
        slots.push({ basePartId: partBaseId, chosenVariantId: picked });
      }
    }
    return slots;
  };

  openModal({
    icon: () => svgUiIcon("anvil"),
    title: () => t("smith.stationAssemble"),
    events: ["save", "lang", "marketConfig", "durability"],
    shouldRepaint: (evt) => {
      if (evt === "save" || evt === "durability") cachedDurabilityMap = null;
      return evt === "lang" || mode === "list" || mode === "repair";
    },
    async render(body, api) {
      const admin = isAdmin();
      if (!admin && mode === "admin") mode = "list";
      const bronzeBal = bal("bronze");
      const invMap = S.save?.inv || {};
      const skills = getPlayerSkillSummary();

      if (mode === "admin" && admin) {
        body.innerHTML = `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
            <strong style="font-size:14px; color:var(--gold);">⚙️ ${esc(t("smith.adminPricesTitle"))}</strong>
            <button class="btn small alt" id="smith-admin-back" type="button">${esc(t("smith.backToList"))}</button>
          </div>
          <p class="muted" style="padding:0 2px 10px; font-size:12.5px; line-height:1.45;">
            ${esc(t("smith.adminPricesDesc"))}
          </p>
          <div class="gm-admin-grid">
            ${TOOL_IDS.map((id) => {
              const spec = TOOLS[id];
              const buyable = isBlacksmithBuyableTool(id);
              const d = adminDraft.tools[id] || {
                buyBronze: String(spec.buyBronze),
                craftFeeBronze: String(spec.craftFeeBronze),
                repairFeeBronze: String(spec.repairFeeBronze ?? 10)
              };
              return `
                <div class="gm-admin-card" data-smith-tool-card="${id}">
                  <div class="gm-admin-head">
                    <span class="ico-lg">${itemIcon(id)}</span>
                    <strong>${esc(t(spec.i18nKey))}</strong>
                    ${!buyable ? `<span class="qty" style="margin-left:auto; font-size:10.5px;">${esc(t("smith.adminCraftOnly"))}</span>` : ""}
                  </div>
                  <div class="gm-admin-fields">
                    ${buyable ? `
                      <label class="gm-admin-field">
                        <span>${esc(t("smith.adminBuyPrice"))}</span>
                        <input type="number" min="1" step="1" data-smith-tool-buy="${id}" value="${esc(d.buyBronze)}" />
                      </label>` : ""}
                    <label class="gm-admin-field">
                      <span>${esc(t("smith.adminCraftFee"))}</span>
                      <input type="number" min="0" step="1" data-smith-tool-fee="${id}" value="${esc(d.craftFeeBronze)}" />
                    </label>
                    <label class="gm-admin-field">
                      <span>${esc(t("smith.adminRepairFee"))}</span>
                      <input type="number" min="1" step="1" data-smith-tool-repair="${id}" value="${esc(d.repairFeeBronze)}" />
                    </label>
                  </div>
                </div>`;
            }).join("")}
          </div>
          <h3 style="margin:14px 0 6px;">${esc(t("inv.parts"))}</h3>
          <div class="gm-admin-grid">
            ${PART_IDS.map((id) => {
              const spec = PARTS[id];
              const d = adminDraft.parts[id] || { craftFeeBronze: String(spec.craftFeeBronze) };
              return `
                <div class="gm-admin-card" data-smith-part-card="${id}">
                  <div class="gm-admin-head">
                    <span class="ico-lg">${itemIcon(id)}</span>
                    <strong>${esc(t(spec.i18nKey))}</strong>
                  </div>
                  <div class="gm-admin-fields">
                    <label class="gm-admin-field">
                      <span>${esc(t("smith.adminCraftFee"))}</span>
                      <input type="number" min="0" step="1" data-smith-part-fee="${id}" value="${esc(d.craftFeeBronze)}" />
                    </label>
                  </div>
                </div>`;
            }).join("")}
          </div>
          <div class="gm-admin-actions" style="margin-top:12px;">
            <button id="smith-admin-save" class="btn gold" type="button" ${savingAdmin ? "disabled" : ""}>💾 ${esc(t("smith.adminSave"))}</button>
          </div>`;

        body.querySelectorAll("[data-smith-tool-buy]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const id = inp.dataset.smithToolBuy;
            if (adminDraft.tools[id]) adminDraft.tools[id].buyBronze = inp.value;
          });
        });
        body.querySelectorAll("[data-smith-tool-fee]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const id = inp.dataset.smithToolFee;
            if (adminDraft.tools[id]) adminDraft.tools[id].craftFeeBronze = inp.value;
          });
        });
        body.querySelectorAll("[data-smith-tool-repair]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const id = inp.dataset.smithToolRepair;
            if (adminDraft.tools[id]) adminDraft.tools[id].repairFeeBronze = inp.value;
          });
        });
        body.querySelectorAll("[data-smith-part-fee]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const id = inp.dataset.smithPartFee;
            if (adminDraft.parts[id]) adminDraft.parts[id].craftFeeBronze = inp.value;
          });
        });

        body.onclick = async (e) => {
          if (e.target.closest("#smith-admin-back")) {
            mode = "list";
            api.repaint();
            return;
          }
          const saveBtn = e.target.closest("#smith-admin-save");
          if (saveBtn && !savingAdmin) {
            const toolsPayload = {};
            for (const id of TOOL_IDS) {
              const d = adminDraft.tools[id] || {};
              const buyBronze = isBlacksmithBuyableTool(id)
                ? Math.floor(Number(d.buyBronze))
                : Math.max(1, Math.round(Number(TOOLS[id]?.buyBronze) || 1));
              const craftFeeBronze = Math.floor(Number(d.craftFeeBronze));
              const repairFeeBronze = Math.floor(Number(d.repairFeeBronze));
              if (
                !Number.isFinite(buyBronze) || buyBronze < 1 ||
                !Number.isFinite(craftFeeBronze) || craftFeeBronze < 0 ||
                !Number.isFinite(repairFeeBronze) || repairFeeBronze < 1
              ) {
                toast(t("msg.badPrice"), "bad");
                return;
              }
              toolsPayload[id] = { buyBronze, craftFeeBronze, repairFeeBronze };
            }
            const partsPayload = {};
            for (const id of PART_IDS) {
              const d = adminDraft.parts[id] || {};
              const craftFeeBronze = Math.floor(Number(d.craftFeeBronze));
              if (!Number.isFinite(craftFeeBronze) || craftFeeBronze < 0) {
                toast(t("msg.badPrice"), "bad");
                return;
              }
              partsPayload[id] = { craftFeeBronze };
            }

            savingAdmin = true;
            saveBtn.disabled = true;
            try {
              const ok = await updateBlacksmithConfigAdmin({ tools: toolsPayload, parts: partsPayload });
              if (ok) {
                adminDraft = buildBlacksmithAdminDraft();
                mode = "list";
                api.repaint();
              }
            } finally {
              savingAdmin = false;
              if (saveBtn.isConnected) saveBtn.disabled = false;
            }
          }
        };
        return;
      }

      if (mode === "repair") {
        const seq = ++repairRenderSeq;
        const ownedTools = listOwnedToolVariants(invMap);
        if (cachedDurabilityMap === null) {
          if (!durabilityPromise) {
            durabilityPromise = fetchToolDurabilityMap(ownedTools.map((o) => o.itemId))
              .catch(() => ({}))
              .then((fetched) => {
                cachedDurabilityMap = fetched || {};
                durabilityPromise = null;
                return cachedDurabilityMap;
              });
          }
          await durabilityPromise;
          if (seq !== repairRenderSeq || !body.isConnected || mode !== "repair") return;
        }

        const durMap = cachedDurabilityMap || {};

        body.innerHTML = `
          <div class="balance" style="justify-content:space-between; flex-wrap:wrap;">
            <div style="display:flex; gap:8px; align-items:center;">
              <span>${esc(t("gm.balance"))}</span>
              ${money(bronzeBal, "bronze")}
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              ${admin ? `<button class="btn small alt" id="smith-admin-btn" type="button">⚙️ ${esc(t("smith.adminPricesBtn"))}</button>` : ""}
            </div>
          </div>
          <div class="tabs" style="margin-bottom:8px;">
            <button class="tab" id="smith-tab-assemble" type="button">⚒️ ${esc(t("smith.tabAssembleShop"))}</button>
            <button class="tab on" id="smith-tab-repair" type="button">🛠️ ${esc(t("smith.tabRepair"))}</button>
          </div>
          <p class="muted" style="font-size:12px; padding:0 2px 8px;">${esc(t("smith.repairIntro"))}</p>
          ${ownedTools.length === 0
            ? `<p class="muted" style="padding:14px 4px; text-align:center;">${esc(t("smith.repairNoTools"))}</p>`
            : ownedTools.map(({ itemId, qty, spec }) => {
                const rar = RARITIES[spec.rarity] || RARITIES.common;
                const cls = TOOL_CLASSES[spec.itemClass] || TOOL_CLASSES.F;
                const maxDur = getToolMaxDurability(itemId);
                const dur = durMap[itemId] || { current: maxDur, max: maxDur, broken: false };
                const pct = Math.max(0, Math.min(100, Math.round((dur.current / (dur.max || maxDur)) * 100)));
                const isFull = dur.current >= dur.max;
                const barColor = dur.broken ? "#ef4444" : pct < 30 ? "#f59e0b" : "#22c55e";
                const calc = calcToolRepairCost(itemId);
                const cost = calc?.cost || 10;
                const canAfford = bronzeBal >= cost;
                const canRepair = !isFull && canAfford;

                return `
                  <div class="row" style="align-items:flex-start;">
                    <span class="ico-lg">${itemIcon(itemId)}</span>
                    <div class="grow" style="display:grid; gap:4px;">
                      <div>
                        <strong style="color:${rar.color};">${esc(t(spec.i18nKey))}</strong>
                        ${qty > 1 ? `<span class="qty">×${fmtNum(qty)}</span>` : ""}
                      </div>
                      <small>
                        <span style="color:${rar.color};">${esc(t(rar.i18nKey))}</span> ·
                        <span style="color:${cls.color};">${esc(t("smith.classShort", { cls: spec.itemClass }))}</span>
                      </small>
                      <div class="inv-dur-row" style="max-width:220px;">
                        <div class="inv-dur-track"><div class="inv-dur-fill" style="width:${pct}%; background:${barColor};"></div></div>
                        <span class="inv-dur-txt" style="color:${dur.broken ? "#ef4444" : "var(--mut)"};">
                          ${dur.broken ? esc(t("inv.broken")) : `${dur.current}/${dur.max}`}
                        </span>
                      </div>
                      <small style="color:var(--mut);">
                        ${esc(t("smith.repairCostBreakdown", {
                          base: calc?.baseFee || cost,
                          rarityPct: calc?.rarityPct || 0,
                          classPct: calc?.classPct || 0
                        }))}
                      </small>
                    </div>
                    <div class="btns col">
                      <button class="btn small ${canRepair ? "gold" : "alt"}" data-smith-repair="${esc(itemId)}" type="button" ${canRepair ? "" : "disabled"}>
                        ${isFull
                          ? `✔ ${esc(t("smith.repairFullBtn"))}`
                          : `${money(cost, "bronze")} · ${esc(t("smith.btnRepair"))}`}
                      </button>
                    </div>
                  </div>`;
              }).join("")}`;

        body.onclick = async (e) => {
          if (e.target.closest("#smith-admin-btn") && admin) {
            adminDraft = buildBlacksmithAdminDraft();
            mode = "admin";
            api.repaint();
            return;
          }
          if (e.target.closest("#smith-tab-assemble")) {
            mode = "list";
            api.repaint();
            return;
          }
          const repBtn = e.target.closest("[data-smith-repair]");
          if (repBtn && !repBtn.disabled) {
            repBtn.disabled = true;
            try {
              const ok = await repairToolAction(repBtn.dataset.smithRepair);
              if (ok) cachedDurabilityMap = null;
            } finally {
              if (repBtn.isConnected) repBtn.disabled = false;
            }
            api.repaint();
          }
        };
        return;
      }

      if (mode === "prepare" && activeToolId && TOOLS[activeToolId]) {
        const spec = TOOLS[activeToolId];
        const previewRarities = slotChoices.map((s) => parsePartId(s.chosenVariantId)?.rarity || "common");
        const estRarity = computeAssembledToolRarity(previewRarities);
        const estRarObj = RARITIES[estRarity] || RARITIES.common;

        // Validate we aren't double-allocating more than owned for any single variant
        const usedMap = {};
        let selectionValid = true;
        for (const sl of slotChoices) {
          usedMap[sl.chosenVariantId] = (usedMap[sl.chosenVariantId] || 0) + 1;
          if (usedMap[sl.chosenVariantId] > (invMap[sl.chosenVariantId] || 0)) {
            selectionValid = false;
          }
        }

        body.innerHTML = `
          <div class="mg-card assemble-theme">
            <div class="mg-head">
              <span class="ico-lg">${itemIcon(spec.id)}</span>
              <div class="grow">
                <b>${esc(t("smith.prepareTitle", { tool: t(spec.i18nKey) }))}</b>
                <small>${esc(t("smith.prepareDesc"))}</small>
              </div>
            </div>
            <div class="smith-slot-list">
              ${slotChoices.map((sl, idx) => {
                const variants = listOwnedPartVariants(invMap, sl.basePartId);
                return `
                  <div class="smith-slot-row">
                    <span>${itemIcon(sl.basePartId)} ${esc(t(PARTS[sl.basePartId].i18nKey))} #${idx + 1}</span>
                    <select data-slot-idx="${idx}">
                      ${variants.map((v) => {
                        const rSpec = RARITIES[v.spec.rarity] || RARITIES.common;
                        return `<option value="${esc(v.itemId)}" ${v.itemId === sl.chosenVariantId ? "selected" : ""}>${esc(t(rSpec.i18nKey))} (×${fmtNum(v.qty)})</option>`;
                      }).join("")}
                    </select>
                  </div>`;
              }).join("")}
            </div>
            <div class="smith-preview-box" style="border-color:${estRarObj.border}; background:${estRarObj.bg};">
              <div>✨ ${esc(t("smith.predictedRarity"))}: <b style="color:${estRarObj.color};">${esc(t(estRarObj.i18nKey))}</b></div>
              <small>${esc(t("smith.classFormulaHint", { luck: skills.luckPct, skill: Math.round(skills.craftSkillRank * 10) / 10 }))}</small>
            </div>
            ${!selectionValid ? `<p class="status bad" style="margin:0;">${esc(t("smith.invalidPartSelection"))}</p>` : ""}
            <div class="mg-actions">
              <button class="btn alt" id="prep-back" type="button">${esc(t("act.cancel"))}</button>
              <button class="btn gold big grow" id="prep-go" type="button" ${selectionValid ? "" : "disabled"}>⚒️ ${esc(t("smith.startAssembleMinigame"))}</button>
            </div>
          </div>`;

        body.querySelectorAll("[data-slot-idx]").forEach((sel) => {
          sel.onchange = () => {
            const idx = Number(sel.dataset.slotIdx);
            if (slotChoices[idx]) slotChoices[idx].chosenVariantId = sel.value;
            api.repaint();
          };
        });
        body.onclick = (e) => {
          if (e.target.closest("#prep-back")) { mode = "list"; api.repaint(); return; }
          if (e.target.closest("#prep-go") && selectionValid) { mode = "minigame"; api.repaint(); }
        };
        return;
      }

      if (mode === "minigame" && activeToolId && TOOLS[activeToolId]) {
        const spec = TOOLS[activeToolId];
        const zoneHalf = Math.min(22, 11 + (skills.craftZoneBonusPct || 0));
        const maxHits = 4;
        const hits = [];
        const targets = [50, 32, 68, 50];
        let cursor = 8;
        let dir = 1;
        let speed = 1.7;
        let lastTs = performance.now();
        let rafId = null;
        let busy = false;

        const renderTrackZone = (targetPos) => {
          const leftGood = Math.max(0, targetPos - zoneHalf);
          const widthGood = Math.min(100 - leftGood, zoneHalf * 2);
          const leftPerf = Math.max(0, targetPos - 4.5);
          return `
            <div class="mg-zone ideal" style="left:${leftGood}%; width:${widthGood}%;"></div>
            <div class="mg-zone perfect" style="left:${leftPerf}%; width:9%;"></div>
            <div class="mg-target-pin" style="left:${targetPos}%;"></div>`;
        };

        body.innerHTML = `
          <div class="mg-card assemble-theme">
            <div class="mg-head">
              <span class="ico-lg">${itemIcon(spec.id)}</span>
              <div class="grow">
                <b>${esc(t("smith.mgAssembleTitle", { tool: t(spec.i18nKey) }))}</b>
                <small>${esc(t("smith.mgAssembleDesc"))}</small>
              </div>
              <span class="mg-counter" id="mg-round">1 / ${maxHits}</span>
            </div>
            ${renderSkillBanner(skills)}
            <div class="mg-gauge-wrap">
              <div class="mg-track assemble" id="mg-track">
                ${renderTrackZone(targets[0])}
                <div class="mg-cursor" id="mg-cursor" style="left:8%;"></div>
              </div>
              <div class="mg-scale-labels">
                <span>${esc(t("smith.mgEdgeLabel"))}</span>
                <span style="color:var(--gold); font-weight:800;">🎯 ${esc(t("smith.mgAnvilPin"))}</span>
                <span>${esc(t("smith.mgEdgeLabel"))}</span>
              </div>
            </div>
            <div class="mg-pips" id="mg-pips">
              ${Array.from({ length: maxHits }, (_, i) => `<div class="mg-pip" data-pip="${i}">#${i + 1}</div>`).join("")}
            </div>
            <div class="mg-actions">
              <button class="btn alt" id="mg-cancel" type="button">${esc(t("act.cancel"))}</button>
              <button class="btn gold big grow" id="mg-strike" type="button">⚒️ ${esc(t("smith.mgStrikeAnvilBtn"))} (Espaço)</button>
            </div>
          </div>`;

        let cursorEl = body.querySelector("#mg-cursor");
        const roundEl = body.querySelector("#mg-round");
        const trackEl = body.querySelector("#mg-track");
        const strikeBtn = body.querySelector("#mg-strike");

        const stopLoop = () => {
          if (rafId != null) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          window.removeEventListener("keydown", onKey);
        };

        const tick = (now) => {
          const dt = Math.min(48, Math.max(4, now - lastTs)) / 16.67;
          lastTs = now;
          cursor += dir * speed * dt;
          if (cursor >= 97) { cursor = 97; dir = -1; }
          else if (cursor <= 3) { cursor = 3; dir = 1; }
          if (cursorEl) cursorEl.style.left = `${cursor}%`;
          rafId = requestAnimationFrame(tick);
        };

        const doHit = async () => {
          if (busy || hits.length >= maxHits) return;
          const target = targets[hits.length] || 50;
          const dist = Math.abs(cursor - target);
          const accuracy = Math.max(0, Math.round(100 - dist * 2.2));
          hits.push(accuracy);
          playAnvilForge();

          const pip = body.querySelector(`[data-pip="${hits.length - 1}"]`);
          if (pip) {
            pip.textContent = `${accuracy}%`;
            pip.classList.add(accuracy >= 84 ? "perfect" : accuracy >= 56 ? "good" : "ok");
          }

          if (hits.length < maxHits) {
            speed += 0.25;
            if (roundEl) roundEl.textContent = `${hits.length + 1} / ${maxHits}`;
            if (trackEl) {
              const nextTarget = targets[hits.length];
              trackEl.innerHTML = `${renderTrackZone(nextTarget)}<div class="mg-cursor" id="mg-cursor" style="left:${cursor}%;"></div>`;
              cursorEl = body.querySelector("#mg-cursor");
            }
            return;
          }

          busy = true;
          stopLoop();
          if (strikeBtn) strikeBtn.disabled = true;
          const avgScore = Math.round(hits.reduce((a, b) => a + b, 0) / hits.length);
          const chosenVariants = {};
          for (const sl of slotChoices) {
            if (!chosenVariants[sl.basePartId]) chosenVariants[sl.basePartId] = [];
            chosenVariants[sl.basePartId].push(sl.chosenVariantId);
          }

          const res = await craftTool(activeToolId, { minigameScore: avgScore, chosenVariants });
          if (res?.ok) {
            lastResult = res;
            equippedImmediate = false;
            mode = "assembly_anim";
          } else {
            mode = "list";
          }
          api.repaint();
        };

        const onKey = (e) => {
          if (e.code === "Space" && mode === "minigame") {
            e.preventDefault();
            doHit();
          }
        };

        window.addEventListener("keydown", onKey);
        api.onCleanup(stopLoop);
        rafId = requestAnimationFrame(tick);

        body.onclick = (e) => {
          if (e.target.closest("#mg-strike")) { doHit(); return; }
          if (e.target.closest("#mg-cancel")) {
            stopLoop();
            mode = "list";
            api.repaint();
          }
        };
        return;
      }

      if (mode === "assembly_anim" && lastResult) {
        const spec = lastResult.spec;
        body.innerHTML = `
          <div class="mg-card assemble-theme" style="text-align:center; padding:24px 16px;">
            <div style="font-size:52px; animation: cas-reel-land .6s ease infinite alternate; margin-bottom:10px;">⚒️🔥✨</div>
            <h3 style="color:var(--gold); font-size:18px; margin-bottom:6px;">A montar ${esc(t(spec.i18nKey))}...</h3>
            <p class="muted" style="font-size:13px; margin-bottom:16px;">O Mestre Ferreiro está a alinhar as peças, fundir juntas e temperar o fio no calor da forja...</p>
            <div class="ad-progress-bar" style="margin-bottom:16px; height:8px;">
              <div class="ad-progress-fill" id="assembly-progress" style="width:100%; transition: width 2s linear;"></div>
            </div>
            <button class="btn gold big" id="skip-anim" type="button" style="width:100%;">✨ Ver Representação Interativa do Resultado</button>
          </div>`;

        setTimeout(() => {
          if (mode === "assembly_anim" && body.isConnected) {
            mode = "result";
            api.repaint();
          }
        }, 2000);

        body.onclick = (e) => {
          if (e.target.closest("#skip-anim")) {
            mode = "result";
            api.repaint();
          }
        };
        return;
      }

      if (mode === "result" && lastResult) {
        const rar = RARITIES[lastResult.rarity] || RARITIES.common;
        const cls = TOOL_CLASSES[lastResult.itemClass] || TOOL_CLASSES.F;
        const spec = lastResult.spec;
        const alreadyEq = equippedImmediate || equippedTool(spec.category) === lastResult.variantId;
        body.innerHTML = `
          <div class="mg-result-card" style="border-color:${rar.border}; background:${rar.bg};">
            <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
              <span class="ico-lg" style="font-size:38px;">${itemIcon(lastResult.variantId)}</span>
              <div style="text-align:left; flex:1;">
                <h3 style="color:${rar.color}; margin:0; font-size:16px;">${esc(itemName(lastResult.variantId))}</h3>
                <small style="color:var(--mut);">ID: ${esc(lastResult.variantId)}</small>
              </div>
            </div>
            <div class="mg-result-meta" style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:10px;">
              <span style="background:rgba(0,0,0,0.3); padding:6px 8px; border-radius:8px;">✨ ${esc(t("smith.rarityLabel"))}: <b style="color:${rar.color};">${esc(t(rar.i18nKey))}</b></span>
              <span style="background:rgba(0,0,0,0.3); padding:6px 8px; border-radius:8px;">🏅 ${esc(t("smith.classLabel"))}: <b style="color:${cls.color};">${esc(lastResult.itemClass)} (${esc(t(cls.i18nKey))})</b></span>
              <span style="background:rgba(0,0,0,0.3); padding:6px 8px; border-radius:8px;">🎯 ${esc(t("smith.mgPrecisionLabel"))}: <b>${lastResult.classRoll.minigameScore}%</b></span>
              <span style="background:rgba(0,0,0,0.3); padding:6px 8px; border-radius:8px;">⭐ +${lastResult.gainedXp} XP</span>
            </div>
            <div class="mg-result-stats" style="background:var(--panel-2); border:1px solid var(--line); border-radius:10px; padding:10px; margin-bottom:12px; font-size:13px; text-align:left;">
              <div style="font-weight:700; color:var(--gold); margin-bottom:4px;">📊 Atributos e Desempenho:</div>
              <div>${esc(t("smith.statsLine", { power: spec.power, save: spec.energySave, bonus: spec.lootBonusPct }))}</div>
              <div style="color:var(--mut); font-size:11.5px; margin-top:2px;">Durabilidade Máxima: ${getToolMaxDurability(lastResult.variantId)} pontos</div>
            </div>
            <div style="margin-bottom:12px;">
              <button class="btn alt small" id="res-test" type="button" style="width:100%;">🔍 Inspecionar & Testar Qualidade</button>
              <div id="test-feedback" style="display:none; margin-top:6px; padding:8px; background:rgba(89,209,122,0.12); border:1px solid var(--ok); border-radius:8px; font-size:12px; color:var(--ok); text-align:center;"></div>
            </div>
            <div class="mg-actions">
              <button class="btn alt" id="res-back" type="button">${esc(t("smith.backToList"))}</button>
              <button class="btn gold big grow" id="res-equip" type="button" ${alreadyEq ? "disabled" : ""}>
                ${alreadyEq ? `★ ${esc(t("smith.equippedBadge"))}` : `★ ${esc(t("smith.equipNowBtn"))}`}
              </button>
            </div>
          </div>`;

        body.onclick = async (e) => {
          if (e.target.closest("#res-back")) { mode = "list"; api.repaint(); return; }
          if (e.target.closest("#res-test")) {
            const feed = body.querySelector("#test-feedback");
            if (feed) {
              feed.style.display = "block";
              feed.textContent = `✨ Teste de dureza concluído! O item atingiu classe ${lastResult.itemClass} com estabilidade estrutural perfeita.`;
              playAnvilForge();
            }
            return;
          }
          const eqBtn = e.target.closest("#res-equip");
          if (eqBtn && !eqBtn.disabled) {
            eqBtn.disabled = true;
            const ok = await equipTool(lastResult.variantId);
            if (ok) {
              equippedImmediate = true;
              toast(t("smith.equippedSuccess", { tool: t(spec.i18nKey) }), "good");
              api.repaint();
            } else if (eqBtn.isConnected) {
              eqBtn.disabled = false;
            }
          }
        };
        return;
      }

      // List view (Assembly recipes + strictly 5-item Quick Buy counter + Repair tab)
      body.innerHTML = `
        <div class="balance" style="justify-content:space-between; flex-wrap:wrap;">
          <div style="display:flex; gap:8px; align-items:center;">
            <span>${esc(t("gm.balance"))}</span>
            ${money(bronzeBal, "bronze")}
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="qty">🍀 ${esc(t("skills.luckShort"))}: ${skills.luckPct}%</span>
            ${admin ? `<button class="btn small alt" id="smith-admin-btn" type="button">⚙️ ${esc(t("smith.adminPricesBtn"))}</button>` : ""}
          </div>
        </div>
        <div class="tabs" style="margin-bottom:8px;">
          <button class="tab on" id="smith-tab-assemble" type="button">⚒️ ${esc(t("smith.tabAssembleShop"))}</button>
          <button class="tab" id="smith-tab-repair" type="button">🛠️ ${esc(t("smith.tabRepair"))}</button>
        </div>
        <p class="muted" style="font-size:12px; padding:0 2px 6px;">${esc(t("smith.assembleIntro"))}</p>
        ${TOOL_IDS.map((id) => {
          const spec = TOOLS[id];
          const ownedTotal = countOwnedBaseItem(invMap, id);
          const can = canCraftTool(id, invMap, bronzeBal);
          return `
            <div class="row" style="align-items:flex-start;">
              <span class="ico-lg">${itemIcon(id)}</span>
              <div class="grow" style="display:grid; gap:4px;">
                <div>
                  <b>${esc(t(spec.i18nKey))}</b>
                  ${ownedTotal > 0 ? `<span class="qty">×${fmtNum(ownedTotal)}</span>` : ""}
                </div>
                <small style="color:var(--ok);">${esc(t("smith.statsLine", { power: spec.power, save: spec.energySave, bonus: spec.lootBonusPct }))}</small>
                <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:2px;">
                  ${renderReqPills(spec.recipe, spec.craftFeeBronze, invMap, bronzeBal, true)}
                </div>
              </div>
              <div class="btns col">
                <button class="btn small gold" data-prep="${id}" type="button" ${can ? "" : "disabled"}>${svgUiIcon("anvil")} ${esc(t("smith.btnAssemble"))}</button>
              </div>
            </div>`;
        }).join("")}
        <h3 style="margin-top:14px;">${esc(t("smith.quickBuyHeading"))}</h3>
        <p class="muted" style="font-size:11.5px; padding:0 2px 4px;">${esc(t("smith.quickBuyNote"))}</p>
        ${BLACKSMITH_SHOP_TOOL_IDS.map((id) => {
          const spec = TOOLS[id];
          if (!spec) return "";
          const canBuy = bronzeBal >= spec.buyBronze;
          return `
            <div class="row">
              <span class="ico-lg">${itemIcon(id)}</span>
              <div class="grow">
                <b>${esc(t(spec.i18nKey))}</b>
                <span class="qty" style="margin-left:6px; color:${RARITIES.common.color};">${esc(t("rarity.common"))} · ${esc(t("smith.classShort", { cls: "F" }))}</span>
                <small>${esc(t("smith.statsLine", { power: spec.power, save: spec.energySave, bonus: spec.lootBonusPct }))}</small>
              </div>
              <div class="btns">
                <button class="btn small" data-buy-tool="${id}" type="button" ${canBuy ? "" : "disabled"}>${money(spec.buyBronze, "bronze")} · ${esc(t("smith.btnBuy"))}</button>
              </div>
            </div>`;
        }).join("")}`;

      body.onclick = async (e) => {
        if (e.target.closest("#smith-admin-btn") && admin) {
          adminDraft = buildBlacksmithAdminDraft();
          mode = "admin";
          api.repaint();
          return;
        }
        if (e.target.closest("#smith-tab-repair")) {
          cachedDurabilityMap = null;
          mode = "repair";
          api.repaint();
          return;
        }
        const prepBtn = e.target.closest("[data-prep]");
        if (prepBtn && !prepBtn.disabled) {
          activeToolId = prepBtn.dataset.prep;
          slotChoices = initSlotChoices(activeToolId, S.save?.inv || {});
          mode = "prepare";
          api.repaint();
          return;
        }
        const buyBtn = e.target.closest("[data-buy-tool]");
        if (buyBtn && !buyBtn.disabled) {
          buyBtn.disabled = true;
          try { await buyTool(buyBtn.dataset.buyTool); } finally { if (buyBtn.isConnected) buyBtn.disabled = false; }
        }
      };
    }
  });
}

// ── 3. Center NPC: Mestre Ferreiro (Standalone Explanation Only) ────────────
export function openBlacksmithGuideModal() {
  openModal({
    icon: () => svgUiIcon("anvil"),
    title: () => t("smith.npcName"),
    events: ["lang"],
    render(body) {
      body.innerHTML = `
        <div class="smith-npc-card">
          <div class="smith-npc-ico">${svgUiIcon("anvil")}</div>
          <div style="display:grid; gap:3px;">
            <strong style="color:var(--gold); font-size:13.5px;">${esc(t("smith.npcName"))}</strong>
            <p class="muted" style="padding:0; font-size:12.5px; line-height:1.45;">${esc(t("smith.npcIntro"))}</p>
          </div>
        </div>
        <div class="smith-steps-grid">
          <div class="smith-step-card">
            <span class="smith-step-num">1</span>
            <div class="grow">
              <b style="font-size:13px;">${esc(t("smith.guideStep1Title"))}</b>
              <small style="display:block; color:var(--mut); font-size:12px;">${esc(t("smith.guideStep1Desc"))}</small>
            </div>
          </div>
          <div class="smith-step-card">
            <span class="smith-step-num">2</span>
            <div class="grow">
              <b style="font-size:13px;">${esc(t("smith.guideStep2Title"))}</b>
              <small style="display:block; color:var(--mut); font-size:12px;">${esc(t("smith.guideStep2Desc"))}</small>
            </div>
          </div>
          <div class="smith-step-card">
            <span class="smith-step-num">3</span>
            <div class="grow">
              <b style="font-size:13px;">${esc(t("smith.guideStep3Title"))}</b>
              <small style="display:block; color:var(--mut); font-size:12px;">${esc(t("smith.guideStep3Desc"))}</small>
            </div>
          </div>
          <div class="smith-step-card">
            <span class="smith-step-num">4</span>
            <div class="grow">
              <b style="font-size:13px;">${esc(t("smith.guideStep4Title"))}</b>
              <small style="display:block; color:var(--mut); font-size:12px;">${esc(t("smith.guideStep4Desc"))}</small>
            </div>
          </div>
        </div>`;
    }
  });
}

// Backwards-compatible dispatcher routing strictly to separate standalone screens
export function openBlacksmithModal(opts = {}) {
  if (opts?.tab === "assemble") return openBlacksmithAssembleModal();
  if (opts?.tab === "repair") return openBlacksmithAssembleModal({ tab: "repair" });
  if (opts?.tab === "guide") return openBlacksmithGuideModal();
  return openBlacksmithPartsModal();
}
