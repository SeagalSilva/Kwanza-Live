// Entry point: wires authentication → profile (username + character) → game,
// plus authoritative Host synchronization and slow/offline internet disconnection guard.
import "./systems/authFetch.js";
import { S, resetState } from "./state.js";
import { on } from "./bus.js";
import { applyStatic, toggleLang } from "./i18n.js";
import { $ } from "./utils.js";
import { watchAuth, logout } from "./systems/auth.js";
import { loadProfile, ensureSave } from "./systems/profile.js";
import { startSync, stopSync } from "./systems/sync.js";
import { startChatSync, stopChatSync } from "./systems/chat.js";
import { syncMapFromServer, startMapSync, stopMapSync, getLastMapUpdatedAt } from "./systems/government.js";
import { syncLandsFromServer } from "./systems/lands.js";
import { syncBillboardAdsFromServer } from "./systems/market.js";
import { syncMarketConfigFromServer } from "./systems/economy.js";
import { showScreen } from "./ui/screens.js";
import { initLogin } from "./ui/login.js";
import { startOnboarding } from "./ui/onboarding.js";
import { initHud } from "./ui/hud.js";
import { startGame, stopGame } from "./game.js";
import { startAdScheduler, stopAdScheduler, verifyAdExemptionOnLogin } from "./systems/ads.js";
import { startMailSync, stopMailSync } from "./systems/mail.js";
import { startRewardsSync, stopRewardsSync } from "./systems/rewards.js";
import { captureReferralFromUrl, startSocialSync, stopSocialSync } from "./systems/social.js";
import { restorePendingPtcOnEnter } from "./systems/ptc.js";
import { openPtcTasksModal } from "./ui/modals/ptcTasks.js";
import { maybeAutoStartTutorial, closeTutorial, setTutorialPlayer } from "./ui/tutorial.js";
import { initClientNotifications, stopClientNotifications, getLatestActiveBroadcast, checkAndTriggerBroadcast } from "./systems/notifications.js";
import { getLatestRestaurantVersion, forceRestaurantSyncNow, getHostRestaurantSummary, applyHostRestaurantSummary } from "./systems/restaurantSync.js";
import { publishHostSync, getBufferedGatherNodes, applyHostGatherNode } from "./systems/presence.js";
import { startHostSync, stopHostSync, broadcastHostSync } from "./systems/hostSync.js";
import {
  startNetworkGuard,
  stopNetworkGuard,
  measureConnectionSpeed,
  renderConnectionScreen,
  isNetworkDisconnected
} from "./systems/networkGuard.js";
import { me } from "./world/player.js";

let hudReady = false;
let suspendedAuth = null; // { uid, user, profile } preserved while #screen-connection is shown

applyStatic();
$("#langBtn").onclick = toggleLang;
$("#logoutBtn").onclick = async () => {
  stopNetworkGuard();
  suspendedAuth = null;
  teardown(true);
  await logout();
};
captureReferralFromUrl();
initLogin();

on("lang", () => {
  if (isNetworkDisconnected()) renderConnectionScreen();
});

on("gov:adminBroadcast", () => {
  broadcastHostSync({ force: true });
});

// Show force-continue button on loading screen if taking more than 2.5s
setTimeout(() => {
  const btn = document.getElementById("loading-force-btn");
  if (btn) btn.style.display = "inline-block";
}, 2500);

function teardown(resetJoined = false) {
  closeTutorial({ keepProgress: true });
  stopClientNotifications();
  stopHostSync({ resetJoined });
  stopGame();
  stopAdScheduler();
  stopMailSync();
  stopRewardsSync();
  stopSocialSync();
  stopSync();
  stopChatSync();
  stopMapSync();
  resetState();
}

function suspendForNetworkDisconnect({ reason, rtt } = {}) {
  if (S.uid && S.user) {
    suspendedAuth = {
      uid: S.uid,
      user: S.user,
      profile: S.profile || suspendedAuth?.profile || null
    };
  }
  teardown(false);
  renderConnectionScreen({ reason, rtt });
  showScreen("connection");
}

async function handleNetworkReconnect() {
  if (!suspendedAuth?.user) {
    stopNetworkGuard();
    showScreen("login");
    return;
  }
  S.uid = suspendedAuth.uid;
  S.user = suspendedAuth.user;
  S.profile = suspendedAuth.profile;
  showScreen("loading");
  await enterGame();
}

function beginHostSync() {
  startHostSync({
    publishHostSync,
    getGatherSnapshot: getBufferedGatherNodes,
    applyGatherNode: applyHostGatherNode,
    getGovUpdatedAt: getLastMapUpdatedAt,
    getRestaurantVer: getLatestRestaurantVersion,
    getRestaurantSummary: getHostRestaurantSummary,
    getAdminBroadcast: getLatestActiveBroadcast,
    onGovAhead: () => { syncMapFromServer().catch(() => {}); },
    onRestaurantAhead: () => { forceRestaurantSyncNow().catch(() => {}); },
    onRestaurantSummary: applyHostRestaurantSummary,
    onAdminBroadcast: (b) => { checkAndTriggerBroadcast({ adminBroadcast: b }); }
  });
}

async function enterGame() {
  startNetworkGuard({
    onDisconnect: suspendForNetworkDisconnect,
    onReconnect: handleNetworkReconnect
  });

  const netCheck = await measureConnectionSpeed();
  if (!netCheck.ok) {
    suspendForNetworkDisconnect(netCheck);
    return;
  }

  try {
    await Promise.race([
      Promise.all([syncMapFromServer(), syncLandsFromServer(), syncMarketConfigFromServer(), syncBillboardAdsFromServer()]),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sync timeout")), 3500))
    ]);
  } catch (e) {
    console.warn("[main] Sync timeout or error, proceeding:", e);
  }

  if (isNetworkDisconnected() || !S.uid) return;

  let hasSave = false;
  try {
    hasSave = await Promise.race([
      startSync(S.uid),
      new Promise((resolve) => setTimeout(() => resolve(false), 8000))
    ]);
  } catch (e) {
    console.warn("[main] startSync timeout:", e);
  }

  if (isNetworkDisconnected() || !S.uid) return;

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
    startSocialSync();
    startAdScheduler();
  } catch (e) {
    console.warn("[main] Non-fatal sync startup error:", e);
  }

  if (isNetworkDisconnected() || !S.uid) return;

  beginHostSync();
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
  if (!user) {
    stopNetworkGuard();
    suspendedAuth = null;
    teardown(true);
    showScreen("login");
    return;
  }
  if (S.uid && S.uid !== user.uid) {
    stopNetworkGuard();
    suspendedAuth = null;
    teardown(true);
  }

  S.uid = user.uid;
  S.user = user;
  showScreen("loading");
  try {
    let profile = null;
    let attempts = 0;
    while (!profile && attempts < 3) {
      attempts++;
      try {
        profile = await Promise.race([
          loadProfile(user.uid),
          new Promise((_, reject) => setTimeout(() => reject(new Error("profile timeout")), 6000))
        ]);
      } catch (e) {
        console.warn(`[main] loadProfile attempt ${attempts} timeout or error:`, e);
      }
      if (!profile && attempts < 3) {
        await new Promise(r => setTimeout(r, 1500));
      }
    }

    if (!profile) {
      try {
        profile = await loadProfile(user.uid);
      } catch (_) {}
    }

    if (!profile) {
      startOnboarding(user, enterGame);
      return;
    }
    S.profile = profile;
    suspendedAuth = { uid: user.uid, user, profile };
    await enterGame();
  } catch (e) {
    console.warn("[main] Fallback profile load due to:", e);
    S.profile = { username: user.displayName || "Jogador", look: { skin: 0, hairColor: 0, hairStyle: 0, shirt: 0 } };
    suspendedAuth = { uid: user.uid, user, profile: S.profile };
    try {
      await enterGame();
    } catch (innerErr) {
      console.error("[main] Critical enterGame failure:", innerErr);
      showScreen("login");
    }
  }
});
