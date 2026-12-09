import { S } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import {
  isAdmin,
  getGovernmentState,
  voteForCandidate,
  registerCandidate,
  chooseCity,
  issuePresidentDecree,
  adminAddLand,
  adminUpdateMap,
  adminCreateCity,
  adminRenameCity,
  adminDeleteCity,
  adminBroadcastNotification
} from "../../systems/government.js";
import { requestNotificationPermission, getNotificationPermission } from "../../systems/notifications.js";
import { enterMapEditMode } from "../../world/editor.js";
import { triggerAdminInterstitial, triggerAdminSignBanner, triggerAdminSignBanner5Min } from "../../systems/ads.js";
import { openModal } from "../modal.js";
import { toast } from "../toast.js";

function mergeGovResponse(prev, res) {
  if (!res || typeof res !== "object") return prev;
  const base = res.govState && typeof res.govState === "object"
    ? { ...(prev || {}), ...res.govState, ...res }
    : { ...(prev || {}), ...res };
  return base;
}

export function openGovernment() {
  let cachedState = null;
  let renderSeq = 0;
  let busy = false;

  openModal({
    title: () => `🏛️ ${t("place.government")}`,
    events: ["lang", "notifications:changed"],
    async render(body, api) {
      const seq = ++renderSeq;
      if (!cachedState) {
        body.innerHTML = `<div class="center muted" style="padding: 24px;">${esc(t("loading"))}</div>`;
        const fetched = await getGovernmentState();
        if (seq !== renderSeq || !body.isConnected) return;
        cachedState = fetched;
      }

      const admin = isAdmin();
      const pres = cachedState.president;
      const isPresident = !!pres && pres.uid === S.uid;
      const candidates = cachedState.candidates || [];
      const cities = cachedState.cities || [{ id: "kwanza_central", name: "Kwanza Central" }];
      const rawCityId = (cachedState.playerCities && cachedState.playerCities[S.uid]) || S.currentCity || cities[0]?.id || "kwanza_central";
      const currentCityObj = cities.find((c) => c.id === rawCityId) || cities[0];
      const currentCityId = currentCityObj?.id || rawCityId;
      const activeCityMap = (cachedState.cityMaps && cachedState.cityMaps[currentCityId]) || cachedState.mapConfig || {};
      const decree = (cachedState.cityDecrees && cachedState.cityDecrees[currentCityId]) || null;

      body.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 14px; padding: 14px; display: grid; gap: 8px;">
            <h3 style="margin: 0; font-size: 14px;">🔔 ${esc(t("notif.cardTitle"))}</h3>
            <p class="muted" style="font-size: 12px; margin: 0;">${esc(t("notif.cardDesc"))}</p>
            <button id="notif-enable-btn" class="btn gold small" type="button">
              ${getNotificationPermission() === "granted" ? "✅ " + esc(t("notif.enabled")) : esc(t("notif.enableBtn"))}
            </button>
          </div>

          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 14px; padding: 14px; text-align: center;">
            <div style="font-size: 36px; margin-bottom: 4px;">👑</div>
            <span class="muted" style="font-size: 12px; text-transform: uppercase; letter-spacing: .06em;">${esc(t("gov.presidentTitle"))}</span>
            <h3 style="font-size: 18px; color: var(--gold); margin: 4px 0;">${esc(pres ? pres.name : t("gov.noPresident"))}</h3>
            <p class="muted" style="font-size: 12px; margin: 0;">${esc(t("gov.presidentDesc"))}</p>
          </div>

          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 14px; padding: 14px; display: grid; gap: 8px;">
            <h3 style="margin: 0; font-size: 14px;">🏙️ ${esc(t("gov.cityTitle"))}</h3>
            <p class="muted" style="font-size: 12px; margin: 0;">${esc(t("gov.currentCity"))}: <b style="color: var(--txt);">${esc(currentCityObj?.name || currentCityId)}</b></p>
            <div style="display: flex; gap: 8px;">
              <select id="gov-city-select" style="flex: 1;">
                ${cities.map((c) => `<option value="${esc(c.id)}" ${c.id === currentCityId ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
              </select>
              <button id="gov-city-btn" class="btn alt small" type="button">${esc(t("gov.btnMoveCity"))}</button>
            </div>
            ${decree ? `
              <div style="background: rgba(245, 197, 24, 0.08); border: 1px solid rgba(245, 197, 24, 0.35); border-radius: 10px; padding: 10px; margin-top: 4px;">
                <div style="font-size: 12px; color: var(--gold); font-weight: 700;">📜 ${esc(decree.title)}</div>
                <div style="font-size: 12px; margin-top: 3px;">${esc(decree.message)}</div>
                <div class="muted" style="font-size: 11px; margin-top: 4px;">— ${esc(decree.byName || "?")}</div>
              </div>
            ` : `<p class="muted" style="font-size: 12px; margin: 0;">${esc(t("gov.noDecree"))}</p>`}
          </div>

          ${isPresident ? `
            <div style="background: rgba(89, 209, 122, 0.08); border: 1px solid var(--good); border-radius: 14px; padding: 14px; display: grid; gap: 8px;">
              <h3 style="margin: 0; font-size: 14px; color: var(--good);">📜 ${esc(t("gov.presidentActions"))}</h3>
              <input id="pres-decree-title" type="text" maxlength="60" placeholder="${esc(t("gov.decreeTitlePh"))}" />
              <textarea id="pres-decree-msg" rows="2" maxlength="200" placeholder="${esc(t("gov.decreeMsgPh"))}"></textarea>
              <button id="pres-decree-btn" class="btn small" type="button">${esc(t("gov.btnPublishDecree"))}</button>
            </div>
          ` : ""}

          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 14px; padding: 14px; display: grid; gap: 10px;">
            <h3 style="margin: 0; font-size: 14px;">🗳️ ${esc(t("gov.electionsTitle"))}</h3>
            ${candidates.length === 0 ? `<p class="muted" style="font-size: 13px;">${esc(t("gov.noCandidates"))}</p>` :
              candidates.map((c) => `
                <div style="display: flex; align-items: center; justify-content: space-between; background: rgba(0,0,0,0.2); padding: 8px 12px; border-radius: 10px;">
                  <div>
                    <b>${esc(c.name)}</b>
                    <span class="muted" style="font-size: 12px; margin-left: 8px;">(${c.votes || 0} ${esc(t("gov.votes"))})</span>
                  </div>
                  <button class="btn gold small" data-vote="${c.uid}" type="button">${esc(t("gov.btnVote"))}</button>
                </div>
              `).join("")}
            <button id="gov-run-btn" class="btn alt small" type="button" style="margin-top: 4px;">
              ${esc(t("gov.btnRun"))}
            </button>
          </div>

          ${admin ? `
            <div style="background: rgba(245, 197, 24, 0.08); border: 1px solid var(--gold); border-radius: 14px; padding: 14px; display: grid; gap: 10px;">
              <h3 style="color: var(--gold); margin: 0; font-size: 14px;">🛡️ ${esc(t("gov.adminPanel"))}</h3>
              <p class="muted" style="font-size: 12px; margin: 0;">${esc(t("gov.adminDesc"))}</p>
              <div style="font-size: 12px; color: var(--gold); font-weight: 700;">🏙️ ${esc(t("gov.editingCityLabel", { city: currentCityObj?.name || currentCityId }))}</div>

              <div style="display: grid; gap: 6px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; margin: 0;">${esc(t("gov.mapSizeLabel"))}</label>
                <div style="display: flex; gap: 8px;">
                  <input id="admin-map-w" type="number" min="20" max="200" placeholder="Width" value="${activeCityMap.width || 48}" style="width: 50%;" />
                  <input id="admin-map-h" type="number" min="20" max="200" placeholder="Height" value="${activeCityMap.height || 40}" style="width: 50%;" />
                </div>
                <button id="admin-update-size" class="btn alt small" type="button">${esc(t("gov.btnUpdateSize"))}</button>
              </div>

              <div style="display: grid; gap: 6px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; margin: 0;">${esc(t("gov.dragEditLabel"))}</label>
                <p class="muted" style="font-size: 11px; margin: 0;">${esc(t("gov.dragEditDesc"))}</p>
                <button id="admin-edit-map-mode" class="btn gold small" type="button">✋ ${esc(t("gov.btnEnterEditMode"))}</button>
              </div>

              <div style="display: grid; gap: 8px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; margin: 0;">${esc(t("gov.addLandLabel"))}</label>
                <p class="muted" style="font-size: 11px; margin: 0; line-height: 1.35;">${esc(t("gov.addLandHint"))}</p>
                <input id="admin-land-id" type="text" placeholder="${esc(t("gov.landIdPlaceholder"))}" />
                <div style="display: flex; gap: 8px;">
                  <input id="admin-land-x" type="number" min="2" max="200" placeholder="X" style="width: 50%;" />
                  <input id="admin-land-y" type="number" min="2" max="200" placeholder="Y" style="width: 50%;" />
                </div>
                <input id="admin-land-price" type="number" min="1" max="100000" placeholder="${esc(t("gov.landPricePlaceholder"))}" />
                <button id="admin-add-land" class="btn gold" type="button">${esc(t("gov.btnAddLand"))}</button>
              </div>

              <div style="display: grid; gap: 8px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; margin: 0;">🏙️ ${esc(t("gov.adminCitiesLabel"))}</label>
                <div style="display: flex; gap: 6px;">
                  <input id="admin-new-city-name" type="text" maxlength="32" placeholder="${esc(t("gov.cityNamePh"))}" style="flex: 1;" />
                  <button id="admin-create-city" class="btn gold small" type="button">${esc(t("gov.btnCreateCity"))}</button>
                </div>
                ${cities.map((c) => `
                  <div style="display: flex; gap: 6px; align-items: center;">
                    <input type="text" maxlength="32" value="${esc(c.name)}" data-city-name="${esc(c.id)}" style="flex: 1; padding: 7px 10px; font-size: 13px;" />
                    <button class="btn alt small" data-rename-city="${esc(c.id)}" type="button">${esc(t("gov.btnRenameCity"))}</button>
                    <button class="btn small" data-delete-city="${esc(c.id)}" type="button" ${cities.length <= 1 ? "disabled" : ""}>🗑️</button>
                  </div>
                `).join("")}
              </div>
              <div style="display: grid; gap: 6px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; color: var(--gold); font-weight: 700;">📢 ${esc(t("notif.adminTitle"))}</label>
                <p class="muted" style="font-size: 11px; margin: 0;">${esc(t("notif.adminDesc"))}</p>
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                  <button id="admin-preset-withdraw" class="btn alt small" type="button">${esc(t("notif.presetWithdrawBtn"))}</button>
                  <button id="admin-preset-entry" class="btn alt small" type="button">${esc(t("notif.presetEntryBtn"))}</button>
                </div>
                <input id="admin-notif-title" type="text" maxlength="60" placeholder="${esc(t("notif.adminTitlePh"))}" />
                <textarea id="admin-notif-msg" rows="2" maxlength="250" placeholder="${esc(t("notif.adminMsgPh"))}"></textarea>
                <button id="admin-send-notif-btn" class="btn gold small" type="button">${esc(t("notif.adminSendBtn"))}</button>
              </div>

              <div style="display: grid; gap: 6px; border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;">
                <label style="font-size: 12px; margin: 0;">🪧 ${esc(t("gov.adBannerTestLabel"))}</label>
                <p class="muted" style="font-size: 11px; margin: 0; line-height: 1.35;">${esc(t("gov.adBannerTestDesc"))}</p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <button id="admin-test-banner-5m" class="btn alt small" type="button" style="flex: 1;">⏱️ ${esc(t("gov.btnTestBanner5m"))}</button>
                  <button id="admin-test-banner-now" class="btn gold small" type="button" style="flex: 1;">🪧 ${esc(t("gov.btnTestBannerNow"))}</button>
                  <button id="admin-test-interstitial" class="btn alt small" type="button" style="flex: 1;">📺 ${esc(t("gov.btnTestInterstitial"))}</button>
                </div>
              </div>
            </div>
          ` : ""}
        </div>
      `;

      body.onclick = async (e) => {
        if (busy) return;

        const runAction = async (btn, fn) => {
          busy = true;
          if (btn) btn.disabled = true;
          try {
            return await fn();
          } finally {
            busy = false;
            if (btn && btn.isConnected) btn.disabled = false;
          }
        };

        const notifBtn = e.target.closest("#notif-enable-btn");
        if (notifBtn) {
          await requestNotificationPermission();
          api.repaint();
          return;
        }

        if (e.target.closest("#admin-preset-withdraw")) {
          const tInp = body.querySelector("#admin-notif-title");
          const mInp = body.querySelector("#admin-notif-msg");
          if (tInp) tInp.value = t("notif.reminderWithdrawTitle");
          if (mInp) mInp.value = t("notif.reminderWithdrawBody");
          return;
        }

        if (e.target.closest("#admin-preset-entry")) {
          const tInp = body.querySelector("#admin-notif-title");
          const mInp = body.querySelector("#admin-notif-msg");
          if (tInp) tInp.value = t("notif.reminderEntryTitle");
          if (mInp) mInp.value = t("notif.reminderEntryBody");
          return;
        }

        const sendNotifBtn = e.target.closest("#admin-send-notif-btn");
        if (sendNotifBtn) {
          const title = body.querySelector("#admin-notif-title")?.value.trim() || "";
          const msg = body.querySelector("#admin-notif-msg")?.value.trim() || "";
          if (!msg) {
            toast(t("msg.error"), "bad");
            return;
          }
          const ok = await runAction(sendNotifBtn, () => adminBroadcastNotification(title || "Kwanza Live", msg));
          if (ok) {
            const tInp = body.querySelector("#admin-notif-title");
            const mInp = body.querySelector("#admin-notif-msg");
            if (tInp) tInp.value = "";
            if (mInp) mInp.value = "";
          }
          return;
        }

        const voteBtn = e.target.closest("[data-vote]");
        if (voteBtn) {
          const res = await runAction(voteBtn, () => voteForCandidate(voteBtn.dataset.vote));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const runBtn = e.target.closest("#gov-run-btn");
        if (runBtn) {
          const res = await runAction(runBtn, () => registerCandidate());
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const cityBtn = e.target.closest("#gov-city-btn");
        if (cityBtn) {
          const cityId = body.querySelector("#gov-city-select")?.value;
          if (!cityId) return;
          const res = await runAction(cityBtn, () => chooseCity(cityId));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const decreeBtn = e.target.closest("#pres-decree-btn");
        if (decreeBtn) {
          const title = body.querySelector("#pres-decree-title")?.value.trim() || "";
          const msg = body.querySelector("#pres-decree-msg")?.value.trim() || "";
          if (!title || !msg) { toast(t("msg.error"), "bad"); return; }
          const res = await runAction(decreeBtn, () => issuePresidentDecree(currentCityId, title, msg));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const sizeBtn = e.target.closest("#admin-update-size");
        if (sizeBtn) {
          const width = parseInt(body.querySelector("#admin-map-w")?.value, 10);
          const height = parseInt(body.querySelector("#admin-map-h")?.value, 10);
          if (isNaN(width) || isNaN(height) || width < 20 || height < 20 || width > 200 || height > 200) {
            toast(t("msg.badPrice"), "bad");
            return;
          }
          const res = await runAction(sizeBtn, () => adminUpdateMap({ cityId: currentCityId, width, height }));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const editBtn = e.target.closest("#admin-edit-map-mode");
        if (editBtn) {
          api.close();
          enterMapEditMode();
          return;
        }

        if (e.target.closest("#admin-test-banner-5m")) {
          triggerAdminSignBanner5Min();
          api.close();
          toast(t("gov.banner5mScheduled"), "good", 4000);
          return;
        }

        if (e.target.closest("#admin-test-banner-now")) {
          api.close();
          triggerAdminSignBanner();
          return;
        }

        if (e.target.closest("#admin-test-interstitial")) {
          api.close();
          triggerAdminInterstitial();
          return;
        }

        if (e.target.closest("#admin-add-land")) {
          const id = body.querySelector("#admin-land-id")?.value.trim() || "";
          const xRaw = body.querySelector("#admin-land-x")?.value.trim() || "";
          const yRaw = body.querySelector("#admin-land-y")?.value.trim() || "";
          const priceRaw = body.querySelector("#admin-land-price")?.value.trim() || "";
          // Only send what was typed: a price-only edit must not move the land.
          const landData = { id };
          if (xRaw) landData.x0 = parseInt(xRaw, 10);
          if (yRaw) landData.y0 = parseInt(yRaw, 10);
          if (priceRaw) landData.priceGold = parseInt(priceRaw, 10);
          const bad = !id || (!xRaw && !yRaw && !priceRaw)
            || (xRaw && isNaN(landData.x0)) || (yRaw && isNaN(landData.y0))
            || (priceRaw && (isNaN(landData.priceGold) || landData.priceGold < 1));
          if (bad) {
            toast(t("msg.badPrice"), "bad");
            return;
          }
          const res = await runAction(e.target.closest("#admin-add-land"), () => adminAddLand(landData, currentCityId));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const createCityBtn = e.target.closest("#admin-create-city");
        if (createCityBtn) {
          const name = body.querySelector("#admin-new-city-name")?.value.trim() || "";
          if (!name) { toast(t("msg.error"), "bad"); return; }
          const res = await runAction(createCityBtn, () => adminCreateCity(name));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const renameBtn = e.target.closest("[data-rename-city]");
        if (renameBtn) {
          const cid = renameBtn.dataset.renameCity;
          const inp = body.querySelector(`[data-city-name="${cid}"]`);
          const name = inp ? inp.value.trim() : "";
          if (!name) { toast(t("msg.error"), "bad"); return; }
          const res = await runAction(renameBtn, () => adminRenameCity(cid, name));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
          return;
        }

        const delBtn = e.target.closest("[data-delete-city]");
        if (delBtn && !delBtn.disabled) {
          const res = await runAction(delBtn, () => adminDeleteCity(delBtn.dataset.deleteCity));
          if (res) {
            cachedState = mergeGovResponse(cachedState, res);
            api.repaint();
          }
        }
      };
    }
  });
}
