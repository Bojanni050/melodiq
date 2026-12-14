// Geometry for the 3D version of the Melody DNA helix.
//
// Same idea as `helix.ts`, but in world units instead of SVG pixels: the WebGL
// renderer owns the projection, so this file only decides where every rung sits
// on the cylinder and how the helix unfolds. Pure maths, no three.js import —
// the component loads three dynamically and feeds these numbers in, which keeps
// the shape testable and the 3D library out of the main bundle.
//
// The unwind is the one animation that changes the geometry: every rung rotates
// around the vertical axis until both beads sit on a flat left/right line. A
// short arc is used, otherwise rows near the back would swing the long way
// round and the ladder would look like it exploded.

import { categoryGapIndices, type HelixTraitInput } from "./helix";

/** Cylinder radius in world units. */
export const HELIX3D_RADIUS = 1.05;
/** Vertical distance between two rungs. */
export const HELIX3D_ROW_HEIGHT = 0.34;
/** Extra space where the category changes. */
export const HELIX3D_CATEGORY_GAP = 0.22;
/** Radians of twist per rung; matches the SVG helix (a turn every ten rows). */
export const HELIX3D_PHASE_STEP = 0.62;
/** Camera field of view, in degrees. */
export const HELIX3D_FOV = 34;
/** Where the right-hand bead ends up once the helix is unwound. */
export const HELIX3D_UNWOUND_ANGLE = Math.PI / 2;
/** Bead radius in world units. */
export const HELIX3D_BEAD_RADIUS = 0.135;
/** Tube radius of the strands and the rungs. */
export const HELIX3D_STRAND_RADIUS = 0.095;
export const HELIX3D_RUNG_RADIUS = 0.026;
/**
 * Breathing room around the stack in the camera fit: the helix covers
 * 1 / padding of the stage height. The stage height below depends on it, so the
 * renderer must fit with the same value.
 */
export const HELIX3D_CAMERA_PADDING = 1.26;
/** CSS pixels a label pill owns per row (26px pill plus slack for the nudges). */
export const HELIX3D_LABEL_ROW_PX = 32;
/** CSS pixels a category break adds, so the gap reads as a gap in the column. */
export const HELIX3D_CATEGORY_GAP_PX = 20;
export const HELIX3D_STAGE_MIN = 420;
/**
 * Beyond this the canvas would get silly tall; a profile that long compresses
 * the rows and lets the label column sort out the rest.
 */
export const HELIX3D_STAGE_MAX = 2600;

const TAU = Math.PI * 2;

export type Helix3dNode = {
  key: string;
  category: string;
  label: string;
  display: string;
  confidence: number;
  sourceCount?: number;
  verdict?: string | null;
  direction?: string | null;
  /** World Y, with the stack centred on zero. */
  y: number;
  /** Angle of the right-hand bead while the helix is wound. */
  angle: number;
};

export type Helix3dLayout = {
  nodes: Helix3dNode[];
  /** Distance between the first and the last rung, gaps included. */
  height: number;
  radius: number;
  rowHeight: number;
};

/**
 * Places every trait on its own row, with a gap where the category changes, and
 * centres the whole stack on y = 0 so the camera can simply look at the origin.
 */
export function buildHelix3dLayout(
  traits: HelixTraitInput[],
  gaps: number[] = categoryGapIndices(traits)
): Helix3dLayout {
  const gapBefore = new Set(gaps);

  const placed: Helix3dNode[] = [];
  let y = 0;
  traits.forEach((trait, index) => {
    if (index > 0) {
      y += HELIX3D_ROW_HEIGHT + (gapBefore.has(index) ? HELIX3D_CATEGORY_GAP : 0);
    }
    placed.push({
      key: trait.key,
      category: trait.category,
      label: trait.label,
      display: trait.display,
      confidence: trait.confidence,
      sourceCount: trait.sourceCount,
      verdict: trait.verdict,
      direction: trait.direction,
      y,
      angle: index * HELIX3D_PHASE_STEP,
    });
  });

  const height = placed.length > 0 ? placed[placed.length - 1].y : 0;
  const centre = height / 2;
  const nodes = placed.map((node) => ({ ...node, y: node.y - centre }));

  return { nodes, height, radius: HELIX3D_RADIUS, rowHeight: HELIX3D_ROW_HEIGHT };
}

/** Signed distance from `from` to `to` the short way round. */
export function shortestAngleDelta(from: number, to: number): number {
  let delta = (to - from) % TAU;
  if (delta > Math.PI) delta -= TAU;
  if (delta < -Math.PI) delta += TAU;
  return delta;
}

export function lerpAngle(from: number, to: number, t: number): number {
  return from + shortestAngleDelta(from, to) * t;
}

/** Ease-in-out used by the unwind: slow at both ends, decisive in the middle. */
export function unwindEase(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

/**
 * World angle of a bead. While wound the whole group spins, so `spin` is added
 * here as well; during the unwind the group stops and every row rotates to the
 * same angle, which is what turns the helix into a ladder.
 */
export function beadAngle(
  node: { angle: number },
  spin: number,
  unwind: number
): number {
  const base = node.angle + spin;
  if (unwind <= 0) return base;
  return lerpAngle(base, HELIX3D_UNWOUND_ANGLE, unwindEase(unwind));
}

export type Helix3dPoint = { x: number; y: number; z: number };

/** A point on the cylinder, at angle 0 pointing at the viewer. */
export function beadPosition(angle: number, radius: number, y: number): Helix3dPoint {
  return { x: radius * Math.sin(angle), y, z: radius * Math.cos(angle) };
}

/**
 * Camera distance that fits the whole helix on screen, with `padding` as the
 * breathing room around it (1 = exactly touching the top and bottom edges).
 */
export function fitCameraDistance(
  height: number,
  fovDeg: number = HELIX3D_FOV,
  padding = HELIX3D_CAMERA_PADDING
): number {
  const halfHeight = (Math.max(height, HELIX3D_ROW_HEIGHT) / 2) * padding;
  const halfFov = (fovDeg * Math.PI) / 360;
  // A one-trait profile would otherwise put the camera inside the cylinder and
  // render a screen-filling bead; keep it outside at all times.
  return Math.max(halfHeight / Math.tan(halfFov), HELIX3D_RADIUS * 3);
}

/**
 * Stage height in CSS pixels. Labels need a fixed slot per row or the pills
 * collide on a long profile, so the stage grows with the trait count instead of
 * squeezing everything into one viewport.
 *
 * The height is derived from that slot rather than guessed: the camera fits the
 * stack with HELIX3D_CAMERA_PADDING around it, so the ladder on screen covers
 * `stage / padding`. Asking for HELIX3D_LABEL_ROW_PX per row therefore means the
 * stage has to be `ladder * padding` tall, which is what keeps every rung level
 * with its pill while the helix is folded out.
 */
export function helix3dStageHeight(traitCount: number, gapCount: number): number {
  if (traitCount === 0) return 360;
  const ladderPx =
    Math.max(0, traitCount - 1) * HELIX3D_LABEL_ROW_PX +
    Math.max(0, gapCount) * HELIX3D_CATEGORY_GAP_PX;
  const stage = ladderPx * HELIX3D_CAMERA_PADDING;
  return Math.round(Math.min(HELIX3D_STAGE_MAX, Math.max(HELIX3D_STAGE_MIN, stage)));
}
