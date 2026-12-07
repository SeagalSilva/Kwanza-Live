// In-game multiplayer chat and speech bubbles system.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { db, ref, update } from "../firebase.js";

if (!S.chat) {
  S.chat = {
    messages: [],
    bubbles: new Map() // uid -> { text, at, expiresAt }
  };
}

let syncTimer = null;
let lastSyncedTime = 0;

export function registerSpeechBubble(uid, text, at = Date.now()) {
  if (!uid || !text) return;
  const now = Date.now();
  const age = now - at;
  if (age < 6000) {
    S.chat.bubbles.set(uid, {
      text,
      at,
      expiresAt: at + 6000
    });
  }
}

export async function sendChat(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim().slice(0, 120);
  if (!clean) return false;

  const now = Date.now();
  const myUid = S.uid || "me";
  const myName = S.profile?.username || "Player";
  const clientMsgId = `c_${now}_${Math.random().toString(36).slice(2, 9)}`;

  // Immediate local feedback
  registerSpeechBubble(myUid, clean, now);

  const localMsg = {
    id: clientMsgId,
    clientMsgId,
    uid: myUid,
    name: myName,
    text: clean,
    time: now
  };
  S.chat.messages.push(localMsg);
  if (S.chat.messages.length > 80) S.chat.messages.shift();
  emit("chat", localMsg);
  emit("localChat", localMsg);

  // 1. Post to authoritative server
  try {
    fetch("/api/chat/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: myUid, name: myName, text: clean, clientMsgId })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.message) {
          const idx = S.chat.messages.findIndex(
            (m) => m.clientMsgId === clientMsgId || m.id === clientMsgId
          );
          if (idx !== -1) {
            S.chat.messages[idx] = { ...data.message, clientMsgId };
          }
          if (data.message.time > lastSyncedTime) {
            lastSyncedTime = data.message.time;
          }
        }
      })
      .catch(() => {});
  } catch (_) {}

  // 2. Broadcast via Firebase player presence node if authenticated
  if (S.uid && db) {
    try {
      update(ref(db, `world/players/${S.uid}`), {
        chat: { text: clean, at: now }
      }).catch(() => {});
    } catch (_) {}
  }

  return true;
}

async function fetchNewMessages() {
  try {
    const res = await fetch(`/api/chat/messages?since=${lastSyncedTime}`);
    if (!res.ok) return;
    const data = await res.json();
    const cutoff = Date.now() - 10 * 60 * 1000;
    
    // Purge local messages older than 10 minutes
    S.chat.messages = S.chat.messages.filter((m) => m.time >= cutoff);

    const newMsgs = (data.messages || []).filter((m) => m.time >= cutoff);
    if (!newMsgs.length && S.chat.messages.length === 0) return;

    let addedAny = false;
    for (const m of newMsgs) {
      if (m.time > lastSyncedTime) lastSyncedTime = m.time;
      const existingIdx = S.chat.messages.findIndex((x) =>
        x.id === m.id ||
        (m.clientMsgId && (x.clientMsgId === m.clientMsgId || x.id === m.clientMsgId)) ||
        (x.uid === m.uid && x.text === m.text && Math.abs(x.time - m.time) < 45000)
      );

      if (existingIdx !== -1) {
        // Message already exists locally; align ID with server message
        S.chat.messages[existingIdx].id = m.id;
        if (m.clientMsgId) S.chat.messages[existingIdx].clientMsgId = m.clientMsgId;
      } else {
        S.chat.messages.push(m);
        addedAny = true;
        if (m.uid !== S.uid) {
          registerSpeechBubble(m.uid, m.text, m.time);
        }
      }
    }

    if (addedAny || S.chat.messages.length > 0) {
      emit("chat");
    }
  } catch (_) {}
}

export function startChatSync() {
  stopChatSync();
  fetchNewMessages();
  syncTimer = setInterval(fetchNewMessages, 2500);
}

export function stopChatSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}
