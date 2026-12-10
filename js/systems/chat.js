// In-game multiplayer chat and temporary session history + speech bubbles system.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { db, ref, update } from "../firebase.js";
import {
  CHAT_TTL_MS,
  SPEECH_BUBBLE_MS,
  MAX_CHAT_HISTORY,
  normalizeChatText,
  purgeExpiredChatEntries,
  reconcileIncomingChatMessages
} from "../data/chatUtils.js";

if (!S.chat) {
  S.chat = {
    messages: [],
    bubbles: new Map() // uid -> { text, at, expiresAt }
  };
}

let syncTimer = null;
let expiryTimer = null;
let lastSyncedTime = 0;
let lastSyncedId = 0;
let sessionJoinedServerMs = 0;
let serverOffsetMs = 0;
let initialProbeDone = false;
let lastSendSignature = { text: "", at: 0 };
const seenPresenceChatKeys = new Map(); // uid -> key

export { CHAT_TTL_MS, SPEECH_BUBBLE_MS };

export function getChatSessionJoinedAt() {
  return sessionJoinedServerMs;
}

export function clearSeenPresenceChat(uid) {
  if (uid) seenPresenceChatKeys.delete(String(uid));
  else seenPresenceChatKeys.clear();
}

export function registerSpeechBubble(uid, text, at = Date.now(), opts = null) {
  if (!uid || !text) return false;
  if (!S.chat) S.chat = { messages: [], bubbles: new Map() };
  if (!(S.chat.bubbles instanceof Map)) S.chat.bubbles = new Map();

  const localNow = Date.now();
  const isServerClock = Boolean(opts?.serverClock);
  const referenceNow = isServerClock ? localNow + (S.offset || serverOffsetMs || 0) : localNow;
  const age = referenceNow - (Number(at) || referenceNow);

  // Allow small positive clock skew up to 5s, ignore bubbles older than 6s.
  if (age >= SPEECH_BUBBLE_MS || age < -5000) return false;
  const remaining = Math.min(SPEECH_BUBBLE_MS, SPEECH_BUBBLE_MS - Math.max(0, age));
  if (remaining <= 200) return false;

  S.chat.bubbles.set(String(uid), {
    text: String(text),
    at: localNow - Math.max(0, age),
    expiresAt: localNow + remaining
  });
  return true;
}

export function receivePresenceChat(uid, senderName, chatObj) {
  if (!uid || !chatObj || !chatObj.text) return false;
  const key = `${chatObj.id || chatObj.serverAt || chatObj.at || ""}:${chatObj.text}`;
  const uidStr = String(uid);
  if (seenPresenceChatKeys.get(uidStr) === key) return false;
  seenPresenceChatKeys.set(uidStr, key);

  const localNow = Date.now();
  const curOffset = S.offset || serverOffsetMs || 0;
  const msgServerTime = Number(chatObj.serverAt || chatObj.at) || (localNow + curOffset);
  const cleanText = normalizeChatText(chatObj.text);
  if (!cleanText) return false;

  const bubbleShown = registerSpeechBubble(uidStr, cleanText, msgServerTime, { serverClock: true });

  // Only ingest into temporary session chat history if sent after player joined and not already expired
  const isPostJoin = sessionJoinedServerMs <= 0 || msgServerTime >= sessionJoinedServerMs - 2000;
  const msgAgeMs = (localNow + curOffset) - msgServerTime;
  if (isPostJoin && msgAgeMs < CHAT_TTL_MS && msgAgeMs > -15_000) {
    const res = reconcileIncomingChatMessages(
      S.chat.messages,
      [{
        id: chatObj.id,
        clientMsgId: chatObj.id ? String(chatObj.id) : undefined,
        uid: uidStr,
        name: String(chatObj.name || senderName || "Player"),
        text: cleanText,
        time: msgServerTime,
        expiresAt: msgServerTime + CHAT_TTL_MS
      }],
      {
        sessionJoinedServerMs,
        nowMs: localNow,
        serverOffsetMs: curOffset,
        ttlMs: CHAT_TTL_MS
      }
    );
    S.chat.messages = res.messages;
    if (res.added.length > 0) {
      emit("chat", { added: res.added });
      return true;
    }
  }
  return bubbleShown;
}

export async function sendChat(text) {
  const clean = normalizeChatText(text);
  if (!clean) return false;

  const now = Date.now();
  if (lastSendSignature.text === clean && now - lastSendSignature.at < 350) {
    return false;
  }
  lastSendSignature = { text: clean, at: now };

  if (!S.chat) S.chat = { messages: [], bubbles: new Map() };
  const myUid = S.uid || "me";
  const myName = S.profile?.username || "Player";
  const clientMsgId = `c_${now}_${Math.random().toString(36).slice(2, 9)}`;
  const curOffset = S.offset || serverOffsetMs || 0;
  const approxServerTime = now + curOffset;

  // Immediate local feedback
  registerSpeechBubble(myUid, clean, now);
  seenPresenceChatKeys.set(String(myUid), `${clientMsgId}:${clean}`);

  const localMsg = {
    id: clientMsgId,
    clientMsgId,
    uid: myUid,
    name: myName,
    text: clean,
    time: approxServerTime,
    localExpiresAt: now + CHAT_TTL_MS
  };
  S.chat.messages.push(localMsg);
  if (S.chat.messages.length > MAX_CHAT_HISTORY) {
    S.chat.messages.splice(0, S.chat.messages.length - MAX_CHAT_HISTORY);
  }
  emit("chat", { local: true, message: localMsg });
  emit("localChat", localMsg);

  // 1. Post to authoritative server (with optional auth header)
  try {
    const headers = { "Content-Type": "application/json" };
    if (S.user && typeof S.user.getIdToken === "function") {
      try {
        const tok = await S.user.getIdToken();
        if (tok) headers["Authorization"] = `Bearer ${tok}`;
      } catch (_) {}
    }

    fetch("/api/chat/send", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: myUid, name: myName, text: clean, clientMsgId })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.message) return;
        const postNow = Date.now();
        if (typeof data.serverTime === "number") {
          serverOffsetMs = data.serverTime - postNow;
        }
        const ttl = Number(data.ttlMs) || CHAT_TTL_MS;
        const msgServerTime = Number(data.message.time) || postNow + serverOffsetMs;
        const expServer = Number(data.message.expiresAt) || (msgServerTime + ttl);
        const remMs = Math.max(1000, expServer - (postNow + serverOffsetMs));
        const idx = S.chat.messages.findIndex(
          (m) => m.clientMsgId === clientMsgId || m.id === clientMsgId
        );
        if (idx !== -1) {
          S.chat.messages[idx] = {
            ...data.message,
            clientMsgId,
            localExpiresAt: postNow + Math.min(ttl, remMs)
          };
        }
        const srvId = Number(data.message.id) || 0;
        if (srvId > lastSyncedId) lastSyncedId = srvId;
        if (msgServerTime > lastSyncedTime) lastSyncedTime = msgServerTime;
      })
      .catch(() => {});
  } catch (_) {}

  // 2. Broadcast via Firebase player presence node for instant bubble + RTDB message delivery
  if (S.uid && db) {
    try {
      update(ref(db, `world/players/${S.uid}`), {
        chat: {
          id: clientMsgId,
          text: clean,
          name: myName,
          at: now,
          serverAt: approxServerTime
        }
      }).catch(() => {});
    } catch (_) {}
  }

  return true;
}

function sweepExpiredChat() {
  if (!S.chat) return;
  const res = purgeExpiredChatEntries(S.chat.messages, S.chat.bubbles, Date.now());
  if (res.removedMessages > 0) {
    S.chat.messages = res.messages;
    emit("chat", { expired: true });
  }
}

async function fetchNewMessages() {
  try {
    const queryUrl = !initialProbeDone
      ? "/api/chat/messages?join=1"
      : `/api/chat/messages?sinceId=${lastSyncedId}&since=${lastSyncedTime}`;
    const res = await fetch(queryUrl);
    if (!res.ok) return;
    const data = await res.json();
    const nowMs = Date.now();

    if (typeof data.serverTime === "number" && data.serverTime > 0) {
      serverOffsetMs = data.serverTime - nowMs;
    }
    const ttlMs = Number(data.ttlMs) || CHAT_TTL_MS;

    if (!initialProbeDone) {
      initialProbeDone = true;
      const srvNow = Number(data.serverTime) || (nowMs + serverOffsetMs);
      sessionJoinedServerMs = srvNow;
      lastSyncedTime = srvNow;
      lastSyncedId = Number(data.latestId) || 0;
      return;
    }

    const purgeRes = purgeExpiredChatEntries(S.chat.messages, S.chat.bubbles, nowMs);
    S.chat.messages = purgeRes.messages;

    const incoming = Array.isArray(data.messages) ? data.messages : [];
    for (const m of incoming) {
      const mId = Number(m?.id) || 0;
      const mTime = Number(m?.time) || 0;
      if (mId > lastSyncedId) lastSyncedId = mId;
      if (mTime > lastSyncedTime) lastSyncedTime = mTime;
    }
    if ((Number(data.latestId) || 0) > lastSyncedId) {
      lastSyncedId = Number(data.latestId);
    }

    const rec = reconcileIncomingChatMessages(S.chat.messages, incoming, {
      sessionJoinedServerMs,
      nowMs,
      serverOffsetMs: S.offset || serverOffsetMs || 0,
      ttlMs
    });
    S.chat.messages = rec.messages;

    const addedForeign = [];
    for (const m of rec.added) {
      if (m.uid && m.uid !== S.uid) {
        addedForeign.push(m);
        const key = `${m.clientMsgId || m.id || m.time}:${m.text}`;
        if (seenPresenceChatKeys.get(m.uid) !== key) {
          seenPresenceChatKeys.set(m.uid, key);
          registerSpeechBubble(m.uid, m.text, m.time, { serverClock: true });
        }
      }
    }

    if (rec.added.length > 0 || purgeRes.removedMessages > 0) {
      emit("chat", {
        added: addedForeign,
        expired: purgeRes.removedMessages > 0
      });
    }
  } catch (_) {}
}

export function startChatSync() {
  stopChatSync();
  const nowMs = Date.now();
  serverOffsetMs = Number(S.offset) || 0;
  sessionJoinedServerMs = nowMs + serverOffsetMs;
  lastSyncedTime = sessionJoinedServerMs;
  lastSyncedId = 0;
  initialProbeDone = false;
  if (!S.chat) S.chat = { messages: [], bubbles: new Map() };
  S.chat.messages = [];
  if (S.chat.bubbles instanceof Map) S.chat.bubbles.clear();
  seenPresenceChatKeys.clear();
  emit("chat", { reset: true });

  fetchNewMessages();
  syncTimer = setInterval(fetchNewMessages, 2500);
  expiryTimer = setInterval(sweepExpiredChat, 2000);
}

export function stopChatSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = null;
  }
  initialProbeDone = false;
  lastSyncedId = 0;
  lastSyncedTime = 0;
  sessionJoinedServerMs = 0;
  seenPresenceChatKeys.clear();
  if (S.chat) {
    S.chat.messages = [];
    if (S.chat.bubbles instanceof Map) S.chat.bubbles.clear();
  }
  emit("chat", { reset: true });
}
