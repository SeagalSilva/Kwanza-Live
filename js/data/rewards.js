// Shared catalog & period helpers for Daily Rewards, Weekly Boost, and Monthly Boost.
// Prioritizes PTC tasks as the fastest driver of boost points and daily earnings.

export const REWARD_ACTIVITY_WEIGHTS = {
  ptc: {
    boostPts: 40,
    priority: true,
    icon: "📋",
    dailyCap: 30,
    cooldownMs: 0
  },
  bazaar_sell: {
    boostPts: 15,
    priority: false,
    icon: "🤝",
    dailyCap: 15,
    cooldownMs: 2000
  },
  bazaar_buy: {
    boostPts: 15,
    priority: false,
    icon: "🛒",
    dailyCap: 15,
    cooldownMs: 2000
  },
  ad_click: {
    boostPts: 12,
    priority: false,
    icon: "📢",
    dailyCap: 25,
    cooldownMs: 6000
  },
  play: {
    boostPts: 5,
    priority: false,
    icon: "🎮",
    dailyCap: 12,
    cooldownMs: 180000
  }
};

export const DAILY_STREAK_REWARDS = [1, 2, 3, 4, 5, 6, 7].map((day, idx) => ({
  day,
  bronze: Math.round(4 * Math.pow(1.8, idx)),
  silver: 0,
  gold: 0,
  boostPts: [10, 15, 20, 25, 35, 45, 80][idx]
}));

export const DAILY_MISSIONS = [
  {
    id: "daily_ptc",
    metric: "ptc",
    target: 10,
    priority: true,
    icon: "📋",
    titleKey: "rew.mPtcTitle",
    descKey: "rew.mPtcDesc",
    bronze: 80,
    silver: 0,
    gold: 0,
    boostPts: 40
  },
  {
    id: "daily_ads",
    metric: "ad_click",
    target: 10,
    priority: false,
    icon: "📢",
    titleKey: "rew.mAdsTitle",
    descKey: "rew.mAdsDesc",
    bronze: 60,
    silver: 0,
    gold: 0,
    boostPts: 25
  },
  {
    id: "daily_bazaar",
    metric: "bazaar_any",
    target: 1,
    priority: false,
    icon: "🏪",
    titleKey: "rew.mBazaarTitle",
    descKey: "rew.mBazaarDesc",
    bronze: 40,
    silver: 0,
    gold: 0,
    boostPts: 25
  },
  {
    id: "daily_play",
    metric: "play",
    target: 3,
    priority: false,
    icon: "🎮",
    titleKey: "rew.mPlayTitle",
    descKey: "rew.mPlayDesc",
    bronze: 25,
    silver: 0,
    gold: 0,
    boostPts: 15
  }
];

export const WEEKLY_BOOST_TIERS = [
  {
    id: "weekly_1",
    tier: 1,
    ptsRequired: 100,
    buffLabelKey: "rew.weekBuff1",
    buffPct: 10,
    bronze: 100,
    silver: 0,
    gold: 0,
    icon: "⚡"
  },
  {
    id: "weekly_2",
    tier: 2,
    ptsRequired: 250,
    buffLabelKey: "rew.weekBuff2",
    buffPct: 25,
    bronze: 250,
    silver: 0,
    gold: 0,
    icon: "🔥"
  },
  {
    id: "weekly_3",
    tier: 3,
    ptsRequired: 500,
    buffLabelKey: "rew.weekBuff3",
    buffPct: 50,
    bronze: 600,
    silver: 0,
    gold: 0,
    icon: "🚀"
  }
];

export const MONTHLY_BOOST_TIERS = [
  {
    id: "monthly_1",
    tier: 1,
    ptsRequired: 400,
    buffLabelKey: "rew.monthBuff1",
    buffPct: 15,
    bronze: 450,
    silver: 0,
    gold: 0,
    icon: "🌟"
  },
  {
    id: "monthly_2",
    tier: 2,
    ptsRequired: 900,
    buffLabelKey: "rew.monthBuff2",
    buffPct: 35,
    bronze: 900,
    silver: 0,
    gold: 0,
    icon: "🏅"
  },
  {
    id: "monthly_3",
    tier: 3,
    ptsRequired: 1600,
    buffLabelKey: "rew.monthBuff3",
    buffPct: 60,
    bronze: 1800,
    silver: 0,
    gold: 0,
    icon: "💎"
  },
  {
    id: "monthly_4",
    tier: 4,
    ptsRequired: 2600,
    buffLabelKey: "rew.monthBuff4",
    buffPct: 100,
    bronze: 3500,
    silver: 0,
    gold: 0,
    icon: "👑"
  }
];

export function getUtcDayKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getPreviousUtcDayKey(nowMs = Date.now()) {
  return getUtcDayKey(nowMs - 86_400_000);
}

export function getUtcWeekKey(nowMs = Date.now()) {
  const d = new Date(Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  ));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86_400_000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getUtcMonthKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}
