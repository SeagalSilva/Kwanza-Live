import { test } from "node:test";
import assert from "node:assert/strict";
import { CROPS, CROP_IDS, MAX_CROP_PHASES, getCropPhase, evaluateCropState } from "../js/data/crops.js";
import { drawCropVisual } from "../js/world/cropVisuals.js";

function createMockCtx() {
  const calls = [];
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    translate: () => calls.push("translate"),
    rotate: () => calls.push("rotate"),
    scale: () => calls.push("scale"),
    beginPath: () => calls.push("beginPath"),
    closePath: () => calls.push("closePath"),
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    ellipse: () => calls.push("ellipse"),
    arc: () => calls.push("arc"),
    rect: () => {},
    fillRect: () => calls.push("fillRect"),
    strokeRect: () => calls.push("strokeRect"),
    fill: () => calls.push("fill"),
    stroke: () => calls.push("stroke")
  };
}

test("all crops configure up to 5 growth phases and getCropPhase maps progress cleanly across phases 1..5", () => {
  assert.equal(MAX_CROP_PHASES, 5);
  for (const id of CROP_IDS) {
    assert.equal(CROPS[id].phases, 5, `${id} should support 5 phases`);

    assert.equal(getCropPhase(id, 0.0, "growing").phase, 1);
    assert.equal(getCropPhase(id, 0.24, "growing").phase, 1);
    assert.equal(getCropPhase(id, 0.25, "growing").phase, 2);
    assert.equal(getCropPhase(id, 0.49, "growing").phase, 2);
    assert.equal(getCropPhase(id, 0.50, "growing").phase, 3);
    assert.equal(getCropPhase(id, 0.74, "growing").phase, 3);
    assert.equal(getCropPhase(id, 0.75, "growing").phase, 4);
    assert.equal(getCropPhase(id, 0.99, "growing").phase, 4);
    assert.equal(getCropPhase(id, 1.0, "ripe").phase, 5);
    assert.equal(getCropPhase(id, 1.0, "withered").phase, 0);
  }
});

test("evaluateCropState exposes current phase and maxPhases across lifecycle stages", () => {
  const growMs = CROPS.corn.grow * 1000;
  const nowMs = Date.now();

  const empty = evaluateCropState(null, nowMs);
  assert.equal(empty.stage, "empty");
  assert.equal(empty.phase, 0);

  const p1 = evaluateCropState({ crop: "corn", at: nowMs - growMs * 0.1, ttl: growMs + 60000 }, nowMs);
  assert.equal(p1.stage, "growing");
  assert.equal(p1.phase, 1);
  assert.equal(p1.maxPhases, 5);

  const p3 = evaluateCropState({ crop: "corn", at: nowMs - growMs * 0.6, ttl: growMs + 60000 }, nowMs);
  assert.equal(p3.stage, "growing");
  assert.equal(p3.phase, 3);

  const ripe = evaluateCropState({ crop: "corn", at: nowMs - growMs - 1000, ttl: growMs + 60000 }, nowMs);
  assert.equal(ripe.stage, "ripe");
  assert.equal(ripe.phase, 5);

  const withered = evaluateCropState({ crop: "corn", at: nowMs - growMs - 70000, ttl: growMs + 60000 }, nowMs);
  assert.equal(withered.stage, "withered");
  assert.equal(withered.phase, 0);
});

test("drawCropVisual renders all 6 crops across phases 1..5 and withered state cleanly", () => {
  for (const cropId of CROP_IDS) {
    for (let phase = 1; phase <= 5; phase++) {
      const ctx = createMockCtx();
      const stage = phase === 5 ? "ripe" : "growing";
      drawCropVisual(ctx, {
        tx: 12,
        ty: 12,
        tile: { crop: cropId, by: "u1", byName: "Farmer" },
        state: {
          stage,
          phase,
          maxPhases: 5,
          progress: phase === 5 ? 1 : (phase - 0.5) / 4,
          phaseProgress: 0.05
        },
        scope: "public",
        time: 4.2,
        isMine: true
      });
      assert.ok(ctx.calls.includes("rotate"), `${cropId} phase ${phase} should apply wind sway rotation`);
      assert.ok(ctx.calls.includes("scale"), `${cropId} phase ${phase} should apply pulse/pop scale`);
      assert.ok(ctx.calls.includes("fill"), `${cropId} phase ${phase} should render botanical fills`);
    }

    const witheredCtx = createMockCtx();
    drawCropVisual(witheredCtx, {
      tx: 13,
      ty: 12,
      tile: { crop: cropId, by: "u1", byName: "Farmer" },
      state: { stage: "withered", phase: 0, maxPhases: 5, progress: 1, phaseProgress: 0 },
      scope: "public",
      time: 4.2,
      isMine: false
    });
    assert.ok(witheredCtx.calls.includes("stroke"));
  }
});
