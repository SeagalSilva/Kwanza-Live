import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMapConfig, LAND_META } from "../js/world/map.js";
import { LAND_PRICE_BRONZE_EQUIV, LAND_PRICE_GOLD } from "../js/data/lands.js";
import { TOOLS } from "../js/data/tools.js";
import { applyServerMarketIfChanged, resetLastMarketUpdatedAt } from "../js/data/marketSync.js";

const by = (id) => LAND_META.find((l) => l.id === id);
// Same formula as js/systems/lands.js landPriceBronze (it imports firebase, so it is restated here).
const landPriceBronze = (meta) =>
  Math.max(1, Math.round(((meta?.priceGold || LAND_PRICE_GOLD) / LAND_PRICE_GOLD) * LAND_PRICE_BRONZE_EQUIV));

test("admin price-only edit reprices without moving the land", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L3: { priceGold: 25 } } }, []);
  assert.equal(by("L3").priceGold, 25);
  assert.equal(by("L3").price, 25);
  assert.equal(by("L3").x0, 40);
  assert.equal(by("L3").y0, 24);
});

test("moving a land keeps its admin price", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L3: { x0: 40, y0: 30, priceGold: 25 } } }, []);
  assert.equal(by("L3").priceGold, 25);
  assert.equal(by("L3").y0, 30);
});

test("custom land price comes from the override", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L20: { x0: 20, y0: 20, priceGold: 77 } } },
    [{ id: "L20", x0: 20, y0: 20, priceGold: 77 }]);
  assert.equal(by("L20").priceGold, 77);
});

test("default land price is unchanged in bronze", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: {} }, []);
  assert.equal(landPriceBronze(by("L1")), LAND_PRICE_BRONZE_EQUIV);
});

test("bronze price scales with the admin gold price", () => {
  assert.equal(landPriceBronze({ priceGold: 20 }), LAND_PRICE_BRONZE_EQUIV * 2);
});

test("applyServerMarketIfChanged keeps Admin Blacksmith prices stable against unhydrated updatedAt=0 or older responses", () => {
  const prevBuy = TOOLS.tool_sword_improvised_iron.buyBronze;
  const prevRepair = TOOLS.tool_sword_improvised_iron.repairFeeBronze;
  try {
    resetLastMarketUpdatedAt();
    // 1. Admin saves updated prices at timestamp 5000
    const appliedAdmin = applyServerMarketIfChanged(null, 5000, null, {
      tools: {
        tool_sword_improvised_iron: { buyBronze: 333, craftFeeBronze: 15, repairFeeBronze: 77 }
      }
    });
    assert.equal(appliedAdmin, true);
    assert.equal(TOOLS.tool_sword_improvised_iron.buyBronze, 333);
    assert.equal(TOOLS.tool_sword_improvised_iron.repairFeeBronze, 77);

    // 2. Unhydrated server poll (updatedAt: 0) arrives with default 200/25 -> MUST be ignored
    const appliedZero = applyServerMarketIfChanged(null, 0, null, {
      tools: {
        tool_sword_improvised_iron: { buyBronze: 200, craftFeeBronze: 15, repairFeeBronze: 25 }
      }
    });
    assert.equal(appliedZero, false);
    assert.equal(TOOLS.tool_sword_improvised_iron.buyBronze, 333);
    assert.equal(TOOLS.tool_sword_improvised_iron.repairFeeBronze, 77);

    // 3. Stale timestamp (4000 < 5000) arrives -> MUST be ignored
    const appliedStale = applyServerMarketIfChanged(null, 4000, null, {
      tools: {
        tool_sword_improvised_iron: { buyBronze: 199, craftFeeBronze: 15, repairFeeBronze: 19 }
      }
    });
    assert.equal(appliedStale, false);
    assert.equal(TOOLS.tool_sword_improvised_iron.buyBronze, 333);
    assert.equal(TOOLS.tool_sword_improvised_iron.repairFeeBronze, 77);

    // 4. Newer Admin edit (6000 > 5000) arrives -> MUST apply cleanly
    const appliedNewer = applyServerMarketIfChanged(null, 6000, null, {
      tools: {
        tool_sword_improvised_iron: { buyBronze: 410, craftFeeBronze: 18, repairFeeBronze: 88 }
      }
    });
    assert.equal(appliedNewer, true);
    assert.equal(TOOLS.tool_sword_improvised_iron.buyBronze, 410);
    assert.equal(TOOLS.tool_sword_improvised_iron.repairFeeBronze, 88);
  } finally {
    resetLastMarketUpdatedAt();
    applyServerMarketIfChanged(null, 1, null, {
      tools: {
        tool_sword_improvised_iron: { buyBronze: prevBuy, repairFeeBronze: prevRepair }
      }
    });
    resetLastMarketUpdatedAt();
  }
});
