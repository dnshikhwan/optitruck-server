// =============================================================================
// Bottom-Left-Fill (BLF) for 3D Bin Packing — paper-faithful
//
// Reference: Karabulut, K. & İnceoğlu, M.M. (2004)
//   "A Hybrid Genetic Algorithm for Packing in 3D with Deepest Bottom Left
//    with Fill Method." ADVIS 2004, LNCS 3261, pp. 441-450.
//
// Lineage:
//   - Baker, Coffman & Rivest (1980) — 2D Bottom-Left placement
//   - Hopper (2000) — 2D Bottom-Left-Fill (added the slide refinement)
//   - Karabulut & İnceoğlu (2004) — 3D Deepest-Bottom-Left-Fill
//
// ALGORITHM (paper Algorithm 1, DBLF):
//   Sort items by volume descending
//   Initialize: one empty space = entire truck
//   For each item:
//     Sort empty spaces by DBL order (z asc, y asc, x asc)
//     For each empty space in order:
//       If item fits in space (w ≤ space.w, h ≤ space.h, d ≤ space.d):
//         Place item at space's DBL corner
//         Apply slide refinement (z → y → x, iterate until stable)
//         Check 75% support at final slid position
//         If passes: commit, update empty spaces, move to next item
//     If no space fits: item is unplaced
//
// EMPTY-VOLUME REPRESENTATION:
//   The bin state is maintained as a list of maximal empty rectangular
//   spaces (EmptySpace). When an item is placed, all overlapping empty
//   spaces are split into up to 6 sub-spaces along the item's six faces.
//   Dominated spaces (fully contained within another space) are pruned
//   after each split to keep the list compact.
//
//   This is the representation described in Karabulut & İnceoğlu (2004),
//   replacing the prior corner-point approach from de Castro Silva (2003).
//
// ADAPTATIONS (not in paper, documented in thesis Chapter 3):
//   1. LIFO sort: items sorted by stopIndex DESC first, then volume DESC
//      within the same stop. Ensures last-delivery items are placed deepest.
//   2. Support check: 75% base support threshold applied at the final
//      slid position. The paper has no support constraint.
//   3. No rotation: paper §5 explicitly states boxes are not rotated.
//
// NOTE ON BENCHMARKS:
//   Switching from corner points to empty volumes may change OR-Library
//   results. Re-run benchmarks (scripts/benchmark.ts) after this update.
// =============================================================================

import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
import { isSufficientlySupported } from './utils/support.util';

// ----- Internal types --------------------------------------------------------

// One maximal empty rectangular space in the bin.
// Origin is the DBL (Deepest-Bottom-Left) corner of the space.
interface EmptySpace {
  x: number; // left boundary
  y: number; // bottom boundary
  z: number; // front boundary (smallest z = deepest into truck)
  w: number; // extent along x-axis (width)
  h: number; // extent along y-axis (height)
  d: number; // extent along z-axis (depth)
}

interface PackUnit {
  source: ShipmentItems;
  width_cm: number;
  height_cm: number;
  length_cm: number;
  weight_kg: number;
  stopIndex: number;
}

interface PlacedUnit {
  source: ShipmentItems;
  x_coordinate: number;
  y_coordinate: number;
  z_coordinate: number;
  width_cm: number;
  height_cm: number;
  length_cm: number;
  weight_kg: number;
}

const EPS = 1e-6;
const SLIDE_STEP_CM = 1.0;

// ----- Geometry primitives ---------------------------------------------------

function volume(u: { width_cm: number; height_cm: number; length_cm: number }) {
  return u.width_cm * u.height_cm * u.length_cm;
}

function fitsInTruck(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  truckW: number,
  truckH: number,
  truckL: number,
): boolean {
  return (
    x >= -EPS &&
    y >= -EPS &&
    z >= -EPS &&
    x + w <= truckW + EPS &&
    y + h <= truckH + EPS &&
    z + d <= truckL + EPS
  );
}

// Strict 3D AABB overlap (touching faces = no overlap).
function collidesWith(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  placed: PlacedUnit[],
): boolean {
  for (const p of placed) {
    const xOverlap =
      x + w > p.x_coordinate + EPS && x < p.x_coordinate + p.width_cm - EPS;
    const yOverlap =
      y + h > p.y_coordinate + EPS && y < p.y_coordinate + p.height_cm - EPS;
    const zOverlap =
      z + d > p.z_coordinate + EPS && z < p.z_coordinate + p.length_cm - EPS;
    if (xOverlap && yOverlap && zOverlap) return true;
  }
  return false;
}

// ----- Slide refinement ------------------------------------------------------
//
// Paper Section 3: move object to the deepest available position (smallest z),
// then as far as possible to the bottom (smallest y), then as far left
// (smallest x). Iterate all three axes until no axis can be moved further,
// because reducing one axis can reopen movement along another.
//
// Step size: 1 cm — pragmatic trade-off between precision and runtime.
// The paper does not specify a step size.
function slideDBL(
  startX: number,
  startY: number,
  startZ: number,
  w: number,
  h: number,
  d: number,
  placed: PlacedUnit[],
  truckW: number,
  truckH: number,
  truckL: number,
): { x: number; y: number; z: number } {
  let x = startX,
    y = startY,
    z = startZ;
  let moved = true;

  while (moved) {
    moved = false;

    // Slide toward smaller z (deepest)
    while (z - SLIDE_STEP_CM >= -EPS) {
      const nz = z - SLIDE_STEP_CM;
      if (
        fitsInTruck(x, y, nz, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(x, y, nz, w, h, d, placed)
      ) {
        z = nz;
        moved = true;
      } else break;
    }

    // Slide toward smaller y (bottom)
    while (y - SLIDE_STEP_CM >= -EPS) {
      const ny = y - SLIDE_STEP_CM;
      if (
        fitsInTruck(x, ny, z, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(x, ny, z, w, h, d, placed)
      ) {
        y = ny;
        moved = true;
      } else break;
    }

    // Slide toward smaller x (left)
    while (x - SLIDE_STEP_CM >= -EPS) {
      const nx = x - SLIDE_STEP_CM;
      if (
        fitsInTruck(nx, y, z, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(nx, y, z, w, h, d, placed)
      ) {
        x = nx;
        moved = true;
      } else break;
    }
  }

  // Snap float dust to zero
  if (Math.abs(x) < EPS) x = 0;
  if (Math.abs(y) < EPS) y = 0;
  if (Math.abs(z) < EPS) z = 0;

  return { x, y, z };
}

// ----- DBL comparator for empty spaces ---------------------------------------
//
// Sort by z ascending (deepest first), then y ascending (bottom first),
// then x ascending (left first). This ensures the algorithm always tries
// the most deep-bottom-left available space first.
function dblCompare(a: EmptySpace, b: EmptySpace): number {
  if (Math.abs(a.z - b.z) > EPS) return a.z - b.z;
  if (Math.abs(a.y - b.y) > EPS) return a.y - b.y;
  return a.x - b.x;
}

// ----- Empty space management ------------------------------------------------

// True if the placed item's volume strictly overlaps with the space.
function overlapsSpace(
  px: number,
  py: number,
  pz: number,
  pw: number,
  ph: number,
  pd: number,
  s: EmptySpace,
): boolean {
  return (
    px + pw > s.x + EPS &&
    px < s.x + s.w - EPS &&
    py + ph > s.y + EPS &&
    py < s.y + s.h - EPS &&
    pz + pd > s.z + EPS &&
    pz < s.z + s.d - EPS
  );
}

// After placing an item at (px, py, pz) with dims (pw, ph, pd):
//   1. For each empty space that overlaps the item, split it into up to 6
//      axis-aligned sub-spaces along the item's six faces.
//   2. Non-overlapping spaces are kept intact.
//   3. Dominated spaces (fully contained within another space) are pruned.
//
// The 6-split strategy produces overlapping sub-spaces by design — this
// is intentional in the maximal empty space representation, as overlapping
// regions represent different packing possibilities along each axis.
function updateEmptySpaces(
  spaces: EmptySpace[],
  px: number,
  py: number,
  pz: number,
  pw: number,
  ph: number,
  pd: number,
): EmptySpace[] {
  const next: EmptySpace[] = [];

  for (const s of spaces) {
    if (!overlapsSpace(px, py, pz, pw, ph, pd, s)) {
      // No overlap — space is untouched
      next.push(s);
      continue;
    }

    // Space overlaps with placed item — generate sub-spaces on each side.
    // Only add sub-spaces with positive volume in all dimensions.

    // Left of item (x-axis)
    if (px - s.x > EPS)
      next.push({ x: s.x, y: s.y, z: s.z, w: px - s.x, h: s.h, d: s.d });

    // Right of item (x-axis)
    if (s.x + s.w - (px + pw) > EPS)
      next.push({
        x: px + pw,
        y: s.y,
        z: s.z,
        w: s.x + s.w - (px + pw),
        h: s.h,
        d: s.d,
      });

    // Below item (y-axis)
    if (py - s.y > EPS)
      next.push({ x: s.x, y: s.y, z: s.z, w: s.w, h: py - s.y, d: s.d });

    // Above item (y-axis)
    if (s.y + s.h - (py + ph) > EPS)
      next.push({
        x: s.x,
        y: py + ph,
        z: s.z,
        w: s.w,
        h: s.y + s.h - (py + ph),
        d: s.d,
      });

    // In front of item (z-axis, smaller z = closer to door)
    if (pz - s.z > EPS)
      next.push({ x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, d: pz - s.z });

    // Behind item (z-axis, larger z = deeper into truck)
    if (s.z + s.d - (pz + pd) > EPS)
      next.push({
        x: s.x,
        y: s.y,
        z: pz + pd,
        w: s.w,
        h: s.h,
        d: s.z + s.d - (pz + pd),
      });
  }

  return removeDominated(next);
}

// Remove dominated spaces.
// Space A is dominated by space B if B fully contains A (B's bounds are a
// superset of A's bounds) and B is strictly larger in at least one dimension.
// A dominated space is redundant: any item that fits in A also fits in B,
// and B's DBL corner is at least as good.
function removeDominated(spaces: EmptySpace[]): EmptySpace[] {
  return spaces.filter((a, i) => {
    for (let j = 0; j < spaces.length; j++) {
      if (i === j) continue;
      const b = spaces[j];

      // Check if b fully contains a
      const bContainsA =
        b.x <= a.x + EPS &&
        b.y <= a.y + EPS &&
        b.z <= a.z + EPS &&
        b.x + b.w >= a.x + a.w - EPS &&
        b.y + b.h >= a.y + a.h - EPS &&
        b.z + b.d >= a.z + a.d - EPS;

      if (!bContainsA) continue;

      // b contains a — remove a only if b is strictly larger (not identical)
      const bIsStrictlyLarger =
        b.x < a.x - EPS ||
        b.y < a.y - EPS ||
        b.z < a.z - EPS ||
        b.x + b.w > a.x + a.w + EPS ||
        b.y + b.h > a.y + a.h + EPS ||
        b.z + b.d > a.z + a.d + EPS;

      if (bIsStrictlyLarger) return false; // a is dominated, discard
    }
    return true;
  });
}

// ----- Main entry point -------------------------------------------------------

export function bottomLeftFill(items: ShipmentItems[], truck: Truck) {
  const truckW = Number(truck.width_cm);
  const truckH = Number(truck.height_cm);
  const truckL = Number(truck.length_cm);
  const truckVolume = truckW * truckH * truckL;

  const units: PackUnit[] = items.map((it) => ({
    source: it,
    width_cm: Number(it.width_cm),
    height_cm: Number(it.height_cm),
    length_cm: Number(it.length_cm),
    weight_kg: Number(it.weight_kg ?? 0),
    stopIndex: (it as any).stopIndex ?? 0,
  }));

  // ADAPTATION 1 — LIFO sort.
  // Paper sorts by volume only. We sort by stopIndex DESC first so that
  // items for later delivery stops are placed first (into the deeper part
  // of the truck), then by volume DESC within the same stop.
  units.sort((a, b) => {
    const stopDiff = b.stopIndex - a.stopIndex;
    if (stopDiff !== 0) return stopDiff;
    return volume(b) - volume(a);
  });

  if (units.length === 0) {
    return {
      placedItems: [],
      unplacedItems: [],
      usedVolumePercent: 0,
      wastedVolumePercent: 100,
    };
  }

  // Initialize with one empty space: the entire truck.
  // The truck's DBL corner is at origin (0, 0, 0).
  let emptySpaces: EmptySpace[] = [
    { x: 0, y: 0, z: 0, w: truckW, h: truckH, d: truckL },
  ];

  const placed: PlacedUnit[] = [];
  const unplaced: PackUnit[] = [];

  for (const u of units) {
    // Sort spaces by DBL order before each item placement.
    // The algorithm always tries the deepest-bottom-left space first.
    emptySpaces.sort(dblCompare);

    let committed = false;

    for (const space of emptySpaces) {
      // Check if item fits in this empty space.
      // No rotation — paper §5 explicitly prohibits rotation.
      if (
        u.width_cm > space.w + EPS ||
        u.height_cm > space.h + EPS ||
        u.length_cm > space.d + EPS
      ) {
        continue;
      }

      // Place item at the DBL corner of the space (space.x, space.y, space.z),
      // then apply slide refinement to settle it into its final position.
      // Sliding operates across the entire bin (not just within this space),
      // so the final position may be outside the originating space's bounds.
      const slid = slideDBL(
        space.x,
        space.y,
        space.z,
        u.width_cm,
        u.height_cm,
        u.length_cm,
        placed,
        truckW,
        truckH,
        truckL,
      );

      // ADAPTATION 2 — Support check at the final slid position.
      // At least 75% of the item's base area must rest on the truck floor
      // or on top faces of already-placed items.
      if (
        !isSufficientlySupported(
          slid.x,
          slid.y,
          slid.z,
          u.width_cm,
          u.length_cm, // depth axis — z in truck convention
          placed,
        )
      ) {
        continue; // try next space
      }

      // Commit placement.
      const placedUnit: PlacedUnit = {
        source: u.source,
        x_coordinate: slid.x,
        y_coordinate: slid.y,
        z_coordinate: slid.z,
        width_cm: u.width_cm,
        height_cm: u.height_cm,
        length_cm: u.length_cm,
        weight_kg: u.weight_kg,
      };
      placed.push(placedUnit);

      // Update empty spaces based on the item's final position.
      // Uses the slid position (not the space origin) because sliding
      // may have moved the item outside the originating space.
      emptySpaces = updateEmptySpaces(
        emptySpaces,
        slid.x,
        slid.y,
        slid.z,
        u.width_cm,
        u.height_cm,
        u.length_cm,
      );

      committed = true;
      break; // move to the next item
    }

    if (!committed) {
      unplaced.push(u);
    }
  }

  const usedVolume = placed.reduce(
    (s, p) => s + p.width_cm * p.height_cm * p.length_cm,
    0,
  );
  const usedVolumePercent = (usedVolume / truckVolume) * 100;

  return {
    placedItems: placed.map((p) => ({
      item: p.source,
      x_coordinate: p.x_coordinate,
      y_coordinate: p.y_coordinate,
      z_coordinate: p.z_coordinate,
      width_cm: p.width_cm,
      height_cm: p.height_cm,
      length_cm: p.length_cm,
    })),
    unplacedItems: unplaced.map((u) => ({ item: u.source })),
    usedVolumePercent,
    wastedVolumePercent: 100 - usedVolumePercent,
  };
}
