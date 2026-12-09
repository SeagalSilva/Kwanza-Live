// Entry point: wires authentication → profile (username + character) → game.
import "./systems/authFetch.js";
import { S, resetState } from "./state.js";
import { applyStatic, toggleLang, t } from "./i18n.js";
import { $ } from "./utils.js";
import { watchAuth, logout } from "./systems/auth.js";
import { loadProfile, ensureSave } from "./systems/profile.js";
import { startSync, stopSync } from "./systems/sync.js";
import { startChatSync, stopChatSync } from "./systems/chat.js";
import { syncMapFromServer, startMapSync, stopMapSync } from "./systems/government.js";
import { syncLandsFromServer } from "./systems/lands.js";
import { syncBillboardAdsFromServer } from "./systems/market.js";
import { syncMarketConfigFromServer } from "./systems/economy.js";
import { showScreen } from "./ui/screens.js";
import { initLogin } from "./ui/login.js";
import { startOnboarding } from "./ui/onboarding.js";
import { initHud } from "./ui/hud.js";
import { toast } from "./ui/toast.js";
import { startGame, stopGame } from "./game.js";
import { startAdScheduler, stopAdScheduler, verifyAdExemptionOnLogin } from "./systems/ads.js";
import { startMailSync, stopMailSync } from "./systems/mail.js";
import { startRewardsSync, stopRewardsSync } from "./systems/rewards.js";
import { restorePendingPtcOnEnter } from "./systems/ptc.js";
import { openPtcTasksModal } from "./ui/modals/ptcTasks.js";
import { maybeAutoStartTutorial, closeTutorial, setTutorialPlayer } from "./ui/tutorial.js";
import { initClientNotifications, stopClientNotifications } from "./systems/notifications.js";
import { me } from "./world/player.js";

let hudReady = false;

applyStatic();
$("#langBtn").onclick = toggleLang;
$("#logoutBtn").onclick = async () => { teardown(); await logout(); };
initLogin();

// Show force-continue button on loading screen if taking more than 2.5s
setTimeout(() => {
  const btn = document.getElementById("loading-force-btn");
  if (btn) btn.style.display = "inline-block";
}, 2500);

function teardown() {
  closeTutorial({ keepProgress: true });
  stopClientNotifications();
  stopGame();
  stopAdScheduler();
  stopMailSync();
  stopRewardsSync();
  stopSync();
  stopChatSync();
  stopMapSync();
  resetState();
}

async function enterGame() {
  try {
    await Promise.race([
      Promise.all([syncMapFromServer(), syncLandsFromServer(), syncMarketConfigFromServer(), syncBillboardAdsFromServer()]),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sync timeout")), 3500))
    ]);
  } catch (e) {
    console.warn("[main] Sync timeout or error, proceeding:", e);
  }

  let hasSave = false;
  try {
    hasSave = await Promise.race([
      startSync(S.uid),
      new Promise((resolve) => setTimeout(() => resolve(false), 3000))
    ]);
  } catch (e) {
    console.warn("[main] startSync timeout:", e);
  }

  if (!hasSave) {
    try {
      await ensureSave(S.uid);
    } catch (_) {}
  }

  try {
    verifyAdExemptionOnLogin(S.uid).catch(() => {});
    startChatSync();
    startMapSync();
    startMailSync();
    startRewardsSync();
    startAdScheduler();
  } catch (e) {
    console.warn("[main] Non-fatal sync startup error:", e);
  }
  showScreen("game");
  if (!hudReady) { initHud(); hudReady = true; }
  startGame();
  try {
    setTutorialPlayer(me);
    maybeAutoStartTutorial();
  } catch (_) {}
  try {
    restorePendingPtcOnEnter(openPtcTasksModal);
  } catch (_) {}
  try {
    initClientNotifications();
  } catch (_) {}
}

let authResolved = false;
setTimeout(() => {
  if (!authResolved && document.body?.dataset?.screen === "loading") {
    console.warn("[main] Auth startup timeout — showing login screen");
    showScreen("login");
  }
}, 8000);

watchAuth(async (user) => {
  authResolved = true;
  if (!user) { teardown(); showScreen("login"); return; }
  if (S.uid && S.uid !== user.uid) { teardown(); }

  S.uid = user.uid;
  S.user = user;
  showScreen("loading");
  try {
    let profile = null;
    try {
      profile = await Promise.race([
        loadProfile(user.uid),
        new Promise((_, reject) => setTimeout(() => reject(new Error("profile timeout")), 3500))
      ]);
    } catch (e) {
      console.warn("[main] loadProfile timeout or error:", e);
    }

    if (!profile) {
      startOnboarding(user, enterGame);
      return;
    }
    S.profile = profile;
    await enterGame();
  } catch (e) {
    console.warn("[main] Fallback profile load due to:", e);
    S.profile = { username: user.displayName || "Jogador", look: { skin: 0, hairColor: 0, hairStyle: 0, shirt: 0 } };
    try {
      await enterGame();
    } catch (innerErr) {
      console.error("[main] Critical enterGame failure:", innerErr);
      showScreen("login");
    }
  }
});
