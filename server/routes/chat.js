import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { resolveOptionalFirebaseUid } from "../services/firebasePoolSync.js";

export const CHAT_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVE_CHAT_MESSAGES = 200;

export function purgeOldChat(nowMs = Date.now()) {
  if (!Array.isArray(dbState.chatMessages)) {
    dbState.chatMessages = [];
    return 0;
  }
  const before = dbState.chatMessages.length;
  dbState.chatMessages = dbState.chatMessages.filter((m) => {
    if (!m || typeof m !== "object") return false;
    const exp = Number(m.expiresAt) || ((Number(m.time) || 0) + CHAT_TTL_MS);
    return exp > nowMs;
  });
  const removed = before - dbState.chatMessages.length;
  if (removed > 0) saveDb();
  return removed;
}

export function createChatRouter({ resolveAuth = resolveOptionalFirebaseUid } = {}) {
  const router = Router();

  router.get("/messages", (req, res) => {
    const nowMs = Date.now();
    purgeOldChat(nowMs);
    const hasSinceId = req.query.sinceId !== undefined && req.query.sinceId !== "";
    const sinceId = hasSinceId ? Math.max(0, Math.floor(Number(req.query.sinceId) || 0)) : 0;
    const since = Math.max(0, Number(req.query.since) || 0);
    const joinProbe = req.query.join === "1";

    let filtered;
    if (joinProbe) {
      // Session start handshake: player only starts collecting messages from this moment forward.
      filtered = [];
    } else if (hasSinceId) {
      filtered = dbState.chatMessages.filter((m) => (Number(m.id) || 0) > sinceId);
    } else if (since > 0) {
      filtered = dbState.chatMessages.filter((m) => (Number(m.time) || 0) > since);
    } else {
      filtered = dbState.chatMessages.slice(-100);
    }

    const latestId = dbState.chatMessages.reduce((max, m) => Math.max(max, Number(m?.id) || 0), 0);
    res.json({
      messages: filtered,
      serverTime: nowMs,
      latestId,
      ttlMs: CHAT_TTL_MS
    });
  });

  router.post("/send", async (req, res) => {
    const nowMs = Date.now();
    purgeOldChat(nowMs);
    const { uid: rawUid, name, text, clientMsgId } = req.body || {};
    if (!rawUid) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text is required" });
    }
    const cleanText = text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!cleanText) {
      return res.status(400).json({ error: "Empty message" });
    }

    const auth = await resolveAuth(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);
    const cleanClientId = clientMsgId ? String(clientMsgId).slice(0, 64) : undefined;

    if (cleanClientId) {
      const existing = dbState.chatMessages.find(
        (m) => m && m.uid === uid && m.clientMsgId === cleanClientId
      );
      if (existing) {
        return res.json({
          success: true,
          message: existing,
          serverTime: nowMs,
          ttlMs: CHAT_TTL_MS
        });
      }
    }

    const cleanName = String(name || "Player")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 20) || "Player";

    const msg = {
      id: dbState.nextMsgId++,
      clientMsgId: cleanClientId,
      uid,
      name: cleanName,
      text: cleanText,
      time: nowMs,
      expiresAt: nowMs + CHAT_TTL_MS
    };

    dbState.chatMessages.push(msg);
    if (dbState.chatMessages.length > MAX_ACTIVE_CHAT_MESSAGES) {
      dbState.chatMessages.splice(0, dbState.chatMessages.length - MAX_ACTIVE_CHAT_MESSAGES);
    }
    saveDb();

    res.json({
      success: true,
      message: msg,
      serverTime: nowMs,
      ttlMs: CHAT_TTL_MS
    });
  });

  return router;
}

export default createChatRouter();
