import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import governmentRoutes from "../server/routes/government.js";
import { normalizeGovState } from "../server/db.js";
import { buildRtdbGovSnapshot } from "../server/services/firebaseGovSync.js";
import { S, resetState } from "../js/state.js";
import { on } from "../js/bus.js";
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  showBrowserNotification,
  checkAndTriggerBroadcast,
  checkAndTriggerFriendRequestNotifications,
  pickPlayerReminderPayload,
  __resetNotificationsForTests
} from "../js/systems/notifications.js";

test("Browser Notification permission request, native alerts, deduplicated admin broadcasts, and entry/withdrawal reminders work cleanly", async () => {
  const prevWindow = globalThis.window;
  const prevNotif = globalThis.Notification;
  const prevStorage = globalThis.localStorage;
  const prevUid = S.uid;
  const prevSave = S.save;

  const shownNotifications = [];
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  class MockNotification {
    static permission = "default";
    static async requestPermission() {
      MockNotification.permission = "granted";
      return "granted";
    }
    constructor(title, options = {}) {
      this.title = title;
      this.options = options;
      this.onclick = null;
      shownNotifications.push({ title, options });
    }
    close() {}
  }

  globalThis.window = { Notification: MockNotification, focus() {} };
  globalThis.Notification = MockNotification;
  __resetNotificationsForTests();

  try {
    assert.equal(isNotificationSupported(), true);
    assert.equal(getNotificationPermission(), "default");

    const perm = await requestNotificationPermission();
    assert.equal(perm, "granted");
    assert.equal(getNotificationPermission(), "granted");
    // Welcome notification shown immediately after permission grant
    assert.equal(shownNotifications.length, 1);

    // Direct admin broadcast delivers once and deduplicates repeat polls
    const now = Date.now();
    const govSnap = {
      adminBroadcast: {
        id: "notif_test_1",
        triggeredAt: now,
        title: "Aviso Admin",
        message: "Saques liberados na carteira!"
      }
    };
    assert.equal(checkAndTriggerBroadcast(govSnap), true);
    assert.equal(shownNotifications.length, 2);
    assert.equal(shownNotifications[1].title, "Aviso Admin");
    assert.equal(shownNotifications[1].options.body, "Saques liberados na carteira!");
    assert.equal(shownNotifications[1].options.tag, "game-notice");

    // Same ID polled again does not spam
    assert.equal(checkAndTriggerBroadcast(govSnap), false);
    assert.equal(shownNotifications.length, 2);

    // Stale (>10m) broadcast does not pop
    assert.equal(checkAndTriggerBroadcast({
      adminBroadcast: { id: "notif_old", triggeredAt: now - 700_000, title: "Old", message: "Old" }
    }), false);
    assert.equal(shownNotifications.length, 2);

    // Reminders cover both withdrawal and game entry copy cleanly
    S.uid = "notif_u1";
    S.save = { currencies: { gold: 5 } };
    const seenKinds = new Set();
    for (let i = 0; i < 40; i++) {
      const p = pickPlayerReminderPayload();
      seenKinds.add(p.kind);
      assert.ok(p.title && p.body && p.tag);
    }
    assert.equal(seenKinds.has("withdraw"), true);
    assert.equal(seenKinds.has("entry"), true);

    // Triggering direct notification checks return instance
    const n = showBrowserNotification("Test", { body: "Hello" });
    assert.ok(n);
    assert.equal(shownNotifications.length, 3);
  } finally {
    __resetNotificationsForTests();
    S.uid = prevUid;
    S.save = prevSave;
    resetState();
    globalThis.window = prevWindow;
    globalThis.Notification = prevNotif;
    globalThis.localStorage = prevStorage;
  }
});

test("Government normalization & RTDB snapshot preserve adminBroadcast, and /admin/broadcast-notification blocks non-admins", async () => {
  const sampleBroadcast = {
    id: "notif_rtdb_1",
    triggeredAt: 1_770_000_000_000,
    title: "Kwanza Live",
    message: "Hora de jogar e sacar!"
  };
  const norm = normalizeGovState({ adminBroadcast: sampleBroadcast });
  assert.deepEqual(norm.adminBroadcast, sampleBroadcast);

  const rtdbSnap = buildRtdbGovSnapshot({ adminBroadcast: sampleBroadcast });
  assert.deepEqual(rtdbSnap.adminBroadcast, sampleBroadcast);

  const app = express();
  app.use(express.json());
  app.use("/api/government", governmentRoutes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const res = await fetch(`${baseUrl}/api/government/admin/broadcast-notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminEmail: "seagalsilva@gmail.com", // spoofed email without Firebase Bearer token
        title: "Fake",
        message: "Blocked"
      })
    });
    assert.equal(res.status, 403);
    const data = await res.json();
    assert.match(String(data.error || ""), /unauthorized/i);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("Service Worker registration delivers notifications on mobile Android where `new Notification()` throws Illegal constructor", async () => {
  const prevWindow = globalThis.window;
  const prevNotif = globalThis.Notification;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevStorage = globalThis.localStorage;

  const swShown = [];
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  class AndroidBlockedNotification {
    static permission = "default";
    static async requestPermission() {
      AndroidBlockedNotification.permission = "granted";
      return "granted";
    }
    constructor() {
      throw new TypeError("Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.");
    }
  }

  const fakeRegistration = {
    showNotification(title, options = {}) {
      swShown.push({ title, options });
      return Promise.resolve();
    }
  };

  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        register: async () => fakeRegistration,
        ready: Promise.resolve(fakeRegistration)
      }
    }
  });
  globalThis.window = { Notification: AndroidBlockedNotification, focus() {} };
  globalThis.Notification = AndroidBlockedNotification;
  __resetNotificationsForTests();

  try {
    const perm = await requestNotificationPermission();
    assert.equal(perm, "granted");
    // Welcome notification went through Service Worker registration instead of throwing
    assert.equal(swShown.length, 1);

    const triggered = checkAndTriggerBroadcast({
      adminBroadcast: {
        id: "notif_mobile_1",
        triggeredAt: Date.now(),
        title: "Kwanza Live",
        message: "Novos ganhos disponíveis!"
      }
    });
    assert.equal(triggered, true);
    assert.equal(swShown.length, 2);
    assert.equal(swShown[1].title, "Kwanza Live");
    assert.equal(swShown[1].options.body, "Novos ganhos disponíveis!");
    assert.equal(swShown[1].options.renotify, true);
  } finally {
    __resetNotificationsForTests();
    globalThis.window = prevWindow;
    globalThis.Notification = prevNotif;
    globalThis.localStorage = prevStorage;
    if (prevNavDesc) {
      Object.defineProperty(globalThis, "navigator", prevNavDesc);
    } else {
      delete globalThis.navigator;
    }
  }
});

test("Player-facing notification i18n copy never exposes Admin attribution", async () => {
  const { default: pt } = await import("../js/data/i18n/pt.js");
  const { default: en } = await import("../js/data/i18n/en.js");
  const playerKeys = [
    "notif.enableBtn",
    "notif.enabled",
    "notif.grantedToast",
    "notif.welcomeTitle",
    "notif.welcomeBody",
    "notif.reminderEntryTitle",
    "notif.reminderEntryBody",
    "notif.reminderWithdrawTitle",
    "notif.reminderWithdrawBody",
    "notif.adminAlertTitle",
    "notif.adminAlertBody",
    "notif.cardTitle",
    "notif.cardDesc",
    "notif.promptShort",
    "notif.allowBtn",
    "notif.walletHint",
    "notif.friendHint",
    "notif.friendReqTitle",
    "notif.friendReqBody",
    "notif.friendReqMultiBody"
  ];
  for (const key of playerKeys) {
    assert.doesNotMatch(String(pt[key] || ""), /admin/i, `PT key ${key} must not mention admin`);
    assert.doesNotMatch(String(en[key] || ""), /admin/i, `EN key ${key} must not mention admin`);
  }
});

test("Incoming friend requests trigger browser notifications once per request, re-notify after removal, and emit openFriends on click", async () => {
  const prevWindow = globalThis.window;
  const prevNotif = globalThis.Notification;
  const prevStorage = globalThis.localStorage;
  const prevUid = S.uid;

  const shownInstances = [];
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  class MockFriendNotification {
    static permission = "granted";
    constructor(title, options = {}) {
      this.title = title;
      this.options = options;
      this.onclick = null;
      shownInstances.push(this);
    }
    close() {}
  }

  globalThis.window = { Notification: MockFriendNotification, focus() {} };
  globalThis.Notification = MockFriendNotification;
  S.uid = "fr_notif_target";
  __resetNotificationsForTests();

  let openedFriendsCount = 0;
  const unsub = on("notifications:openFriends", () => {
    openedFriendsCount += 1;
  });

  try {
    // 1. Single new incoming friend request triggers notification
    const ok1 = checkAndTriggerFriendRequestNotifications({
      uid: "fr_notif_target",
      friendReqIn: [{ uid: "u_alice", name: "Alice", fromUid: "u_alice", fromName: "Alice", at: 1000 }]
    });
    assert.equal(ok1, true);
    assert.equal(shownInstances.length, 1);
    assert.match(shownInstances[0].options.body, /Alice/);

    // Clicking the notification triggers openFriends event
    shownInstances[0].onclick?.();
    assert.equal(openedFriendsCount, 1);

    // 2. Repeated poll with same request does NOT duplicate
    const okDup = checkAndTriggerFriendRequestNotifications({
      uid: "fr_notif_target",
      friendReqIn: [{ uid: "u_alice", name: "Alice", at: 1000 }]
    });
    assert.equal(okDup, false);
    assert.equal(shownInstances.length, 1);

    // 3. Multiple new requests arriving together aggregate cleanly
    const okMulti = checkAndTriggerFriendRequestNotifications({
      uid: "fr_notif_target",
      friendReqIn: [
        { uid: "u_alice", name: "Alice", at: 1000 },
        { uid: "u_bob", name: "Bob", at: 2000 },
        { uid: "u_carol", name: "Carol", at: 2001 }
      ]
    });
    assert.equal(okMulti, true);
    assert.equal(shownInstances.length, 2);
    assert.match(shownInstances[1].options.body, /2/);
    assert.match(shownInstances[1].options.body, /Bob/);
    assert.match(shownInstances[1].options.body, /Carol/);

    // 4. After Alice's request disappears (declined/canceled), a new request from Alice later notifies again
    assert.equal(checkAndTriggerFriendRequestNotifications({
      uid: "fr_notif_target",
      friendReqIn: [
        { uid: "u_bob", name: "Bob", at: 2000 },
        { uid: "u_carol", name: "Carol", at: 2001 }
      ]
    }), false);
    const okResend = checkAndTriggerFriendRequestNotifications({
      uid: "fr_notif_target",
      friendReqIn: [
        { uid: "u_alice", name: "Alice", at: 3000 },
        { uid: "u_bob", name: "Bob", at: 2000 },
        { uid: "u_carol", name: "Carol", at: 2001 }
      ]
    });
    assert.equal(okResend, true);
    assert.equal(shownInstances.length, 3);
    assert.match(shownInstances[2].options.body, /Alice/);
  } finally {
    unsub();
    __resetNotificationsForTests();
    S.uid = prevUid;
    resetState();
    globalThis.window = prevWindow;
    globalThis.Notification = prevNotif;
    globalThis.localStorage = prevStorage;
  }
});

