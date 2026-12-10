// Pure helpers for temporary session chat history and speech bubble lifetime.
export const CHAT_TTL_MS = 5 * 60 * 1000;
export const SPEECH_BUBBLE_MS = 6000;
export const MAX_CHAT_HISTORY = 200;

export function normalizeChatText(text) {
  if (!text || typeof text !== "string") return "";
  return text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function purgeExpiredChatEntries(messages, bubbles, nowMs = Date.now()) {
  const list = Array.isArray(messages) ? messages : [];
  const nextMessages = [];
  let removedMessages = 0;

  for (const m of list) {
    if (!m || typeof m !== "object") {
      removedMessages++;
      continue;
    }
    const exp = Number(m.localExpiresAt) || ((Number(m.time) || 0) + CHAT_TTL_MS);
    if (exp > nowMs) {
      nextMessages.push(m);
    } else {
      removedMessages++;
    }
  }

  let removedBubbles = 0;
  if (bubbles instanceof Map) {
    for (const [uid, b] of bubbles.entries()) {
      if (!b || (Number(b.expiresAt) || 0) <= nowMs) {
        bubbles.delete(uid);
        removedBubbles++;
      }
    }
  }

  return { messages: nextMessages, removedMessages, removedBubbles };
}

export function reconcileIncomingChatMessages(
  existingMessages,
  incomingList,
  {
    sessionJoinedServerMs = 0,
    nowMs = Date.now(),
    serverOffsetMs = 0,
    ttlMs = CHAT_TTL_MS
  } = {}
) {
  const messages = Array.isArray(existingMessages) ? [...existingMessages] : [];
  const added = [];
  const nowServerMs = nowMs + serverOffsetMs;

  for (const raw of incomingList || []) {
    if (!raw || typeof raw !== "object" || !raw.text) continue;
    const msgServerTime = Number(raw.time) || nowServerMs;
    if (sessionJoinedServerMs > 0 && msgServerTime < sessionJoinedServerMs - 2000) {
      continue;
    }

    const expiresServerMs = Number(raw.expiresAt) || (msgServerTime + ttlMs);
    const remainingMs = expiresServerMs - nowServerMs;
    if (remainingMs <= 0) continue;

    const localExpiresAt = nowMs + Math.min(ttlMs, remainingMs);
    const existingIdx = messages.findIndex(
      (x) =>
        (raw.id !== undefined && x.id === raw.id) ||
        (raw.clientMsgId && (x.clientMsgId === raw.clientMsgId || x.id === raw.clientMsgId)) ||
        (x.uid === raw.uid &&
          x.text === raw.text &&
          Math.abs((Number(x.time) || 0) - msgServerTime) < 45_000)
    );

    if (existingIdx !== -1) {
      if (raw.id !== undefined) messages[existingIdx].id = raw.id;
      if (raw.clientMsgId) messages[existingIdx].clientMsgId = raw.clientMsgId;
      if (!messages[existingIdx].localExpiresAt || localExpiresAt < messages[existingIdx].localExpiresAt) {
        messages[existingIdx].localExpiresAt = localExpiresAt;
      }
      continue;
    }

    const entry = {
      id: raw.id ?? raw.clientMsgId ?? `rt_${msgServerTime}_${Math.random().toString(36).slice(2, 7)}`,
      clientMsgId: raw.clientMsgId,
      uid: String(raw.uid || ""),
      name: String(raw.name || "Player"),
      text: String(raw.text),
      time: msgServerTime,
      localExpiresAt
    };
    messages.push(entry);
    added.push(entry);
  }

  messages.sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
  if (messages.length > MAX_CHAT_HISTORY) {
    messages.splice(0, messages.length - MAX_CHAT_HISTORY);
  }

  return { messages, added };
}
