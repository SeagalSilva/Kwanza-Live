// Restaurant Kitchen Cooking & Prepared Dish Supply Modal.
// Players cook harvested crops, eggs, milk, and fish into prepared dishes ("pratos prontos"),
// then supply ONLY prepared dishes into the Restaurant stock for sale.
import { S, inv } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import {
  DISHES,
  DISH_IDS,
  maxCookableQty,
  canCookDish,
  listOwnedPreparedDishes
} from "../../data/dishes.js";
import { itemIcon, itemName } from "../../data/items.js";
import { auth, increment } from "../../firebase.js";
import { commit, savePath } from "../../systems/db.js";
import { playHarvest, playEnterBuilding } from "../../systems/audio.js";
import { requestCaptchaVerification } from "./captchaModal.js";
import { spawnKitchenCookFx } from "../../world/kitchenRoom.js";
import { toast } from "../toast.js";
import { openModal, closeModal } from "../modal.js";

async function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    const token = await auth?.currentUser?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export function openKitchenModal({ initialTab = "cook", me = null } = {}) {
  let activeTab = initialTab === "supply" ? "supply" : "cook";
  let cookingState = null; // { dishId, qty, startedAt, durationMs }
  let cookTimerId = null;
  let qtyByDish = {};
  let supplyBusy = false;

  const stopCookTimer = () => {
    if (cookTimerId) {
      clearInterval(cookTimerId);
      cookTimerId = null;
    }
  };

  openModal({
    title: () => `👨‍🍳 ${t("kitchen.modalTitle")}`,
    events: ["save", "lang"],
    shouldRepaint: (evt) => evt === "lang" || (!cookingState && !supplyBusy && activeTab !== "supply" && evt === "save"),
    onClose: () => {
      stopCookTimer();
    },
    render(body, api) {
      const invMap = S.save?.inv || {};

      let html = `
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div style="background:rgba(245,197,24,0.10); border:1px solid rgba(245,197,24,0.34); border-radius:10px; padding:8px 11px; font-size:12px; color:#ffe599;">
            🍳 ${esc(t("kitchen.ruleBanner"))}
          </div>

          <div class="tabs" style="margin:0;">
            <button id="kitchen-tab-cook" class="${activeTab === "cook" ? "on" : ""}" type="button">
              🔥 ${esc(t("kitchen.tabCook"))}
            </button>
            <button id="kitchen-tab-supply" class="${activeTab === "supply" ? "on" : ""}" type="button">
              🍽️ ${esc(t("kitchen.tabSupply"))}
            </button>
          </div>
      `;

      if (activeTab === "cook") {
        if (cookingState) {
          const spec = DISHES[cookingState.dishId];
          const elapsed = Math.max(0, Date.now() - cookingState.startedAt);
          const pct = Math.min(100, Math.round((elapsed / cookingState.durationMs) * 100));
          html += `
            <div style="background:var(--panel-2); border:1px solid var(--gold); border-radius:12px; padding:16px; text-align:center; display:flex; flex-direction:column; gap:10px; align-items:center;">
              <div style="font-size:34px;">${spec?.emoji || "🍲"} 🔥</div>
              <strong style="font-size:15px; color:var(--gold);">${esc(t("kitchen.cookingProgress", { qty: cookingState.qty, name: itemName(cookingState.dishId) }))}</strong>
              <div style="width:100%; height:10px; background:rgba(255,255,255,0.1); border-radius:99px; overflow:hidden;">
                <div style="width:${pct}%; height:100%; background:linear-gradient(90deg, #ff7a29, #f5c518); transition:width 0.1s;"></div>
              </div>
              <small style="color:var(--mut);">${pct}%</small>
            </div>
          `;
        } else {
          html += `<div style="display:flex; flex-direction:column; gap:8px;">`;
          for (const dishId of DISH_IDS) {
            const spec = DISHES[dishId];
            const ownedCount = inv(dishId);
            const maxBatch = maxCookableQty(invMap, dishId);
            const chosenQty = Math.max(1, Math.min(Math.max(1, maxBatch), Number(qtyByDish[dishId]) || 1));
            qtyByDish[dishId] = chosenQty;

            const ingPills = spec.ingredients.map((ing) => {
              const have = inv(ing.itemId);
              const need = ing.qty * chosenQty;
              const ok = have >= need;
              const col = ok ? "var(--ok)" : "var(--bad)";
              return `<span style="display:inline-flex; align-items:center; gap:4px; font-size:11px; padding:2px 7px; border-radius:99px; border:1px solid ${col}; color:${col}; background:rgba(0,0,0,0.22);">
                <span class="ico-sm">${itemIcon(ing.itemId)}</span>
                ${esc(itemName(ing.itemId))}: ${fmtNum(have)}/${fmtNum(need)}
              </span>`;
            }).join(" ");

            html += `
              <div style="background:var(--panel-2); border:1px solid var(--line); border-radius:12px; padding:11px; display:flex; flex-direction:column; gap:8px;">
                <div style="display:flex; align-items:center; gap:10px;">
                  <span class="ico-lg">${itemIcon(dishId)}</span>
                  <div style="flex:1; min-width:0;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      <strong style="font-size:14px;">${esc(itemName(dishId))}</strong>
                      <span style="font-size:11px; font-weight:700; color:#59d17a;">+${spec.energyGain} ⚡</span>
                      <span style="font-size:11px; color:var(--mut);">· ${esc(t("kitchen.ownedBag", { n: fmtNum(ownedCount) }))}</span>
                    </div>
                    <small style="color:var(--mut); display:block; margin-top:2px;">${esc(t(spec.descKey))}</small>
                  </div>
                </div>

                <div style="display:flex; flex-wrap:wrap; gap:5px;">
                  ${ingPills}
                </div>

                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:2px;">
                  <div style="display:flex; align-items:center; gap:4px;">
                    <button class="btn small" type="button" data-qty-minus="${dishId}" ${maxBatch <= 1 || chosenQty <= 1 ? "disabled" : ""}>-</button>
                    <span style="font-size:12px; font-weight:700; min-width:26px; text-align:center;">${chosenQty}×</span>
                    <button class="btn small" type="button" data-qty-plus="${dishId}" ${maxBatch <= chosenQty ? "disabled" : ""}>+</button>
                  </div>
                  <button class="btn gold small" type="button" data-cook-dish="${dishId}" ${maxBatch < 1 ? "disabled" : ""}>
                    🔥 ${esc(t("kitchen.cookBtn", { sec: spec.cookSeconds.toFixed(1) }))}
                  </button>
                </div>
              </div>
            `;
          }
          html += `</div>`;
        }
      } else {
        // Tab 2: Supply Restaurant with ONLY prepared dishes
        const ownedDishes = listOwnedPreparedDishes(invMap);
        html += `
          <div style="background:var(--panel-2); border:1px solid var(--line); border-radius:12px; padding:14px; display:flex; flex-direction:column; gap:12px;">
            <p style="font-size:12px; color:var(--mut); margin:0; line-height:1.45;">
              ${esc(t("rest.supplyDesc"))}
            </p>
            <div style="background:rgba(245,197,24,0.1); border:1px solid rgba(245,197,24,0.3); border-radius:8px; padding:8px 10px; font-size:11.5px; color:#ffd84d;">
              📬 <strong>Correio Central:</strong> Os ganhos das vendas dos pratos no restaurante são enviados automaticamente para o seu <strong>Correio (Post Office)</strong> para levantamento!
            </div>
        `;

        if (ownedDishes.length === 0) {
          html += `
            <div style="background:rgba(255,255,255,0.03); border:1px dashed var(--line); border-radius:12px; padding:18px 14px; text-align:center; display:flex; flex-direction:column; gap:10px; align-items:center;">
              <span style="font-size:13px; color:var(--mut);">${esc(t("rest.noDishesOwned"))}</span>
              <button id="kitchen-go-cook-btn" class="btn gold small" type="button">🔥 ${esc(t("kitchen.tabCook"))}</button>
            </div>
          `;
        } else {
          const firstDish = ownedDishes[0];
          html += `
            <div>
              <label style="font-size:12px; margin:0 0 4px; color:var(--mut);">${esc(t("rest.selectDishLabel"))}</label>
              <select id="kitchen-supply-select" style="width:100%; padding:10px; border-radius:8px; background:#0c1510; border:1px solid var(--line); color:var(--txt); font-size:14px;">
                ${ownedDishes.map((d) => `<option value="${d.id}" data-price="${d.spec.suggestedPrice}">${esc(t("rest.dishOwnedOption", { emoji: d.spec.emoji, name: itemName(d.id), energy: d.spec.energyGain, count: d.qty }))}</option>`).join("")}
              </select>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:12px; margin:0 0 4px; color:var(--mut);">${esc(t("rest.qtyLabel"))}</label>
                <input type="number" id="kitchen-supply-qty" min="1" max="100" value="1" style="width:100%; padding:8px 10px; border-radius:8px; background:#0c1510; border:1px solid var(--line); color:var(--txt);" />
              </div>
              <div>
                <label style="font-size:12px; margin:0 0 4px; color:var(--mut);">${esc(t("rest.priceUnitLabel"))}</label>
                <input type="number" id="kitchen-supply-price" min="1" max="10000" value="${firstDish.spec.suggestedPrice}" style="width:100%; padding:8px 10px; border-radius:8px; background:#0c1510; border:1px solid var(--line); color:var(--txt);" />
              </div>
            </div>

            <button id="kitchen-supply-submit" class="btn gold big" type="button">
              🍽️ ${esc(t("rest.supplySubmitBtn"))}
            </button>
          `;
        }
        html += `</div>`;
      }

      html += `</div>`;
      body.innerHTML = html;

      // Wire events
      const cookTabBtn = body.querySelector("#kitchen-tab-cook");
      if (cookTabBtn) cookTabBtn.onclick = () => {
        if (cookingState) return;
        activeTab = "cook";
        api.repaint();
      };
      const supplyTabBtn = body.querySelector("#kitchen-tab-supply");
      if (supplyTabBtn) supplyTabBtn.onclick = () => {
        if (cookingState) return;
        activeTab = "supply";
        api.repaint();
      };
      const goCookBtn = body.querySelector("#kitchen-go-cook-btn");
      if (goCookBtn) goCookBtn.onclick = () => {
        activeTab = "cook";
        api.repaint();
      };

      body.querySelectorAll("[data-qty-minus]").forEach((btn) => {
        btn.onclick = () => {
          const id = btn.getAttribute("data-qty-minus");
          qtyByDish[id] = Math.max(1, (Number(qtyByDish[id]) || 1) - 1);
          api.repaint();
        };
      });
      body.querySelectorAll("[data-qty-plus]").forEach((btn) => {
        btn.onclick = () => {
          const id = btn.getAttribute("data-qty-plus");
          const maxB = maxCookableQty(S.save?.inv || {}, id);
          qtyByDish[id] = Math.min(Math.max(1, maxB), (Number(qtyByDish[id]) || 1) + 1);
          api.repaint();
        };
      });

      body.querySelectorAll("[data-cook-dish]").forEach((btn) => {
        btn.onclick = () => {
          if (!S.uid) {
            toast(t("rest.signInSupply"), "bad");
            return;
          }
          const dishId = btn.getAttribute("data-cook-dish");
          const spec = DISHES[dishId];
          const qty = Math.max(1, Number(qtyByDish[dishId]) || 1);
          if (!spec || !canCookDish(S.save?.inv || {}, dishId, qty)) {
            toast(t("kitchen.missingIngredients"), "bad");
            return;
          }

          const durationMs = Math.round((spec.cookSeconds || 2.2) * 1000);
          cookingState = { dishId, qty, startedAt: Date.now(), durationMs };
          spawnKitchenCookFx(me, spec.emoji);
          playEnterBuilding();
          api.repaint();

          stopCookTimer();
          cookTimerId = setInterval(async () => {
            if (!cookingState) {
              stopCookTimer();
              return;
            }
            if (Date.now() - cookingState.startedAt < cookingState.durationMs) {
              api.repaint();
              return;
            }
            stopCookTimer();
            const finished = cookingState;
            cookingState = null;

            if (!canCookDish(S.save?.inv || {}, finished.dishId, finished.qty)) {
              toast(t("kitchen.missingIngredients"), "bad");
              api.repaint();
              return;
            }

            const patch = {};
            for (const ing of DISHES[finished.dishId].ingredients) {
              const need = ing.qty * finished.qty;
              const nextVal = Math.max(0, inv(ing.itemId) - need);
              S.save.inv[ing.itemId] = nextVal;
              patch[savePath(S.uid, `inv/${ing.itemId}`)] = increment(-need);
            }
            const nextDishQty = inv(finished.dishId) + finished.qty;
            S.save.inv[finished.dishId] = nextDishQty;
            patch[savePath(S.uid, `inv/${finished.dishId}`)] = increment(finished.qty);

            await commit(patch).catch(() => {});
            playHarvest();
            toast(t("kitchen.cookedSuccess", { qty: finished.qty, name: itemName(finished.dishId) }), "good", 4200);
            qtyByDish[finished.dishId] = 1;
            api.repaint();
          }, 120);
        };
      });

      const supplySelect = body.querySelector("#kitchen-supply-select");
      const supplyPrice = body.querySelector("#kitchen-supply-price");
      if (supplySelect && supplyPrice) {
        supplySelect.onchange = () => {
          const opt = supplySelect.selectedOptions?.[0];
          const p = opt?.getAttribute("data-price");
          if (p) supplyPrice.value = p;
        };
      }

      const supplySubmit = body.querySelector("#kitchen-supply-submit");
      if (supplySubmit) {
        supplySubmit.onclick = async () => {
          if (supplyBusy) return;
          if (!S.uid) {
            toast(t("rest.signInSupply"), "bad");
            return;
          }
          const dishId = body.querySelector("#kitchen-supply-select")?.value;
          const qty = Math.floor(Number(body.querySelector("#kitchen-supply-qty")?.value));
          const price = Math.floor(Number(body.querySelector("#kitchen-supply-price")?.value));
          const currentOwned = inv(dishId);

          if (!dishId || !DISHES[dishId]) {
            toast(t("rest.onlyDishesError"), "bad");
            return;
          }
          if (isNaN(qty) || qty < 1 || currentOwned < qty) {
            toast(t("rest.invalidQty"), "bad");
            return;
          }
          if (isNaN(price) || price < 1) {
            toast(t("rest.invalidPrice"), "bad");
            return;
          }

          supplyBusy = true;
          supplySubmit.disabled = true;
          try {
            const captchaToken = await requestCaptchaVerification({
              title: t("place.restaurant"),
              confirmQuestion: t("captcha.restSupplyQuestion", {
                qty,
                item: itemName(dishId),
                price
              })
            });
            if (!captchaToken) return;

            const headers = await getAuthHeaders({ "Content-Type": "application/json" });
            const res = await fetch("/api/restaurant/deposit", {
              method: "POST",
              headers,
              body: JSON.stringify({
                uid: S.uid,
                name: S.profile?.username || "Jogador",
                foodId: dishId,
                qty,
                price,
                captchaToken
              })
            });
            const data = await res.json();
            if (data && data.success) {
              const ok = await commit({ [savePath(S.uid, `inv/${dishId}`)]: increment(-qty) });
              if (ok && S.save?.inv) {
                S.save.inv[dishId] = Math.max(0, inv(dishId) - qty);
              }
              toast(t("rest.supplySuccess", { qty, name: itemName(dishId) }), "good");
              api.repaint();
            } else {
              toast(data.error || t("rest.supplyError"), "bad");
            }
          } catch (_) {
            toast(t("rest.connError"), "bad");
          } finally {
            supplyBusy = false;
            supplySubmit.disabled = false;
          }
        };
      }
    }
  });
}
