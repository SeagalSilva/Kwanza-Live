// Pure market config timestamp guard shared between client systems and Node tests.
import { emit } from "../bus.js";
import { applyMarketConfig } from "./crops.js";
import { applyAnimalMarketConfig } from "./animals.js";
import { applyBlacksmithConfig } from "./tools.js";

let lastMarketUpdatedAt = 0;

export function getLastMarketUpdatedAt() {
  return lastMarketUpdatedAt;
}

export function resetLastMarketUpdatedAt() {
  lastMarketUpdatedAt = 0;
}

export function applyServerMarketIfChanged(crops, updatedAt = 0, animals = null, blacksmith = null) {
  const hasCrops = crops && typeof crops === "object";
  const hasAnimals = animals && typeof animals === "object";
  const hasBlacksmith = blacksmith && typeof blacksmith === "object";
  if (!hasCrops && !hasAnimals && !hasBlacksmith) return false;
  const incomingTs = Number(updatedAt) || 0;
  // Never let an unhydrated/cold server response (updatedAt: 0) or older timestamp
  // overwrite Admin-configured prices once a timestamped config has been applied.
  if (lastMarketUpdatedAt > 0 && incomingTs < lastMarketUpdatedAt) {
    return false;
  }
  if (incomingTs > lastMarketUpdatedAt) {
    lastMarketUpdatedAt = incomingTs;
  }
  const cropsChanged = hasCrops ? applyMarketConfig(crops) : false;
  const animalsChanged = hasAnimals ? applyAnimalMarketConfig(animals) : false;
  const blacksmithChanged = hasBlacksmith ? applyBlacksmithConfig(blacksmith) : false;
  if (cropsChanged || animalsChanged || blacksmithChanged) {
    emit("marketConfig");
    return true;
  }
  return false;
}
