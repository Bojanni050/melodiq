import { describe, expect, it } from "vitest";
import {
  HELIX3D_CAMERA_PADDING,
  HELIX3D_CATEGORY_GAP,
  HELIX3D_LABEL_ROW_PX,
  HELIX3D_ROW_HEIGHT,
  HELIX3D_STAGE_MAX,
  HELIX3D_UNWOUND_ANGLE,
  beadAngle,
  beadPosition,
  buildHelix3dLayout,
  fitCameraDistance,
  helix3dStageHeight,
  lerpAngle,
  shortestAngleDelta,
  unwindEase,
} from "../dna/helix3d";
import { categoryGapIndices, type HelixTraitInput } from "../dna/helix";

function trait(key: string, category = "sound"): HelixTraitInput {
  return {
    key,
    category,
    label: key,
    display: key,
    confidence: 0.8,
  };
}

describe("buildHelix3dLayout", () => {
  it("centres the stack on zero", () => {
    const layout = buildHelix3dLayout([trait("a"), trait("b"), trait("c")]);
    expect(layout.height).toBeCloseTo(HELIX3D_ROW_HEIGHT * 2);
    expect(layout.nodes[0].y).toBeCloseTo(-layout.height / 2);
    expect(layout.nodes[1].y).toBeCloseTo(0);
    expect(layout.nodes[2].y).toBeCloseTo(layout.height / 2);
  });

  it("leaves a gap where the category changes", () => {
    const layout = buildHelix3dLayout([
      trait("a", "sound"),
      trait("b", "sound"),
      trait("c", "voice"),
    ]);
    expect(layout.nodes[1].y - layout.nodes[0].y).toBeCloseTo(HELIX3D_ROW_HEIGHT);
    expect(layout.nodes[2].y - layout.nodes[1].y).toBeCloseTo(
      HELIX3D_ROW_HEIGHT + HELIX3D_CATEGORY_GAP
    );
  });

  it("twists every rung one phase step further", () => {
    const layout = buildHelix3dLayout([trait("a"), trait("b")]);
    expect(layout.nodes[1].angle - layout.nodes[0].angle).toBeCloseTo(0.62);
  });

  it("returns an empty layout without traits", () => {
    const layout = buildHelix3dLayout([]);
    expect(layout.nodes).toEqual([]);
    expect(layout.height).toBe(0);
  });
});

describe("unwind", () => {
  it("takes the short way round", () => {
    // 350° to 10° is 20° forward, not 340° back.
    expect(shortestAngleDelta((350 * Math.PI) / 180, (10 * Math.PI) / 180)).toBeCloseTo(
      (20 * Math.PI) / 180
    );
    expect(lerpAngle(0, Math.PI * 1.9, 1)).toBeCloseTo(-Math.PI * 0.1);
  });

  it("walks from the wound angle to the same side for every row", () => {
    const layout = buildHelix3dLayout([trait("a"), trait("b"), trait("c")]);
    for (const node of layout.nodes) {
      const wound = beadAngle(node, 0, 0);
      const unwound = beadAngle(node, 0, 1);
      expect(wound).toBeCloseTo(node.angle);
      // Right-hand bead on the same line, whichever way it had to turn.
      expect(Math.sin(unwound)).toBeCloseTo(1);
      expect(Math.cos(unwound)).toBeCloseTo(0, 6);
      // And the opposite bead ends up on the left.
      const other = beadPosition(unwound + Math.PI, 1, 0);
      expect(other.x).toBeCloseTo(-1);
      expect(other.z).toBeCloseTo(0, 6);
    }
  });

  it("turns the spin off while unwinding", () => {
    const [node] = buildHelix3dLayout([trait("a")]).nodes;
    // The rendered spin is folded in by the caller; at unwind 1 the target wins.
    expect(beadAngle(node, 1.3, 1)).toBeCloseTo(HELIX3D_UNWOUND_ANGLE);
    // Halfway the row sits halfway between its spun position and the ladder.
    const half = beadAngle(node, 0, 0.5);
    expect(half).toBeCloseTo(HELIX3D_UNWOUND_ANGLE / 2, 6);
  });

  it("eases in and out, and clamps", () => {
    expect(unwindEase(0)).toBe(0);
    expect(unwindEase(0.5)).toBeCloseTo(0.5);
    expect(unwindEase(1)).toBe(1);
    expect(unwindEase(-1)).toBe(0);
    expect(unwindEase(2)).toBe(1);
    expect(unwindEase(0.25)).toBeLessThan(0.25);
  });
});

describe("camera fit", () => {
  it("moves back as the helix grows", () => {
    expect(fitCameraDistance(8)).toBeGreaterThan(fitCameraDistance(4));
  });

  it("keeps a tiny profile from putting the camera inside the helix", () => {
    expect(fitCameraDistance(0)).toBeGreaterThan(1);
  });
});

describe("helix3dStageHeight", () => {
  it("grows with the row count and stays within bounds", () => {
    expect(helix3dStageHeight(20, 2)).toBeGreaterThan(helix3dStageHeight(12, 0));
    expect(helix3dStageHeight(0, 0)).toBe(360);
    expect(helix3dStageHeight(200, 20)).toBe(HELIX3D_STAGE_MAX);
  });

  it("leaves every row a full label slot on screen", () => {
    // The ladder covers stage / padding, so the projected row height is what
    // decides whether a pill fits. A squeezed ladder is what made the label
    // column drift away from its rungs.
    for (const traitCount of [12, 24, 40, 60]) {
      const traits = Array.from({ length: traitCount }, (_, index) =>
        trait(`t${index}`, index < traitCount / 2 ? "sound" : "voice")
      );
      const gaps = categoryGapIndices(traits);
      const layout = buildHelix3dLayout(traits, gaps);
      const stageHeight = helix3dStageHeight(traits.length, gaps.length);
      const pxPerUnit = stageHeight / HELIX3D_CAMERA_PADDING / layout.height;
      expect(pxPerUnit * HELIX3D_ROW_HEIGHT).toBeGreaterThanOrEqual(HELIX3D_LABEL_ROW_PX - 1);
    }
  });
});
