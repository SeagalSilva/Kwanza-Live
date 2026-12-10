// Restaurante da Cidade:
// - Reposição do sistema: 10 pães por jogador para comprar e restaurar +25 de Energia.
// - Abastecimento por outros jogadores: APENAS pratos prontos cozinhados na Cozinha podem ser depositados para venda.
// - Requer validação do Captcha AdsLab para compras e abastecimento; serviço em mesa em tempo real pelo Garçom Carlos.

import { S, energy, bal, inv } from "../../state.js";
import { t, fmtNum, getLang } from "../../i18n.js";
import { esc } from "../../utils.js";
import { toast } from "../toast.js";
import { openModal, closeModal } from "../modal.js";
import { playEnterBuilding } from "../../systems/audio.js";
import { requestCaptchaVerification } from "./captchaModal.js";
import { auth, increment } from "../../firebase.js";
import { commit, savePath } from "../../systems/db.js";
import { CROPS } from "../../data/crops.js";
import { DISHES, isPreparedDish, listOwnedPreparedDishes, calcRestaurantSalePayout } from "../../data/dishes.js";
import { cropItemId, itemName, itemIcon, itemEmoji } from "../../data/items.js";
import { startRestaurantDiningOrder } from "../../world/restaurantRoom.js";

function localizedFoodLabel(foodId) {
  if (DISHES[foodId]) return itemName(foodId);
  const c = CROPS[foodId];
  if (!c) return itemName(foodId) || foodId;
  return getLang() === "pt" ? (c.namePt || c.nameEn || foodId) : (c.nameEn || c.namePt || foodId);
}

async function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    const token = await auth?.currentUser?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export function openRestaurantModal() {
  playEnterBuilding();

  let activeTab = "eat"; // "eat" | "supply"
  let restaurantData = {
    systemBreadRemaining: 10,
    systemBreadCost: 15,
    systemBreadEnergy: 25,
    playerStock: {}
  };
  let loading = true;
  let actionBusy = false;
  const supplyDraft = {
    dishId: null,
    qty: 1,
    price: null
  };

  const fetchState = async (repaintFn) => {
    try {
      const uid = S.uid || "guest";
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/restaurant/state/${encodeURIComponent(uid)}?_t=${Date.now()}`, {
        cache: "no-store",
        headers
      });
      const data = await res.json();
      if (data && data.success) {
        restaurantData = data;
      }
    } catch (_) {}
    loading = false;
    if (repaintFn) repaintFn();
  };

  openModal({
    title: () => `🍳 ${t("place.restaurant")}`,
    events: ["save", "lang"],
    shouldRepaint: (evt) => {
      if (evt === "lang") return true;
      if (actionBusy) return false;
      if (activeTab === "supply" && evt === "save") return false;
      return true;
    },
    render(body, api) {
      if (loading) {
        fetchState(() => api.repaint());
      }

      const en = energy();
      const bronzeBal = bal("bronze");
      const systemLeft = restaurantData.systemBreadRemaining ?? 10;
      const breadCost = restaurantData.systemBreadCost || 15;
      const breadEnergy = restaurantData.systemBreadEnergy || 25;
      const stock = restaurantData.playerStock || {};
      const energyPct = Math.min(100, Math.round((en.current / Math.max(1, en.max)) * 100));

      let contentHtml = `
        <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px;">
          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
            <div style="font-size: 13px;">
              <span style="color: var(--mut);">${esc(t("rest.currentEnergy"))}</span>
              <strong style="color: var(--gold); margin-left: 4px;">⚡ ${en.current} / ${en.max}</strong>
            </div>
            <div style="font-size: 13px;">
              <span style="color: var(--mut);">${esc(t("rest.balance"))}</span>
              <strong style="color: #f0b78a; margin-left: 4px;">🥉 ${fmtNum(bronzeBal)}</strong>
            </div>
          </div>

          <div style="height: 6px; background: rgba(255,255,255,0.08); border-radius: 99px; overflow: hidden;">
            <div style="width: ${energyPct}%; height: 100%; background: var(--ok); transition: width 0.3s;"></div>
          </div>

          <div class="tabs" style="margin: 4px 0 0;">
            <button class="${activeTab === "eat" ? "on" : ""}" id="tab-eat-btn" type="button" ${actionBusy ? "disabled" : ""}>
              ${esc(t("rest.tabEat"))}
            </button>
            <button class="${activeTab === "supply" ? "on" : ""}" id="tab-supply-btn" type="button" ${actionBusy ? "disabled" : ""}>
              ${esc(t("rest.tabSupply"))}
            </button>
          </div>
        </div>
      `;

      if (activeTab === "eat") {
        if (S.restaurantOrder) {
          contentHtml += `
            <div style="background: rgba(89,209,122,0.14); border: 1px solid rgba(89,209,122,0.45); border-radius: 10px; padding: 9px 11px; margin-bottom: 10px; font-size: 12px; color: #bdf5cf; display: flex; align-items: center; gap: 8px;">
              <span>🪑</span>
              <span>${esc(t("rest.alreadyOrdering"))}</span>
            </div>
          `;
        } else {
          contentHtml += `
            <div style="background: rgba(245,197,24,0.10); border: 1px solid rgba(245,197,24,0.35); border-radius: 10px; padding: 8px 11px; margin-bottom: 10px; font-size: 12px; color: #ffe599; display: flex; align-items: center; gap: 8px;">
              <span>🍽️</span>
              <span>${esc(t("rest.noTakeAwayNotice"))}</span>
            </div>
          `;
        }

        // 1. System Bread Quota Box
        contentHtml += `
          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 24px;">🥖</span>
                <div>
                  <strong style="font-size: 14px; color: var(--gold);">${esc(t("rest.systemBreadTitle"))}</strong>
                  <div style="font-size: 11px; color: var(--mut);">${esc(t("rest.systemBreadSub", { energy: breadEnergy }))}</div>
                </div>
              </div>
              <span style="font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 99px; background: ${systemLeft > 0 ? "rgba(89, 209, 122, 0.2)" : "rgba(255, 107, 107, 0.2)"}; color: ${systemLeft > 0 ? "var(--ok)" : "var(--bad)"};">
                ${esc(t("rest.availableQuota", { n: systemLeft }))}
              </span>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
              <span style="font-size: 13px; font-weight: 700; color: #f0b78a;">${esc(t("rest.priceLabel", { cost: breadCost }))}</span>
              <button id="buy-system-bread-btn" class="btn gold small" type="button" ${actionBusy || systemLeft <= 0 || bronzeBal < breadCost ? "disabled" : ""}>
                ${systemLeft <= 0 ? esc(t("rest.limitReached")) : esc(t("rest.buyEatBread", { energy: breadEnergy }))}
              </button>
            </div>
          </div>
        `;

        // 2. Player-Supplied Prepared Dishes List
        contentHtml += `
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <h3 style="font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--mut); margin: 4px 0 6px;">
              ${esc(t("rest.playerFoodHeader"))}
            </h3>
        `;

        const stockEntries = Object.entries(stock);
        let hasPlayerItems = false;

        for (const [foodId, listArr] of stockEntries) {
          if (!Array.isArray(listArr) || listArr.length === 0) continue;
          for (const item of listArr) {
            if (!item || (Number(item.qty) || 0) <= 0) continue;
            hasPlayerItems = true;
            const dishSpec = DISHES[foodId];
            const cInfo = CROPS[foodId];
            const icon = dishSpec ? itemIcon(foodId) : (cInfo ? itemIcon(cropItemId(foodId)) : (itemIcon(foodId) || "🍲"));
            const name = localizedFoodLabel(foodId);
            const energyGain = Number(item.energyGain) || Number(dishSpec?.energyGain) || 35;

            contentHtml += `
              <div class="row" style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 10px; margin-bottom: 6px;">
                <span class="ico-lg">${icon}</span>
                <div class="grow">
                  <strong style="font-size: 13px;">${esc(name)} <span style="color:#59d17a;font-size:11px;">+${energyGain} ⚡</span></strong>
                  <small style="color: var(--mut); display:block;">${esc(t("rest.sellerStock", { name: item.sellerName || "?", qty: item.qty }))}</small>
                </div>
                <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px;">
                  <span style="font-size: 12px; font-weight: 700; color: #f0b78a;">${item.price} 🥉</span>
                  <button class="btn gold small" data-buy-listing="${esc(item.id)}" data-food="${esc(foodId)}" type="button" ${actionBusy || bronzeBal < item.price ? "disabled" : ""}>
                    ${esc(t("rest.eatDishBtn", { energy: energyGain }))}
                  </button>
                </div>
              </div>
            `;
          }
        }

        if (!hasPlayerItems) {
          contentHtml += `
            <div style="background: rgba(255,255,255,0.03); border: 1px dashed var(--line); border-radius: 12px; padding: 24px 16px; text-align: center; color: var(--mut); font-size: 13px;">
              ${esc(t("rest.emptyTitle"))}<br>
              <span style="color: var(--gold); font-size: 12px; margin-top: 4px; display: inline-block;">
                ${esc(t("rest.emptySub"))}
              </span>
            </div>
          `;
        }

        contentHtml += `</div>`;
      } else {
        // Tab: Supply Restaurant (ONLY prepared dishes cooked in the Kitchen!)
        const ownedDishes = listOwnedPreparedDishes(S.save?.inv || {});
        const selectedDish = ownedDishes.find((d) => d.id === supplyDraft.dishId) || ownedDishes[0] || null;
        if (selectedDish) {
          if (supplyDraft.dishId !== selectedDish.id) {
            supplyDraft.dishId = selectedDish.id;
            supplyDraft.price = selectedDish.spec.suggestedPrice || 22;
            supplyDraft.qty = 1;
          } else {
            supplyDraft.qty = Math.max(1, Math.min(selectedDish.qty, Number(supplyDraft.qty) || 1));
            if (!supplyDraft.price || supplyDraft.price < 1) {
              supplyDraft.price = selectedDish.spec.suggestedPrice || 22;
            }
          }
        }

        const myActiveListings = [];
        for (const [foodId, listArr] of Object.entries(stock)) {
          if (!Array.isArray(listArr)) continue;
          for (const item of listArr) {
            if (item && S.uid && item.sellerUid === S.uid && (Number(item.qty) || 0) > 0) {
              myActiveListings.push({ ...item, foodId });
            }
          }
        }

        contentHtml += `
          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
            <p style="font-size: 12px; color: var(--mut); margin: 0; line-height: 1.45;">
              ${esc(t("rest.supplyDesc"))}
            </p>

            <div style="background: rgba(245,197,24,0.08); border: 1px solid rgba(245,197,24,0.28); border-radius: 10px; padding: 9px 11px; font-size: 12px; color: #ffe599;">
              🚪 ${esc(t("rest.goKitchenHint"))}
            </div>
        `;

        if (ownedDishes.length === 0) {
          contentHtml += `
            <div style="background: rgba(255,255,255,0.03); border: 1px dashed var(--line); border-radius: 12px; padding: 18px 14px; text-align: center; color: var(--mut); font-size: 13px;">
              ${esc(t("rest.noDishesOwned"))}
            </div>
          `;
        } else {
          contentHtml += `
            <div>
              <label style="font-size: 12px; margin: 0 0 4px; color: var(--mut);">${esc(t("rest.selectDishLabel"))}</label>
              <select id="supply-dish-select" style="width: 100%; padding: 10px; border-radius: 8px; background: #0c1510; border: 1px solid var(--line); color: var(--txt); font-size: 14px;">
                ${ownedDishes.map((d) => `<option value="${esc(d.id)}" data-price="${d.spec.suggestedPrice}" ${d.id === supplyDraft.dishId ? "selected" : ""}>${esc(t("rest.dishOwnedOption", { emoji: d.spec.emoji, name: itemName(d.id), energy: d.spec.energyGain, count: d.qty }))}</option>`).join("")}
              </select>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div>
                <label style="font-size: 12px; margin: 0 0 4px; color: var(--mut);">${esc(t("rest.qtyLabel"))}</label>
                <input type="number" id="supply-qty-input" min="1" max="${Math.max(1, selectedDish.qty)}" value="${supplyDraft.qty}" style="width: 100%; padding: 8px 10px; border-radius: 8px; background: #0c1510; border: 1px solid var(--line); color: var(--txt);" />
              </div>
              <div>
                <label style="font-size: 12px; margin: 0 0 4px; color: var(--mut);">${esc(t("rest.priceUnitLabel"))}</label>
                <input type="number" id="supply-price-input" min="1" max="10000" value="${supplyDraft.price}" style="width: 100%; padding: 8px 10px; border-radius: 8px; background: #0c1510; border: 1px solid var(--line); color: var(--txt);" />
              </div>
            </div>

            ${(() => {
              const p = calcRestaurantSalePayout(supplyDraft.price);
              return `<div id="supply-fee-preview" style="font-size: 11.5px; color: #ffe599; background: rgba(245,197,24,0.08); border: 1px solid rgba(245,197,24,0.25); border-radius: 8px; padding: 6px 10px;">${esc(t("rest.kitchenFeePreview", { fee: fmtNum(p.kitchenFee), net: fmtNum(p.sellerEarnings) }))}</div>`;
            })()}

            <button id="submit-supply-btn" class="btn gold big" type="button" style="margin-top: 6px;" ${actionBusy ? "disabled" : ""}>
              ${esc(t("rest.supplySubmitBtn"))}
            </button>
          `;
        }

        if (myActiveListings.length > 0) {
          contentHtml += `
            <div style="margin-top: 4px; border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 6px;">
              <strong style="font-size: 12px; color: var(--gold);">${esc(t("rest.playerFoodHeader"))}</strong>
              ${myActiveListings.map((item) => `
                <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.22); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font-size: 12px;">
                  <span>${item.foodEmoji || "🍲"} ${esc(localizedFoodLabel(item.foodId))} ×${fmtNum(item.qty)}</span>
                  <span style="color: #f0b78a; font-weight: 700;">${fmtNum(item.price)} 🥉</span>
                </div>
              `).join("")}
            </div>
          `;
        }

        contentHtml += `</div>`;
      }

      body.innerHTML = contentHtml;

      // Event Listeners
      const tabEatBtn = body.querySelector("#tab-eat-btn");
      if (tabEatBtn) {
        tabEatBtn.onclick = () => {
          if (actionBusy) return;
          activeTab = "eat";
          api.repaint();
        };
      }
      const tabSupplyBtn = body.querySelector("#tab-supply-btn");
      if (tabSupplyBtn) {
        tabSupplyBtn.onclick = () => {
          if (actionBusy) return;
          activeTab = "supply";
          api.repaint();
        };
      }

      // Buy System Bread
      const buyBreadBtn = body.querySelector("#buy-system-bread-btn");
      if (buyBreadBtn) {
        buyBreadBtn.onclick = async () => {
          if (actionBusy) return;
          if (!S.uid) {
            toast(t("rest.signInBuy"), "bad");
            return;
          }
          if (S.restaurantOrder) {
            toast(t("rest.alreadyOrdering"), "bad");
            closeModal();
            return;
          }
          if (bal("bronze") < breadCost) {
            toast(t("msg.notEnough"), "bad");
            return;
          }

          actionBusy = true;
          buyBreadBtn.disabled = true;
          try {
            const captchaToken = await requestCaptchaVerification({
              title: t("place.restaurant"),
              confirmQuestion: t("captcha.restBreadQuestion", { cost: breadCost, energy: breadEnergy })
            });
            if (!captchaToken) return;

            const headers = await getAuthHeaders({ "Content-Type": "application/json" });
            const res = await fetch("/api/restaurant/buy", {
              method: "POST",
              headers,
              body: JSON.stringify({
                uid: S.uid,
                name: S.profile?.username || "Jogador",
                cityId: S.currentCity || "kwanza_central",
                type: "system_bread",
                foodEmoji: "🥖",
                foodName: t("rest.systemBreadTitle"),
                captchaToken
              })
            });
            const data = await res.json();
            if (data && data.success) {
              const cost = Number(data.cost) || breadCost;
              const ok = await commit({
                [savePath(S.uid, "wallet/bronze")]: increment(-cost)
              });
              if (ok && S.save?.wallet) {
                S.save.wallet.bronze = Math.max(0, bal("bronze") - cost);
              }
              startRestaurantDiningOrder({
                orderId: data.order?.id || null,
                orderToken: data.orderToken || null,
                foodId: "bread",
                foodEmoji: "🥖",
                foodName: t("rest.systemBreadTitle"),
                energyGain: Number(data.energyGain) || breadEnergy,
                snapshot: data.snapshot || null
              });
              closeModal();
            } else {
              toast(data.error || t("rest.breadError"), "bad");
            }
          } catch (_) {
            toast(t("rest.connError"), "bad");
          } finally {
            actionBusy = false;
            buyBreadBtn.disabled = false;
          }
        };
      }

      // Buy Player Food (Prepared Dishes)
      body.querySelectorAll("[data-buy-listing]").forEach((btn) => {
        btn.onclick = async () => {
          if (actionBusy) return;
          if (!S.uid) {
            toast(t("rest.signInBuy"), "bad");
            return;
          }
          if (S.restaurantOrder) {
            toast(t("rest.alreadyOrdering"), "bad");
            closeModal();
            return;
          }
          const listingId = btn.getAttribute("data-buy-listing");
          const foodId = btn.getAttribute("data-food");
          const dishSpec = DISHES[foodId];
          const cInfo = CROPS[foodId];
          const foodEmoji = dishSpec ? dishSpec.emoji : (cInfo ? cInfo.emoji : (itemEmoji(foodId) || "🍲"));
          const foodName = localizedFoodLabel(foodId);

          actionBusy = true;
          btn.disabled = true;
          try {
            const captchaToken = await requestCaptchaVerification({
              title: t("place.restaurant"),
              confirmQuestion: t("captcha.restFoodQuestion")
            });
            if (!captchaToken) return;

            const headers = await getAuthHeaders({ "Content-Type": "application/json" });
            const res = await fetch("/api/restaurant/buy", {
              method: "POST",
              headers,
              body: JSON.stringify({
                uid: S.uid,
                name: S.profile?.username || "Jogador",
                cityId: S.currentCity || "kwanza_central",
                type: "player_food",
                listingId,
                foodId,
                foodEmoji,
                foodName,
                captchaToken
              })
            });
            const data = await res.json();
            if (data && data.success) {
              const cost = Number(data.cost) || 15;
              const ok = await commit({
                [savePath(S.uid, "wallet/bronze")]: increment(-cost)
              });
              if (ok && S.save?.wallet) {
                S.save.wallet.bronze = Math.max(0, bal("bronze") - cost);
              }

              startRestaurantDiningOrder({
                orderId: data.order?.id || null,
                orderToken: data.orderToken || null,
                foodId,
                foodEmoji,
                foodName,
                energyGain: Number(data.energyGain) || Number(dishSpec?.energyGain) || 35,
                snapshot: data.snapshot || null
              });
              closeModal();
            } else {
              toast(data.error || t("rest.buyError"), "bad");
            }
          } catch (_) {
            toast(t("rest.connError"), "bad");
          } finally {
            actionBusy = false;
            btn.disabled = false;
          }
        };
      });

      const dishSelect = body.querySelector("#supply-dish-select");
      const supplyQtyInput = body.querySelector("#supply-qty-input");
      const supplyPriceInput = body.querySelector("#supply-price-input");
      const feePreviewEl = body.querySelector("#supply-fee-preview");
      const updateFeePreview = (unitPrice) => {
        if (!feePreviewEl) return;
        const p = calcRestaurantSalePayout(unitPrice);
        feePreviewEl.textContent = t("rest.kitchenFeePreview", {
          fee: fmtNum(p.kitchenFee),
          net: fmtNum(p.sellerEarnings)
        });
      };
      if (dishSelect && supplyPriceInput) {
        dishSelect.onchange = () => {
          supplyDraft.dishId = dishSelect.value;
          const opt = dishSelect.selectedOptions?.[0];
          const p = Number(opt?.getAttribute("data-price"));
          if (p > 0) {
            supplyPriceInput.value = String(p);
            supplyDraft.price = p;
            updateFeePreview(p);
          }
        };
      }
      if (supplyQtyInput) {
        supplyQtyInput.oninput = () => {
          const val = Math.floor(Number(supplyQtyInput.value));
          if (Number.isFinite(val) && val > 0) supplyDraft.qty = val;
        };
      }
      if (supplyPriceInput) {
        supplyPriceInput.oninput = () => {
          const val = Math.floor(Number(supplyPriceInput.value));
          if (Number.isFinite(val) && val > 0) {
            supplyDraft.price = val;
            updateFeePreview(val);
          }
        };
      }

      // Submit Supply (Prepared Dishes ONLY)
      const supplyBtn = body.querySelector("#submit-supply-btn");
      if (supplyBtn) {
        supplyBtn.onclick = async () => {
          if (actionBusy) return;
          if (!S.uid) {
            toast(t("rest.signInSupply"), "bad");
            return;
          }
          const dishId = body.querySelector("#supply-dish-select")?.value;
          const qty = Math.floor(Number(body.querySelector("#supply-qty-input")?.value));
          const price = Math.floor(Number(body.querySelector("#supply-price-input")?.value));

          if (!dishId || !isPreparedDish(dishId)) {
            toast(t("rest.onlyDishesError"), "bad");
            return;
          }
          const currentOwned = inv(dishId);
          if (isNaN(qty) || qty < 1 || currentOwned < qty) {
            toast(t("rest.invalidQty"), "bad");
            return;
          }
          if (isNaN(price) || price < 1) {
            toast(t("rest.invalidPrice"), "bad");
            return;
          }

          actionBusy = true;
          supplyBtn.disabled = true;
          try {
            const captchaToken = await requestCaptchaVerification({
              title: t("place.restaurant"),
              confirmQuestion: t("captcha.restSupplyQuestion", {
                qty,
                item: localizedFoodLabel(dishId),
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
              const ok = await commit({
                [savePath(S.uid, `inv/${dishId}`)]: increment(-qty)
              });
              if (ok && S.save?.inv) {
                S.save.inv[dishId] = Math.max(0, inv(dishId) - qty);
              }
              if (data.playerStock) {
                restaurantData.playerStock = data.playerStock;
              }
              toast(t("rest.supplySuccess", { qty, name: localizedFoodLabel(dishId) }), "good");
              supplyDraft.qty = 1;
              activeTab = "eat";
              api.repaint();
              fetchState(() => api.repaint());
            } else {
              toast(data.error || t("rest.supplyError"), "bad");
            }
          } catch (_) {
            toast(t("rest.connError"), "bad");
          } finally {
            actionBusy = false;
            supplyBtn.disabled = false;
          }
        };
      }
    }
  });
}
