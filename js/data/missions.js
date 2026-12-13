// Shared Missions Catalog (Daily & Progressive Career Missions)

export const MISSION_CATALOG = [
  // Daily repeatable missions (reset every UTC day) — Pool Points (PP) rewards only
  {
    id: "daily_dungeon_kills",
    period: "daily",
    category: "combat",
    metric: "dungeon_kills",
    target: 5,
    icon: "⚔️",
    titleKey: "mis.item.daily_dungeon_kills.title",
    descKey: "mis.item.daily_dungeon_kills.desc",
    reward: { pp: 65 }
  },
  {
    id: "daily_farm_harvest",
    period: "daily",
    category: "farming",
    metric: "farm_harvest",
    target: 6,
    icon: "🌾",
    titleKey: "mis.item.daily_farm_harvest.title",
    descKey: "mis.item.daily_farm_harvest.desc",
    reward: { pp: 55 }
  },
  {
    id: "daily_gather",
    period: "daily",
    category: "gathering",
    metric: "gather_hits",
    target: 8,
    icon: "⛏️",
    titleKey: "mis.item.daily_gather.title",
    descKey: "mis.item.daily_gather.desc",
    reward: { pp: 55 }
  },
  {
    id: "daily_pool_deposit",
    period: "daily",
    category: "economy",
    metric: "pool_deposit",
    target: 50,
    icon: "🏦",
    titleKey: "mis.item.daily_pool_deposit.title",
    descKey: "mis.item.daily_pool_deposit.desc",
    reward: { pp: 50 }
  },

  // Career progressive missions (one-time milestones) — Pool Points (PP) rewards only
  {
    id: "career_dungeon_kills_25",
    period: "career",
    category: "combat",
    metric: "dungeon_kills",
    target: 25,
    icon: "💀",
    titleKey: "mis.item.career_dungeon_kills_25.title",
    descKey: "mis.item.career_dungeon_kills_25.desc",
    reward: { pp: 160 }
  },
  {
    id: "career_dungeon_floors_5",
    period: "career",
    category: "combat",
    metric: "dungeon_floors",
    target: 5,
    icon: "🧭",
    titleKey: "mis.item.career_dungeon_floors_5.title",
    descKey: "mis.item.career_dungeon_floors_5.desc",
    reward: { pp: 180 }
  },
  {
    id: "career_dungeon_puzzles_2",
    period: "career",
    category: "combat",
    metric: "dungeon_puzzles",
    target: 2,
    icon: "🪨",
    titleKey: "mis.item.career_dungeon_puzzles_2.title",
    descKey: "mis.item.career_dungeon_puzzles_2.desc",
    reward: { pp: 220 }
  },
  {
    id: "career_farm_harvest_30",
    period: "career",
    category: "farming",
    metric: "farm_harvest",
    target: 30,
    icon: "🌱",
    titleKey: "mis.item.career_farm_harvest_30.title",
    descKey: "mis.item.career_farm_harvest_30.desc",
    reward: { pp: 140 }
  },
  {
    id: "career_friends_1",
    period: "career",
    category: "social",
    metric: "friends_count",
    target: 1,
    icon: "🤝",
    titleKey: "mis.item.career_friends_1.title",
    descKey: "mis.item.career_friends_1.desc",
    reward: { pp: 100 }
  },
  {
    id: "career_party_1",
    period: "career",
    category: "social",
    metric: "party_join",
    target: 1,
    icon: "🛡️",
    titleKey: "mis.item.career_party_1.title",
    descKey: "mis.item.career_party_1.desc",
    reward: { pp: 125 }
  },
  {
    id: "career_guild_1",
    period: "career",
    category: "social",
    metric: "guild_join",
    target: 1,
    icon: "🏰",
    titleKey: "mis.item.career_guild_1.title",
    descKey: "mis.item.career_guild_1.desc",
    reward: { pp: 175 }
  },
  {
    id: "career_referrals_1",
    period: "career",
    category: "referral",
    metric: "referrals_count",
    target: 1,
    icon: "📣",
    titleKey: "mis.item.career_referrals_1.title",
    descKey: "mis.item.career_referrals_1.desc",
    reward: { pp: 250 }
  },
  {
    id: "career_referrals_3",
    period: "career",
    category: "referral",
    metric: "referrals_count",
    target: 3,
    icon: "👑",
    titleKey: "mis.item.career_referrals_3.title",
    descKey: "mis.item.career_referrals_3.desc",
    reward: { pp: 750 }
  }
];

export function getMissionById(id) {
  return MISSION_CATALOG.find((m) => m.id === id) || null;
}
