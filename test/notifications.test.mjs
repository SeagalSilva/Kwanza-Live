import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import governmentRoutes from "../server/routes/government.js";
import { normalizeGovState } from "../server/db.js";
import { buildRtdbGovSnapshot } from "../server/services/firebaseGovSync.js";
import { S, resetState } from "../js/state.js";
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  showBrowserNotification,
  checkAndTriggerBroadcast,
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
    assert.equal(shownNotifications[1].options.tag, "admin-broadcast");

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
