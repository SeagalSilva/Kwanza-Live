// Multiplayer presence: publish my position, receive everybody else's.
import { db, ref, set, update, onValue, onChildAdded, onChildChanged, onChildRemoved, onDisconnect, serverTimestamp } from "../firebase.js";
import { S, now } from "../state.js";
import { sanitizeLook } from "../data/character.js";
import { registerSpeechBubble } from "./chat.js";
import { mergeRemotePlayerLandOps } from "./lands.js";

const STALE_MS = 60_000;
let offs = [];
let myRef = null;
let lastSent = { x: 0, y: 0, d: "", t: 0 };

const PRESENCE_FIELDS = ["name", "look", "x", "y", "d", "m", "room", "t", "chat"];

export function startPresence(me) {
  stopPresence();
  const uid = S.uid;
  myRef = ref(db, `world/players/${uid}`);

  // (Re)announce myself every time the connection is (re)established.
  offs.push(onValue(ref(db, ".info/connected"), (s) => {
    if (s.val() !== true) return;
    for (const f of ["x", "y", "d", "m", "room", "t", "chat"]) {
      onDisconnect(ref(db, `world/players/${uid}/${f}`)).remove();
    }
    update(myRef, {
      name: S.profile.username, look: sanitizeLook(S.profile.look),
      x: round(me.x), y: round(me.y), d: me.dir, m: 0, room: S.room || "world", t: serverTimestamp()
    }).catch(() => {});
  }));

  const upsert = (s) => {
    const v = s.val();
    if (v && typeof v === "object" && v.landsOps) {
      mergeRemotePlayerLandOps(v.landsOps);
    }
    if (s.key === S.uid) return;
    if (!v || typeof v.x !== "number") {
      delete S.players[s.key];
      return;
    }
    const p = S.players[s.key];
    if (!p) S.players[s.key] = { ...v, look: sanitizeLook(v.look), dx: v.x, dy: v.y, phase: 0 };
    else Object.assign(p, v, { look: sanitizeLook(v.look) });

    if (v.chat && v.chat.text) {
      registerSpeechBubble(s.key, v.chat.text, v.chat.at || Date.now());
    }
  };
  const players = ref(db, "world/players");
  offs.push(onChildAdded(players, upsert), onChildChanged(players, upsert));
  offs.push(onChildRemoved(players, (s) => { delete S.players[s.key]; }));
}

const round = (n) => Math.round(n * 100) / 100;

/** Send my position (throttled by the game loop). */
export function publishPosition(me) {
  if (!myRef) return;
  const x = round(me.x), y = round(me.y), room = S.room || "world";
  const changed = x !== lastSent.x || y !== lastSent.y || me.dir !== lastSent.d || room !== lastSent.room;
  const heartbeat = Date.now() - lastSent.t > 15_000;
  if (!changed && !heartbeat) return;
  lastSent = { x, y, d: me.dir, room, t: Date.now() };
  update(myRef, { x, y, d: me.dir, m: me.moving ? 1 : 0, room, t: serverTimestamp() }).catch(() => {});
}

export const isFresh = (p) => !p.t || now() - p.t < STALE_MS;

export function stopPresence() {
  offs.forEach((off) => { try { off(); } catch (_) {} });
  offs = [];
  if (myRef) {
    const basePath = myRef.toString ? null : null;
    void basePath;
    for (const f of ["x", "y", "d", "m", "room", "t", "chat"]) {
      if (S.uid) onDisconnect(ref(db, `world/players/${S.uid}/${f}`)).cancel().catch(() => {});
    }
    const clearPatch = {};
    for (const f of PRESENCE_FIELDS) clearPatch[f] = null;
    update(myRef, clearPatch).catch(() => {});
  }
  myRef = null;
  S.players = {};
}
