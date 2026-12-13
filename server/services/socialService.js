// Server-authoritative Social Service: Friends, Parties (Grupos), Guilds, and Player Lookup
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";
import { resolveRecipientByQuery } from "./firebaseWallet.js";
import { setMissionStatAtLeast } from "./missionsService.js";
import { getReferralSummary } from "./referralService.js";

export const MAX_PARTY_SIZE = 4;
export const MAX_GUILD_SIZE = 30;
export const MAX_GUILD_CHAT = 40;
export const GUILD_CREATION_COST_SILVER = 50;

function ensureSocialStores() {
  if (!dbState.socialUsers || typeof dbState.socialUsers !== "object") dbState.socialUsers = {};
  if (!dbState.parties || typeof dbState.parties !== "object") dbState.parties = {};
  if (!dbState.guilds || typeof dbState.guilds !== "object") dbState.guilds = {};
}

export function ensureSocialUser(uid, name = null, nowMs = Date.now()) {
  if (!uid) return null;
  ensureSocialStores();
  const key = String(uid);
  let dirty = false;

  if (!dbState.socialUsers[key]) {
    const fallbackName =
      name ||
      dbState.workstationUsers?.[key]?.name ||
      dbState.dungeonUsers?.[key]?.name ||
      dbState.referrals?.users?.[key]?.name ||
      "Jogador";
    dbState.socialUsers[key] = {
      uid: key,
      name: String(fallbackName).slice(0, 32),
      friends: [],
      friendReqIn: [],
      friendReqOut: [],
      partyId: null,
      partyInviteIds: [],
      guildId: null,
      guildInvites: [],
      lastSeenAt: nowMs,
      updatedAt: nowMs
    };
    dirty = true;
  }

  const u = dbState.socialUsers[key];
  if (!Array.isArray(u.friends)) { u.friends = []; dirty = true; }
  if (!Array.isArray(u.friendReqIn)) { u.friendReqIn = []; dirty = true; }
  if (!Array.isArray(u.friendReqOut)) { u.friendReqOut = []; dirty = true; }
  if (!Array.isArray(u.partyInviteIds)) { u.partyInviteIds = []; dirty = true; }
  if (!Array.isArray(u.guildInvites)) { u.guildInvites = []; dirty = true; }

  const cleanName = typeof name === "string" && name.trim() ? name.trim().slice(0, 32) : null;
  if (cleanName && cleanName !== "Jogador" && u.name !== cleanName) {
    u.name = cleanName;
    dirty = true;
    // Sync display name inside active party & guild
    if (u.partyId && dbState.parties[u.partyId]) {
      const m = (dbState.parties[u.partyId].members || []).find((x) => x.uid === key);
      if (m) m.name = cleanName;
    }
    if (u.guildId && dbState.guilds[u.guildId]) {
      const m = (dbState.guilds[u.guildId].members || []).find((x) => x.uid === key);
      if (m) m.name = cleanName;
    }
  }
  u.lastSeenAt = nowMs;

  if (dirty) saveDb();
  return u;
}

export async function resolveSocialTarget(queryStr, { idToken = "", targetUidHint = "", targetNameHint = "" } = {}) {
  ensureSocialStores();
  const hintUid = String(targetUidHint || "").trim();
  const hintName = String(targetNameHint || "").trim().slice(0, 32);
  if (hintUid && hintName) {
    const su = ensureSocialUser(hintUid, hintName);
    return { uid: su.uid, name: su.name };
  }

  const raw = String(queryStr || hintUid || "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // Check local registries first
  if (dbState.socialUsers[raw]) {
    return { uid: raw, name: dbState.socialUsers[raw].name || raw };
  }
  for (const [uId, su] of Object.entries(dbState.socialUsers)) {
    if (su?.name && String(su.name).toLowerCase() === lower) {
      return { uid: uId, name: su.name };
    }
  }
  if (dbState.dungeonUsers?.[raw]) {
    return { uid: raw, name: dbState.dungeonUsers[raw].name || raw };
  }
  for (const [uId, du] of Object.entries(dbState.dungeonUsers || {})) {
    if (du?.name && String(du.name).toLowerCase() === lower) {
      return { uid: uId, name: du.name };
    }
  }
  if (dbState.referrals?.users?.[raw]) {
    return { uid: raw, name: dbState.referrals.users[raw].name || raw };
  }
  for (const [uId, ru] of Object.entries(dbState.referrals?.users || {})) {
    if (ru?.name && String(ru.name).toLowerCase() === lower) {
      return { uid: uId, name: ru.name };
    }
  }

  const rtdbMatch = await resolveRecipientByQuery(raw, idToken);
  if (rtdbMatch && rtdbMatch.uid) {
    ensureSocialUser(rtdbMatch.uid, rtdbMatch.username || raw);
    return { uid: rtdbMatch.uid, username: rtdbMatch.username || raw, name: rtdbMatch.username || raw };
  }
  return null;
}

// =========================================================================
// FRIENDSHIP SYSTEM
// =========================================================================

export async function sendFriendRequest(uid, name, targetQuery, opts = {}) {
  const sender = ensureSocialUser(uid, name);
  const resolved = await resolveSocialTarget(targetQuery, opts);
  if (!resolved) return { ok: false, error: "Jogador não encontrado." };
  if (resolved.uid === sender.uid) return { ok: false, error: "Você não pode adicionar a si mesmo." };

  const target = ensureSocialUser(resolved.uid, resolved.name);
  if (sender.friends.some((f) => f.uid === target.uid)) {
    return { ok: false, error: "Este jogador já está na sua lista de amigos." };
  }
  if (sender.friendReqOut.some((r) => r.uid === target.uid)) {
    return { ok: false, error: "Pedido de amizade já enviado." };
  }

  // If the other player already sent us an incoming request, accept mutually right away!
  if (sender.friendReqIn.some((r) => r.uid === target.uid)) {
    return acceptFriendRequest(sender.uid, sender.name, target.uid);
  }

  const now = Date.now();
  sender.friendReqOut.unshift({ uid: target.uid, name: target.name, at: now });
  target.friendReqIn.unshift({ uid: sender.uid, name: sender.name, at: now });
  sender.updatedAt = now;
  target.updatedAt = now;
  saveDb();

  return { ok: true, targetUid: target.uid, targetName: target.name };
}

export function acceptFriendRequest(uid, name, fromUid) {
  const me = ensureSocialUser(uid, name);
  const other = ensureSocialUser(fromUid);
  if (!me || !other) return { ok: false, error: "Pedido não encontrado." };

  const idxIn = me.friendReqIn.findIndex((r) => r.uid === other.uid);
  if (idxIn === -1) return { ok: false, error: "Pedido de amizade não encontrado." };

  const now = Date.now();
  me.friendReqIn.splice(idxIn, 1);
  me.friendReqOut = me.friendReqOut.filter((r) => r.uid !== other.uid);
  other.friendReqOut = other.friendReqOut.filter((r) => r.uid !== me.uid);
  other.friendReqIn = other.friendReqIn.filter((r) => r.uid !== me.uid);

  if (!me.friends.some((f) => f.uid === other.uid)) {
    me.friends.unshift({ uid: other.uid, name: other.name, since: now });
  }
  if (!other.friends.some((f) => f.uid === me.uid)) {
    other.friends.unshift({ uid: me.uid, name: me.name, since: now });
  }
  me.updatedAt = now;
  other.updatedAt = now;
  saveDb();

  setMissionStatAtLeast(me.uid, "friends_count", me.friends.length, now);
  setMissionStatAtLeast(other.uid, "friends_count", other.friends.length, now);

  return { ok: true, friendUid: other.uid, friendName: other.name };
}

export function declineOrCancelFriendRequest(uid, targetUid, mode = "decline") {
  const me = ensureSocialUser(uid);
  const other = ensureSocialUser(targetUid);
  if (!me || !other) return { ok: false, error: "Pedido não encontrado." };

  if (mode === "cancel") {
    me.friendReqOut = me.friendReqOut.filter((r) => r.uid !== other.uid);
    other.friendReqIn = other.friendReqIn.filter((r) => r.uid !== me.uid);
  } else {
    me.friendReqIn = me.friendReqIn.filter((r) => r.uid !== other.uid);
    other.friendReqOut = other.friendReqOut.filter((r) => r.uid !== me.uid);
  }
  saveDb();
  return { ok: true };
}

export function removeFriend(uid, friendUid) {
  const me = ensureSocialUser(uid);
  const other = ensureSocialUser(friendUid);
  if (!me || !other) return { ok: false, error: "Amigo não encontrado." };

  me.friends = me.friends.filter((f) => f.uid !== other.uid);
  other.friends = other.friends.filter((f) => f.uid !== me.uid);
  saveDb();
  return { ok: true };
}

// =========================================================================
// PARTY (GRUPO) SYSTEM
// =========================================================================

function cleanupStalePartyRefs(user) {
  if (!user) return;
  if (user.partyId && !dbState.parties?.[user.partyId]) {
    user.partyId = null;
  }
  user.partyInviteIds = (user.partyInviteIds || []).filter((pid) => Boolean(dbState.parties?.[pid]));
}

export function createParty(uid, name, nowMs = Date.now()) {
  const me = ensureSocialUser(uid, name, nowMs);
  cleanupStalePartyRefs(me);
  if (me.partyId) {
    return { ok: false, error: "Você já está em um grupo." };
  }
  const partyId = `pty_${crypto.randomBytes(4).toString("hex")}`;
  dbState.parties[partyId] = {
    id: partyId,
    leaderUid: me.uid,
    members: [{ uid: me.uid, name: me.name, role: "leader", joinedAt: nowMs }],
    invites: [],
    createdAt: nowMs,
    updatedAt: nowMs
  };
  me.partyId = partyId;
  me.updatedAt = nowMs;
  saveDb();
  setMissionStatAtLeast(me.uid, "party_join", 1, nowMs);
  return { ok: true, party: dbState.parties[partyId] };
}

export async function inviteToParty(uid, name, targetQuery, opts = {}) {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  cleanupStalePartyRefs(me);

  if (!me.partyId) {
    const created = createParty(uid, name, now);
    if (!created.ok) return created;
  }
  const party = dbState.parties[me.partyId];
  if (!party) return { ok: false, error: "Grupo não encontrado." };
  if (party.members.length >= MAX_PARTY_SIZE) {
    return { ok: false, error: `O grupo já atingiu o limite de ${MAX_PARTY_SIZE} jogadores.` };
  }

  const resolved = await resolveSocialTarget(targetQuery, opts);
  if (!resolved) return { ok: false, error: "Jogador não encontrado." };
  if (resolved.uid === me.uid) return { ok: false, error: "Não pode convidar a si mesmo." };

  const target = ensureSocialUser(resolved.uid, resolved.name, now);
  cleanupStalePartyRefs(target);

  if (party.members.some((m) => m.uid === target.uid)) {
    return { ok: false, error: "Jogador já está no grupo." };
  }
  if (target.partyId === party.id) {
    return { ok: false, error: "Jogador já está no grupo." };
  }
  if (!party.invites.some((inv) => inv.toUid === target.uid)) {
    party.invites.push({
      toUid: target.uid,
      toName: target.name,
      byUid: me.uid,
      byName: me.name,
      createdAt: now
    });
  }
  if (!target.partyInviteIds.includes(party.id)) {
    target.partyInviteIds.unshift(party.id);
  }
  party.updatedAt = now;
  saveDb();
  return { ok: true, targetUid: target.uid, targetName: target.name, party };
}

export function respondPartyInvite(uid, name, partyId, accept) {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  cleanupStalePartyRefs(me);

  me.partyInviteIds = me.partyInviteIds.filter((id) => id !== partyId);
  const party = dbState.parties[partyId];
  if (!party) {
    saveDb();
    return { ok: false, error: "O grupo já foi encerrado." };
  }
  party.invites = (party.invites || []).filter((inv) => inv.toUid !== me.uid);

  if (!accept) {
    saveDb();
    return { ok: true, declined: true };
  }

  if (me.partyId && me.partyId !== partyId) {
    return { ok: false, error: "Saia do seu grupo atual antes de entrar em outro." };
  }
  if (party.members.length >= MAX_PARTY_SIZE) {
    return { ok: false, error: "O grupo está cheio." };
  }

  if (!party.members.some((m) => m.uid === me.uid)) {
    party.members.push({ uid: me.uid, name: me.name, role: "member", joinedAt: now });
  }
  me.partyId = party.id;
  me.partyInviteIds = [];
  party.updatedAt = now;
  saveDb();

  setMissionStatAtLeast(me.uid, "party_join", 1, now);
  return { ok: true, party };
}

export function leaveParty(uid) {
  const now = Date.now();
  const me = ensureSocialUser(uid, null, now);
  cleanupStalePartyRefs(me);
  if (!me.partyId) return { ok: false, error: "Você não está em um grupo." };

  const party = dbState.parties[me.partyId];
  const oldPartyId = me.partyId;
  me.partyId = null;

  if (party) {
    party.members = (party.members || []).filter((m) => m.uid !== me.uid);
    if (party.members.length === 0) {
      delete dbState.parties[oldPartyId];
    } else {
      if (party.leaderUid === me.uid) {
        party.leaderUid = party.members[0].uid;
        party.members[0].role = "leader";
      }
      party.updatedAt = now;
    }
  }
  saveDb();
  return { ok: true };
}

export function kickPartyMember(uid, targetUid) {
  const now = Date.now();
  const me = ensureSocialUser(uid, null, now);
  cleanupStalePartyRefs(me);
  if (!me.partyId) return { ok: false, error: "Você não está em um grupo." };
  const party = dbState.parties[me.partyId];
  if (!party || party.leaderUid !== me.uid) {
    return { ok: false, error: "Apenas o líder do grupo pode remover membros." };
  }
  if (targetUid === me.uid) return { ok: false, error: "Use sair do grupo para se remover." };

  party.members = party.members.filter((m) => m.uid !== targetUid);
  const target = ensureSocialUser(targetUid);
  if (target && target.partyId === party.id) target.partyId = null;
  party.updatedAt = now;
  saveDb();
  return { ok: true, party };
}

// =========================================================================
// GUILD SYSTEM (SISTEMA DE GUILDA)
// =========================================================================

export function calcGuildLevel(xp = 0) {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, 1 + Math.floor(Math.sqrt(total / 80)));
}

function sanitizeGuildView(guild) {
  if (!guild) return null;
  const xp = Math.max(0, Math.floor(Number(guild.xp) || 0));
  return {
    id: guild.id,
    name: guild.name,
    tag: guild.tag,
    description: guild.description || "",
    leaderUid: guild.leaderUid,
    xp,
    level: calcGuildLevel(xp),
    treasuryBronze: Math.max(0, Math.floor(Number(guild.treasuryBronze) || 0)),
    membersCount: (guild.members || []).length,
    maxMembers: MAX_GUILD_SIZE,
    members: guild.members || [],
    chat: (guild.chat || []).slice(-MAX_GUILD_CHAT),
    createdAt: guild.createdAt
  };
}

export function validateGuildCreation(uid, name, guildNameRaw, tagRaw, descRaw = "") {
  const me = ensureSocialUser(uid, name);
  if (!me) {
    return { ok: false, error: "Utilizador inválido." };
  }
  if (me.guildId && dbState.guilds[me.guildId]) {
    return { ok: false, error: "Você já pertence a uma guilda." };
  }

  const guildName = String(guildNameRaw || "").trim().slice(0, 24);
  const tag = String(tagRaw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5);
  const description = String(descRaw || "").trim().slice(0, 140);

  if (guildName.length < 3) {
    return { ok: false, error: "O nome da guilda deve ter pelo menos 3 caracteres." };
  }
  if (tag.length < 2) {
    return { ok: false, error: "A tag da guilda deve ter 2 a 5 letras/números." };
  }

  for (const g of Object.values(dbState.guilds || {})) {
    if (!g) continue;
    if (String(g.name).toLowerCase() === guildName.toLowerCase()) {
      return { ok: false, error: "Já existe uma guilda com esse nome." };
    }
    if (String(g.tag).toUpperCase() === tag) {
      return { ok: false, error: "Essa tag já está em uso." };
    }
  }

  return { ok: true, guildName, tag, description };
}

export function createGuild(uid, name, guildNameRaw, tagRaw, descRaw = "") {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  const check = validateGuildCreation(uid, name, guildNameRaw, tagRaw, descRaw);
  if (!check.ok) return check;
  const { guildName, tag, description } = check;

  const guildId = `gld_${crypto.randomBytes(4).toString("hex")}`;
  dbState.guilds[guildId] = {
    id: guildId,
    name: guildName,
    tag,
    description,
    leaderUid: me.uid,
    xp: 20,
    treasuryBronze: 0,
    members: [{ uid: me.uid, name: me.name, role: "leader", joinedAt: now, contribution: 0 }],
    chat: [
      {
        id: `gc_${now}`,
        uid: "system",
        name: "Sistema",
        text: `Guilda [${tag}] ${guildName} fundada por ${me.name}!`,
        at: now
      }
    ],
    createdAt: now,
    updatedAt: now
  };
  me.guildId = guildId;
  me.guildInvites = [];
  me.updatedAt = now;
  saveDb();

  setMissionStatAtLeast(me.uid, "guild_join", 1, now);
  return { ok: true, guild: sanitizeGuildView(dbState.guilds[guildId]) };
}

export function listGuilds(query = "") {
  ensureSocialStores();
  const q = String(query || "").trim().toLowerCase();
  return Object.values(dbState.guilds)
    .filter((g) => g && Array.isArray(g.members) && g.members.length > 0)
    .filter((g) => !q || g.name.toLowerCase().includes(q) || g.tag.toLowerCase().includes(q))
    .map((g) => ({
      id: g.id,
      name: g.name,
      tag: g.tag,
      description: g.description || "",
      level: calcGuildLevel(g.xp || 0),
      xp: g.xp || 0,
      membersCount: g.members.length,
      maxMembers: MAX_GUILD_SIZE,
      leaderName: g.members.find((m) => m.uid === g.leaderUid)?.name || "Líder"
    }))
    .sort((a, b) => (b.level !== a.level ? b.level - a.level : b.membersCount - a.membersCount));
}

export function joinGuild(uid, name, guildId) {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  if (me.guildId && dbState.guilds[me.guildId]) {
    return { ok: false, error: "Você já pertence a uma guilda." };
  }
  const guild = dbState.guilds[guildId];
  if (!guild) return { ok: false, error: "Guilda não encontrada." };
  if (guild.members.length >= MAX_GUILD_SIZE) {
    return { ok: false, error: "Esta guilda está cheia." };
  }

  if (!guild.members.some((m) => m.uid === me.uid)) {
    guild.members.push({ uid: me.uid, name: me.name, role: "member", joinedAt: now, contribution: 0 });
  }
  me.guildId = guild.id;
  me.guildInvites = (me.guildInvites || []).filter((i) => i.guildId !== guild.id);
  guild.xp = (guild.xp || 0) + 10;
  guild.chat.push({
    id: `gc_${now}_${Math.random().toString(36).slice(2, 5)}`,
    uid: "system",
    name: "Sistema",
    text: `${me.name} entrou na guilda!`,
    at: now
  });
  if (guild.chat.length > MAX_GUILD_CHAT) guild.chat = guild.chat.slice(-MAX_GUILD_CHAT);
  guild.updatedAt = now;
  saveDb();

  setMissionStatAtLeast(me.uid, "guild_join", 1, now);
  return { ok: true, guild: sanitizeGuildView(guild) };
}

export async function inviteToGuild(uid, name, targetQuery, opts = {}) {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  const guild = me.guildId ? dbState.guilds[me.guildId] : null;
  if (!guild) return { ok: false, error: "Você não pertence a uma guilda." };

  const myMember = guild.members.find((m) => m.uid === me.uid);
  if (!myMember || (myMember.role !== "leader" && myMember.role !== "officer")) {
    return { ok: false, error: "Apenas o líder ou oficiais podem convidar para a guilda." };
  }
  if (guild.members.length >= MAX_GUILD_SIZE) {
    return { ok: false, error: "A guilda está cheia." };
  }

  const resolved = await resolveSocialTarget(targetQuery, opts);
  if (!resolved) return { ok: false, error: "Jogador não encontrado." };
  const target = ensureSocialUser(resolved.uid, resolved.name, now);
  if (target.guildId && dbState.guilds[target.guildId]) {
    return { ok: false, error: "Este jogador já está em uma guilda." };
  }
  if (!target.guildInvites.some((i) => i.guildId === guild.id)) {
    target.guildInvites.unshift({
      guildId: guild.id,
      guildName: guild.name,
      tag: guild.tag,
      byName: me.name,
      at: now
    });
  }
  saveDb();
  return { ok: true, targetUid: target.uid, targetName: target.name };
}

export function respondGuildInvite(uid, name, guildId, accept) {
  const me = ensureSocialUser(uid, name);
  me.guildInvites = (me.guildInvites || []).filter((i) => i.guildId !== guildId);
  saveDb();
  if (!accept) return { ok: true, declined: true };
  return joinGuild(uid, name, guildId);
}

export function leaveGuild(uid) {
  const now = Date.now();
  const me = ensureSocialUser(uid, null, now);
  if (!me.guildId || !dbState.guilds[me.guildId]) {
    me.guildId = null;
    saveDb();
    return { ok: false, error: "Você não está em uma guilda." };
  }
  const guildId = me.guildId;
  const guild = dbState.guilds[guildId];
  me.guildId = null;
  guild.members = guild.members.filter((m) => m.uid !== me.uid);

  if (guild.members.length === 0) {
    delete dbState.guilds[guildId];
  } else {
    if (guild.leaderUid === me.uid) {
      const officer = guild.members.find((m) => m.role === "officer") || guild.members[0];
      officer.role = "leader";
      guild.leaderUid = officer.uid;
    }
    guild.updatedAt = now;
  }
  saveDb();
  return { ok: true };
}

export function setGuildMemberRole(uid, targetUid, newRole) {
  const me = ensureSocialUser(uid);
  const guild = me?.guildId ? dbState.guilds[me.guildId] : null;
  if (!guild || guild.leaderUid !== me.uid) {
    return { ok: false, error: "Apenas o líder pode alterar cargos." };
  }
  if (targetUid === me.uid) return { ok: false, error: "Não pode alterar o próprio cargo." };
  if (newRole !== "officer" && newRole !== "member") {
    return { ok: false, error: "Cargo inválido." };
  }
  const targetMember = guild.members.find((m) => m.uid === targetUid);
  if (!targetMember) return { ok: false, error: "Membro não encontrado." };
  targetMember.role = newRole;
  guild.updatedAt = Date.now();
  saveDb();
  return { ok: true, guild: sanitizeGuildView(guild) };
}

export function kickGuildMember(uid, targetUid) {
  const me = ensureSocialUser(uid);
  const guild = me?.guildId ? dbState.guilds[me.guildId] : null;
  if (!guild) return { ok: false, error: "Você não está em uma guilda." };
  const actor = guild.members.find((m) => m.uid === me.uid);
  const target = guild.members.find((m) => m.uid === targetUid);
  if (!actor || !target) return { ok: false, error: "Membro não encontrado." };
  if (target.uid === me.uid) return { ok: false, error: "Use sair da guilda." };
  if (actor.role !== "leader" && !(actor.role === "officer" && target.role === "member")) {
    return { ok: false, error: "Sem permissão para remover este membro." };
  }

  guild.members = guild.members.filter((m) => m.uid !== targetUid);
  const targetUser = ensureSocialUser(targetUid);
  if (targetUser && targetUser.guildId === guild.id) targetUser.guildId = null;
  guild.updatedAt = Date.now();
  saveDb();
  return { ok: true, guild: sanitizeGuildView(guild) };
}

export function postGuildChat(uid, name, textRaw) {
  const now = Date.now();
  const me = ensureSocialUser(uid, name, now);
  const guild = me?.guildId ? dbState.guilds[me.guildId] : null;
  if (!guild) return { ok: false, error: "Você não pertence a uma guilda." };
  const text = String(textRaw || "").trim().slice(0, 160);
  if (!text) return { ok: false, error: "Mensagem vazia." };

  guild.chat.push({
    id: `gc_${now}_${Math.random().toString(36).slice(2, 5)}`,
    uid: me.uid,
    name: me.name,
    text,
    at: now
  });
  if (guild.chat.length > MAX_GUILD_CHAT) {
    guild.chat = guild.chat.slice(-MAX_GUILD_CHAT);
  }
  guild.updatedAt = now;
  saveDb();
  return { ok: true, guild: sanitizeGuildView(guild) };
}

export function addGuildContribution(uid, bronzeAmount = 0) {
  const amt = Math.max(1, Math.floor(Number(bronzeAmount) || 0));
  const me = ensureSocialUser(uid);
  const guild = me?.guildId ? dbState.guilds[me.guildId] : null;
  if (!guild) return { ok: false, error: "Você não pertence a uma guilda." };

  guild.treasuryBronze = (guild.treasuryBronze || 0) + amt;
  guild.xp = (guild.xp || 0) + Math.max(2, Math.floor(amt / 5));
  const member = guild.members.find((m) => m.uid === me.uid);
  if (member) member.contribution = (member.contribution || 0) + amt;
  guild.updatedAt = Date.now();
  saveDb();
  return { ok: true, guild: sanitizeGuildView(guild) };
}

export function getSocialOverview(uid, name = null, nowMs = Date.now()) {
  const me = ensureSocialUser(uid, name, nowMs);
  cleanupStalePartyRefs(me);
  if (me.guildId && !dbState.guilds[me.guildId]) {
    me.guildId = null;
    saveDb();
  }

  const party = me.partyId ? dbState.parties[me.partyId] || null : null;
  const partyInvites = (me.partyInviteIds || [])
    .map((pid) => dbState.parties[pid])
    .filter(Boolean)
    .map((p) => {
      const inv = (p.invites || []).find((i) => i.toUid === me.uid);
      const leader = (p.members || []).find((m) => m.uid === p.leaderUid);
      return {
        partyId: p.id,
        leaderName: leader?.name || inv?.byName || "Líder",
        membersCount: (p.members || []).length,
        maxMembers: MAX_PARTY_SIZE
      };
    });

  const guild = me.guildId ? sanitizeGuildView(dbState.guilds[me.guildId]) : null;
  const friends = (me.friends || []).map((f) => {
    const su = dbState.socialUsers[f.uid];
    return {
      uid: f.uid,
      name: su?.name || f.name || "Jogador",
      since: f.since || 0,
      lastSeenAt: su?.lastSeenAt || 0,
      inGuildTag: su?.guildId && dbState.guilds[su.guildId] ? dbState.guilds[su.guildId].tag : null,
      inParty: Boolean(su?.partyId && dbState.parties[su.partyId])
    };
  });

  const friendReqIn = (me.friendReqIn || []).map((r) => {
    const su = dbState.socialUsers[r.uid];
    const senderName = su?.name || r.name || "Jogador";
    return {
      uid: r.uid,
      name: senderName,
      fromUid: r.uid,
      fromName: senderName,
      at: r.at || 0
    };
  });

  const friendReqOut = (me.friendReqOut || []).map((r) => {
    const su = dbState.socialUsers[r.uid];
    const targetName = su?.name || r.name || r.uid || "Jogador";
    return {
      uid: r.uid,
      name: targetName,
      toUid: r.uid,
      toName: targetName,
      at: r.at || 0
    };
  });

  const referral = getReferralSummary(me.uid, me.name);

  return {
    uid: me.uid,
    name: me.name,
    friends,
    friendReqIn,
    friendReqOut,
    party,
    partyInvites,
    guild,
    guildInvites: me.guildInvites || [],
    referral
  };
}
