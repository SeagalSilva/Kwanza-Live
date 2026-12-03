// Shared City Billboard & Bazaar Marquee advertising catalog, expiration, and 2x priority weighting.
export const DAY_MS = 24 * 60 * 60 * 1000;

export const BILLBOARD_PACKAGES = [
  { id: "1d_normal",    days: 1,  priority: false, priceBronze: 150 },
  { id: "1d_priority",  days: 1,  priority: true,  priceBronze: 240 },
  { id: "7d_normal",    days: 7,  priority: false, priceBronze: 700 },
  { id: "7d_priority",  days: 7,  priority: true,  priceBronze: 1300 },
  { id: "15d_normal",   days: 15, priority: false, priceBronze: 1450 },
  { id: "15d_priority", days: 15, priority: true,  priceBronze: 2800 },
  { id: "30d_normal",   days: 30, priority: false, priceBronze: 2750 },
  { id: "30d_priority", days: 30, priority: true,  priceBronze: 5500 }
];

export const BILLBOARD_PACKAGE_MAP = Object.fromEntries(
  BILLBOARD_PACKAGES.map((p) => [p.id, p])
);

export function getBillboardPackage(packageId) {
  return BILLBOARD_PACKAGE_MAP[String(packageId || "")] || null;
}

export function getBillboardAdExpiresAt(ad) {
  if (!ad || typeof ad !== "object") return 0;
  const exp = Number(ad.expiresAt);
  if (Number.isFinite(exp) && exp > 0) return exp;
  const createdAt = Number(ad.createdAt) || 0;
  const days = Number(ad.days) > 0 ? Number(ad.days) : 1;
  return createdAt > 0 ? createdAt + days * DAY_MS : 0;
}

export function isBillboardAdActive(ad, nowMs = Date.now()) {
  if (!ad || typeof ad !== "object") return false;
  if (typeof ad.text !== "string" || ad.text.trim().length < 3) return false;
  const exp = getBillboardAdExpiresAt(ad);
  return exp > nowMs;
}

export function getActiveBillboardAds(billboardAds, nowMs = Date.now()) {
  const list = Array.isArray(billboardAds)
    ? billboardAds
    : (billboardAds && typeof billboardAds === "object" ? Object.values(billboardAds) : []);
  return list
    .filter((ad) => isBillboardAdActive(ad, nowMs))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

/**
 * Builds the display playlist for both the giant Town Billboard and the Bazaar Marquee.
 * Priority ads are scheduled 2x per rotation cycle vs 1x for non-priority ads.
 */
export function buildWeightedBillboardPlaylist(billboardAds, nowMs = Date.now()) {
  const active = getActiveBillboardAds(billboardAds, nowMs);
  if (active.length === 0) return [];
  const playlist = [];
  for (const ad of active) {
    playlist.push(ad);
  }
  for (const ad of active) {
    if (ad.priority) playlist.push(ad);
  }
  return playlist;
}

export function formatRemainingAdDuration(expiresAt, nowMs = Date.now()) {
  const remMs = Math.max(0, Number(expiresAt) - nowMs);
  if (remMs <= 0) return "0m";
  const totalMin = Math.ceil(remMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}
