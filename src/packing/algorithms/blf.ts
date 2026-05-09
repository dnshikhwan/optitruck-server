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
// Paper's Alg. 1 (DBLF), in plain English:
//   For each box (pre-sorted):
//     For each empty position (in deepest-bottom-left sorted order):
//       Check that box fits at this position (size + no intersection)
//       If it fits:
//         Place the box, then SLIDE it iteratively toward DBL
//         Update the position list, prune unnecessary positions, re-sort
//         Move on to next box
//
// What we implement here is the **DBLF heuristic itself**, not the hybrid
// GA wrapper. The paper compares its hybrid GA against multiple sort-based
// heuristics (Tables 2-4 in the paper); "Heuristic: Sorted by Volume" is
// one of those baselines, and that's what we use as our feed order. The
// outer GA wrapper is left as future work.
//
// OptiTruck adaptation (single-truck, validators downstream):
//   - No rotation: paper §5 explicitly states "the boxes are not allowed to
//     rotate." We honor this. The Karabulut & İnceoğlu DBLF algorithm is a
//     no-rotation algorithm by specification, same as H1 (Martello et al.
//     2000). Two of OptiTruck's five algorithms therefore run without
//     rotation by paper specification, which is itself an algorithmic
//     property worth comparing — see Chapter 4 / Chapter 7 thesis discussion.
//   - No support / fragility / stackability / weight cap inside the
//     algorithm. The paper has none of these. Our worker runs validators
//     (validateLifo, validateSupport, validateFragility, validateCog)
//     on the result post-hoc and reports pass/fail flags — that's where
//     OptiTruck practical constraints live.
//   - No LIFO segmentation here. If/when needed in production, it should
//     live in a shared multi-stop orchestrator that wraps any algorithm,
//     not embedded in BLF specifically.
//
// Empty-region representation note:
//   Paper uses "empty volumes" (maximal empty 3D regions). We use corner
//   points (de Castro Silva 2003 representation). Functionally equivalent
//   for placement decisions, and consistent with our greedy-search
//   implementation.
// =============================================================================

import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
import { isSufficientlySupported } from './utils/support.util';

// ----- Internal types --------------------------------------------------------

interface CornerPoint {
  x_coordinate: number;
  y_coordinate: number;
  z_coordinate: number;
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

// Strict 3D AABB overlap (touching faces is fine).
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

// ----- Slide refinement (paper's "iterate box into DBL position") ------------
//
// Paper Sect. 3: "An object is moved to the deepest available position
// (smallest z value) in the layout, and then as far as possible to the
// bottom (smallest y value) and then as far as possible left (smallest
// x value)."
//
// Iteration matters: reducing y can sometimes open up a new chance to
// reduce z (and so on), so we loop until no axis can be moved further.
//
// Step granularity: paper doesn't specify. We use 1 cm steps — pragmatic
// trade-off between precision and runtime. A continuous slide (jump to
// next collision boundary) would be exact but more complex to implement.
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

    // Slide toward smaller z (deepest direction)
    while (z - SLIDE_STEP_CM >= -EPS) {
      const newZ = z - SLIDE_STEP_CM;
      if (
        fitsInTruck(x, y, newZ, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(x, y, newZ, w, h, d, placed)
      ) {
        z = newZ;
        moved = true;
      } else break;
    }

    // Slide toward smaller y (bottom)
    while (y - SLIDE_STEP_CM >= -EPS) {
      const newY = y - SLIDE_STEP_CM;
      if (
        fitsInTruck(x, newY, z, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(x, newY, z, w, h, d, placed)
      ) {
        y = newY;
        moved = true;
      } else break;
    }

    // Slide toward smaller x (left)
    while (x - SLIDE_STEP_CM >= -EPS) {
      const newX = x - SLIDE_STEP_CM;
      if (
        fitsInTruck(newX, y, z, w, h, d, truckW, truckH, truckL) &&
        !collidesWith(newX, y, z, w, h, d, placed)
      ) {
        x = newX;
        moved = true;
      } else break;
    }
  }

  // Snap to grid origin (clean up float dust from cm steps)
  if (Math.abs(x) < EPS) x = 0;
  if (Math.abs(y) < EPS) y = 0;
  if (Math.abs(z) < EPS) z = 0;

  return { x, y, z };
}

// ----- Corner mechanics ------------------------------------------------------
//
// After placing a unit at (x, y, z) with dims (w, h, d), three new corner
// points are generated:
//     (x + w, y, z)   — to the right
//     (x, y + h, z)   — on top
//     (x, y, z + d)   — behind
// "False corners" are pruned using the de Castro Silva 2003 rule: corner
// b is hidden by corner a if a and b share two coordinates and a's third
// axis value is strictly smaller (a sits "in front of" b along that axis,
// making b unreachable). This is the paper-correct filter from the 3D-BPP
// literature, identical to what greedy-search uses — keeps both algorithms
// architecturally consistent.
function updateCorners(
  newlyPlaced: PlacedUnit,
  existing: CornerPoint[],
): CornerPoint[] {
  const fresh: CornerPoint[] = [
    {
      x_coordinate: newlyPlaced.x_coordinate + newlyPlaced.width_cm,
      y_coordinate: newlyPlaced.y_coordinate,
      z_coordinate: newlyPlaced.z_coordinate,
    },
    {
      x_coordinate: newlyPlaced.x_coordinate,
      y_coordinate: newlyPlaced.y_coordinate + newlyPlaced.height_cm,
      z_coordinate: newlyPlaced.z_coordinate,
    },
    {
      x_coordinate: newlyPlaced.x_coordinate,
      y_coordinate: newlyPlaced.y_coordinate,
      z_coordinate: newlyPlaced.z_coordinate + newlyPlaced.length_cm,
    },
  ];
  const all = [...existing, ...fresh];
  return all.filter(
    (b) =>
      !all.some(
        (a) =>
          a !== b &&
          ((a.x_coordinate === b.x_coordinate &&
            a.y_coordinate === b.y_coordinate &&
            a.z_coordinate < b.z_coordinate) ||
            (a.x_coordinate === b.x_coordinate &&
              a.z_coordinate === b.z_coordinate &&
              a.y_coordinate < b.y_coordinate) ||
            (a.y_coordinate === b.y_coordinate &&
              a.z_coordinate === b.z_coordinate &&
              a.x_coordinate < b.x_coordinate)),
      ),
  );
}

// ----- DBL ordering ----------------------------------------------------------
//
// Paper Sect. 3 + Alg. 1 final step: "sort list of positions in deepest
// bottom left order" → smallest z first, then smallest y, then smallest x.
function dblCompare(a: CornerPoint, b: CornerPoint): number {
  if (a.z_coordinate !== b.z_coordinate) return a.z_coordinate - b.z_coordinate;
  if (a.y_coordinate !== b.y_coordinate) return a.y_coordinate - b.y_coordinate;
  return a.x_coordinate - b.x_coordinate;
}

// =============================================================================
// Main entry point
// =============================================================================
// =============================================================================
// Main entry point
// =============================================================================
//
// Karabulut & İnceoğlu 2004 §3, Algorithm 1. The algorithm packs into a
// single bin starting from an empty list of corners (just the truck origin).
//
// Multi-stop usage: the orchestrator wraps this with truck partitioning
// (each stop gets a sub-truck of allocated depth). From this function's
// perspective, every call is a single-stop run on an empty truck — no
// awareness of routing, stops, or LIFO. The algorithm stays paper-faithful.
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

  units.sort((a, b) => {
    const stopDiff = b.stopIndex - a.stopIndex; // last stop first
    if (stopDiff !== 0) return stopDiff;
    return volume(b) - volume(a); // volume within same stop
  });

  if (units.length === 0) {
    return {
      placedItems: [],
      unplacedItems: [],
      usedVolumePercent: 0,
      wastedVolumePercent: 100,
    };
  }

  let corners: CornerPoint[] = [
    { x_coordinate: 0, y_coordinate: 0, z_coordinate: 0 },
  ];

  const placed: PlacedUnit[] = [];
  const unplaced: PackUnit[] = [];

  for (const u of units) {
    corners.sort(dblCompare);

    // ← CHANGE: instead of committing to the first fitting corner and then
    //   sliding, we now slide speculatively for each fitting corner and only
    //   commit once the slid position passes the support check.
    //   `chosenCorner` is tracked separately so it can be removed from the
    //   corner list after committing (same as before, just deferred).
    let finalPlacement: { x: number; y: number; z: number } | null = null; // ← CHANGE
    let chosenCorner: CornerPoint | null = null; // ← CHANGE

    for (const c of corners) {
      // (a) bounds — unchanged
      if (
        !fitsInTruck(
          c.x_coordinate,
          c.y_coordinate,
          c.z_coordinate,
          u.width_cm,
          u.height_cm,
          u.length_cm,
          truckW,
          truckH,
          truckL,
        )
      )
        continue;

      // (b) collision — unchanged
      if (
        collidesWith(
          c.x_coordinate,
          c.y_coordinate,
          c.z_coordinate,
          u.width_cm,
          u.height_cm,
          u.length_cm,
          placed,
        )
      )
        continue;

      // (c) slide to final DBL position — moved inside the loop       // ← CHANGE
      const slid = slideDBL(
        // ← CHANGE
        c.x_coordinate, // ← CHANGE
        c.y_coordinate, // ← CHANGE
        c.z_coordinate, // ← CHANGE
        u.width_cm, // ← CHANGE
        u.height_cm, // ← CHANGE
        u.length_cm, // ← CHANGE
        placed, // ← CHANGE
        truckW, // ← CHANGE
        truckH, // ← CHANGE
        truckL, // ← CHANGE
      ); // ← CHANGE

      // (d) support at final slid position — not the corner           // ← ADD
      //   slid.y === 0 → floor → isSufficientlySupported returns 1.0  // ← ADD
      //   slid.y > 0   → rests on items below → check coverage        // ← ADD
      if (
        // ← ADD
        !isSufficientlySupported(
          // ← ADD
          slid.x, // ← ADD
          slid.y, // ← ADD
          slid.z, // ← ADD
          u.width_cm, // X                                           // ← ADD
          u.length_cm, // Z — depth axis in OptiTruck convention      // ← ADD
          placed, // ← ADD
        ) // ← ADD
      )
        // ← ADD
        continue; // try the next corner                               // ← ADD

      // This corner + slide produces a supported placement — commit   // ← CHANGE
      finalPlacement = slid; // ← CHANGE
      chosenCorner = c; // ← CHANGE
      break;
    }

    // ← CHANGE: use finalPlacement instead of the old chosenCorner coords
    if (!finalPlacement || !chosenCorner) {
      unplaced.push(u);
      continue;
    }

    const placedUnit: PlacedUnit = {
      source: u.source,
      x_coordinate: finalPlacement.x, // ← CHANGE
      y_coordinate: finalPlacement.y, // ← CHANGE
      z_coordinate: finalPlacement.z, // ← CHANGE
      width_cm: u.width_cm,
      height_cm: u.height_cm,
      length_cm: u.length_cm,
      weight_kg: u.weight_kg,
    };
    placed.push(placedUnit);
    corners = updateCorners(
      placedUnit,
      corners.filter((c) => c !== chosenCorner),
    );
  }

  // Result shaping — unchanged
  const placedItems = placed.map((p) => ({
    item: p.source,
    x_coordinate: p.x_coordinate,
    y_coordinate: p.y_coordinate,
    z_coordinate: p.z_coordinate,
    width_cm: p.width_cm,
    height_cm: p.height_cm,
    length_cm: p.length_cm,
  }));

  const unplacedItems = unplaced.map((u) => ({ item: u.source }));

  const usedVol = placed.reduce((s, p) => s + volume(p), 0);
  const pct = (usedVol / truckVolume) * 100;
  const usedVolumePercent = Math.round(pct * 100) / 100;
  const wastedVolumePercent = Math.round((100 - pct) * 100) / 100;

  return {
    placedItems,
    unplacedItems,
    usedVolumePercent,
    wastedVolumePercent,
  };
}
