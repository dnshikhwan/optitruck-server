// =============================================================================
// Extreme Point Best-Fit Decreasing (C-EPBFD) — paper-faithful
//
// Reference: Crainic, T.G., Perboli, G. & Tadei, R. (2008)
//   "Extreme Point-Based Heuristics for Three-Dimensional Bin Packing."
//   INFORMS Journal on Computing 20(3):368-384.
//   DOI: 10.1287/ijoc.1070.0250
//
// Algorithm structure (paper Sections 3-5.5):
//   1. EP generation (paper Algorithm 1 in appendix): when an item is placed,
//      generate 6 new candidate placement points by projecting from three
//      face-corners of the placed item onto existing items or bin walls.
//   2. EP-BFD placement (paper Section 4.3): for each item (in pre-sorted
//      order), evaluate every EP, pick the one with best merit. Merit is
//      Residual Space (RS) based: minimize |RSx - w| + |RSy - d| + |RSz - h|.
//   3. C-EPBFD composite (paper Section 5.5): run EP-BFD with both
//      Clustered Area-Height and Clustered Height-Area sort rules across
//      δ ∈ [1, 100]; keep the best result.
//
// Coordinate translation (paper → OptiTruck):
//   Paper:     x=width, y=DEPTH, z=HEIGHT (gravity is +z)
//   OptiTruck: x=width, y=HEIGHT (gravity is +y), z=DEPTH
//   So paper's "h" (height, vertical) is OptiTruck's height_cm on the y-axis,
//   and paper's "d" (depth, into bin) is OptiTruck's length_cm on the z-axis.
//   We use OptiTruck conventions throughout this file.
//
// OptiTruck adaptation (single-truck, validators downstream):
//   - No rotation (paper §1: "items cannot be rotated"). Honored.
//   - No constraints in the algorithm — paper has none. Validators run on
//     the result post-hoc (lifo_ok, support_ok, fragility_ok, etc.).
//   - Single bin: paper builds multiple bins; we have one truck. Items that
//     don't fit in the truck go to unplaced.
//
// Expected behavior:
//   The paper documents C-EPBFD as among the strongest constructive 3D-BPP
//   heuristics, achieving better utilization than corner-point methods on
//   diverse inputs. With 200 items it averages 0.4-0.5s per attempt × 200
//   attempts (100 deltas × 2 sort rules) ≈ 1-2 minutes total. The cost is
//   the price of the composite sweep.
// =============================================================================

import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
import { isSufficientlySupported } from './utils/support.util';

// ----- Internal types --------------------------------------------------------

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
  x_coordinate: number; // width axis
  y_coordinate: number; // height axis (gravity)
  z_coordinate: number; // depth axis (into truck)
  width_cm: number;
  height_cm: number;
  length_cm: number;
  weight_kg: number;
}

// Extreme Point with residual space cached (paper Section 4.3).
// rsX/rsY/rsZ = distance from EP to nearest blocking item or wall on each axis.
interface ExtremePoint {
  x: number;
  y: number;
  z: number;
  rsX: number;
  rsY: number;
  rsZ: number;
}

const EPS = 1e-6;

// Paper composite sweep range (Section 5.5): δ ∈ [1, 100].
// Section 5.4 reports best regions: [5,15] for AH, [21,24] and [50,57] for HA.
// Full sweep gives paper-faithful behavior; reduce range for compute budget.
const DELTA_MIN = 1;
const DELTA_MAX = 100;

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

// =============================================================================
// EP generation — paper Algorithm 1 (appendix)
// =============================================================================
//
// When item k is placed at (xk, yk, zk) with size (wk, hk, dk), generate 6
// new candidate EPs by projecting from three corner-of-face points:
//
//   P_right = (xk + wk, yk, zk)        — right face corner
//   P_top   = (xk, yk + hk, zk)        — top face corner
//   P_back  = (xk, yk, zk + dk)        — back face corner
//
// Each point projects in the two axes orthogonal to the face it sits on:
//
//   P_right → project in -y (gravity, downward) and -z (toward front)
//   P_top   → project in -x (toward left wall)  and -z (toward front)
//   P_back  → project in -x (toward left wall)  and -y (gravity, downward)
//
// "Project in -axis" means: shoot a ray from the source toward smaller axis
// values and find the nearest blocking item (or wall). The EP is placed at
// that blocking surface.

function projectFromPoint(
  sx: number,
  sy: number,
  sz: number,
  axis: 'x' | 'y' | 'z',
  placed: PlacedUnit[],
): { x: number; y: number; z: number } {
  // Default target: the bin wall in the projection direction (origin = 0).
  // If a blocking item is found, replace with that item's near edge.
  if (axis === 'x') {
    let targetX = 0;
    for (const p of placed) {
      const pRight = p.x_coordinate + p.width_cm;
      if (pRight > sx + EPS) continue; // p must be strictly to the left of source
      // The projection ray at (any x, sy, sz) must pass through p,
      // i.e., source's y is inside p's y-range AND source's z is inside p's z-range
      const yIn =
        sy > p.y_coordinate - EPS && sy < p.y_coordinate + p.height_cm + EPS;
      const zIn =
        sz > p.z_coordinate - EPS && sz < p.z_coordinate + p.length_cm + EPS;
      if (!yIn || !zIn) continue;
      if (pRight > targetX) targetX = pRight;
    }
    return { x: targetX, y: sy, z: sz };
  }
  if (axis === 'y') {
    let targetY = 0;
    for (const p of placed) {
      const pTop = p.y_coordinate + p.height_cm;
      if (pTop > sy + EPS) continue; // p must be strictly below source
      const xIn =
        sx > p.x_coordinate - EPS && sx < p.x_coordinate + p.width_cm + EPS;
      const zIn =
        sz > p.z_coordinate - EPS && sz < p.z_coordinate + p.length_cm + EPS;
      if (!xIn || !zIn) continue;
      if (pTop > targetY) targetY = pTop;
    }
    return { x: sx, y: targetY, z: sz };
  }
  // axis === 'z'
  let targetZ = 0;
  for (const p of placed) {
    const pFront = p.z_coordinate + p.length_cm;
    if (pFront > sz + EPS) continue; // p must be strictly in front of source
    const xIn =
      sx > p.x_coordinate - EPS && sx < p.x_coordinate + p.width_cm + EPS;
    const yIn =
      sy > p.y_coordinate - EPS && sy < p.y_coordinate + p.height_cm + EPS;
    if (!xIn || !yIn) continue;
    if (pFront > targetZ) targetZ = pFront;
  }
  return { x: sx, y: sy, z: targetZ };
}

function generateEPsForPlacement(
  newlyPlaced: PlacedUnit,
  allPlaced: PlacedUnit[],
): { x: number; y: number; z: number }[] {
  const xk = newlyPlaced.x_coordinate;
  const yk = newlyPlaced.y_coordinate;
  const zk = newlyPlaced.z_coordinate;
  const wk = newlyPlaced.width_cm;
  const hk = newlyPlaced.height_cm;
  const dk = newlyPlaced.length_cm;

  // Three face-corner source points
  const pRight = { x: xk + wk, y: yk, z: zk };
  const pTop = { x: xk, y: yk + hk, z: zk };
  const pBack = { x: xk, y: yk, z: zk + dk };

  // Six projections (two per source point)
  const ep1 = projectFromPoint(pRight.x, pRight.y, pRight.z, 'y', allPlaced);
  const ep2 = projectFromPoint(pRight.x, pRight.y, pRight.z, 'z', allPlaced);
  const ep3 = projectFromPoint(pTop.x, pTop.y, pTop.z, 'x', allPlaced);
  const ep4 = projectFromPoint(pTop.x, pTop.y, pTop.z, 'z', allPlaced);
  const ep5 = projectFromPoint(pBack.x, pBack.y, pBack.z, 'x', allPlaced);
  const ep6 = projectFromPoint(pBack.x, pBack.y, pBack.z, 'y', allPlaced);

  return [ep1, ep2, ep3, ep4, ep5, ep6];
}

// =============================================================================
// EP list maintenance: prune-inside, dedupe, recompute RS
// =============================================================================

function isInsidePlaced(
  ep: { x: number; y: number; z: number },
  placed: PlacedUnit[],
): boolean {
  for (const p of placed) {
    if (
      ep.x > p.x_coordinate + EPS &&
      ep.x < p.x_coordinate + p.width_cm - EPS &&
      ep.y > p.y_coordinate + EPS &&
      ep.y < p.y_coordinate + p.height_cm - EPS &&
      ep.z > p.z_coordinate + EPS &&
      ep.z < p.z_coordinate + p.length_cm - EPS
    ) {
      return true;
    }
  }
  return false;
}

function dedupeEPs<T extends { x: number; y: number; z: number }>(
  eps: T[],
): T[] {
  const out: T[] = [];
  for (const e of eps) {
    const isDup = out.some(
      (u) =>
        Math.abs(u.x - e.x) < EPS &&
        Math.abs(u.y - e.y) < EPS &&
        Math.abs(u.z - e.z) < EPS,
    );
    if (!isDup) out.push(e);
  }
  return out;
}

// Compute residual space for a single EP — paper Section 4.3.
// RS on +X = distance from EP to nearest blocking item to the right, or to
// the right bin wall, whichever is closer. Same logic for +Y and +Z.
function computeResidualSpace(
  ep: { x: number; y: number; z: number },
  placed: PlacedUnit[],
  truckW: number,
  truckH: number,
  truckL: number,
): ExtremePoint {
  let rsX = truckW - ep.x;
  let rsY = truckH - ep.y;
  let rsZ = truckL - ep.z;

  for (const p of placed) {
    // +X: items strictly to the right of ep, overlapping in y and z
    if (p.x_coordinate > ep.x + EPS) {
      const yIn =
        ep.y > p.y_coordinate - EPS &&
        ep.y < p.y_coordinate + p.height_cm + EPS;
      const zIn =
        ep.z > p.z_coordinate - EPS &&
        ep.z < p.z_coordinate + p.length_cm + EPS;
      if (yIn && zIn) {
        const dist = p.x_coordinate - ep.x;
        if (dist < rsX) rsX = dist;
      }
    }
    // +Y: items strictly above ep, overlapping in x and z
    if (p.y_coordinate > ep.y + EPS) {
      const xIn =
        ep.x > p.x_coordinate - EPS && ep.x < p.x_coordinate + p.width_cm + EPS;
      const zIn =
        ep.z > p.z_coordinate - EPS &&
        ep.z < p.z_coordinate + p.length_cm + EPS;
      if (xIn && zIn) {
        const dist = p.y_coordinate - ep.y;
        if (dist < rsY) rsY = dist;
      }
    }
    // +Z: items strictly behind ep, overlapping in x and y
    if (p.z_coordinate > ep.z + EPS) {
      const xIn =
        ep.x > p.x_coordinate - EPS && ep.x < p.x_coordinate + p.width_cm + EPS;
      const yIn =
        ep.y > p.y_coordinate - EPS &&
        ep.y < p.y_coordinate + p.height_cm + EPS;
      if (xIn && yIn) {
        const dist = p.z_coordinate - ep.z;
        if (dist < rsZ) rsZ = dist;
      }
    }
  }

  return { x: ep.x, y: ep.y, z: ep.z, rsX, rsY, rsZ };
}

// =============================================================================
// Sort rules — paper Section 4.1
// =============================================================================
//
// Clustered Area-Height: bin's footprint (W × L) is split into δ buckets;
// items go in the bucket matching their footprint's relative size, larger
// buckets first; tiebreak by height descending.
//
// Clustered Height-Area: bin's height (H) split into δ buckets; items in
// taller buckets first; tiebreak by base area descending.

function clusteredAreaHeight(
  units: PackUnit[],
  truckW: number,
  truckL: number,
  delta: number,
): PackUnit[] {
  const binArea = truckW * truckL;
  return [...units].sort((a, b) => {
    const stopDiff = b.stopIndex - a.stopIndex;
    if (stopDiff !== 0) return stopDiff;
    const areaA = a.width_cm * a.length_cm;
    const areaB = b.width_cm * b.length_cm;
    const cA = Math.ceil((areaA / binArea) * delta);
    const cB = Math.ceil((areaB / binArea) * delta);
    if (cA !== cB) return cB - cA; // larger cluster first
    return b.height_cm - a.height_cm; // tiebreak: height desc
  });
}

function clusteredHeightArea(
  units: PackUnit[],
  truckH: number,
  delta: number,
): PackUnit[] {
  return [...units].sort((a, b) => {
    const stopDiff = b.stopIndex - a.stopIndex; // ← ADD
    if (stopDiff !== 0) return stopDiff; // ← ADD
    const cA = Math.ceil((a.height_cm / truckH) * delta);
    const cB = Math.ceil((b.height_cm / truckH) * delta);
    if (cA !== cB) return cB - cA;
    const areaA = a.width_cm * a.length_cm;
    const areaB = b.width_cm * b.length_cm;
    return areaB - areaA;
  });
}

// =============================================================================
// Single EP-BFD pass — paper Section 4.3
// =============================================================================

interface PassResult {
  placed: PlacedUnit[];
  unplaced: PackUnit[];
  volumeUsed: number;
}

function epBfdPass(
  sortedUnits: PackUnit[],
  truckW: number,
  truckH: number,
  truckL: number,
): PassResult {
  const placed: PlacedUnit[] = [];
  const unplaced: PackUnit[] = [];

  let eps: ExtremePoint[] = [
    { x: 0, y: 0, z: 0, rsX: truckW, rsY: truckH, rsZ: truckL },
  ];

  for (const u of sortedUnits) {
    let bestEP: ExtremePoint | null = null;
    let bestMerit = Infinity;

    for (const ep of eps) {
      // (a) bounds
      if (
        !fitsInTruck(
          ep.x,
          ep.y,
          ep.z,
          u.width_cm,
          u.height_cm,
          u.length_cm,
          truckW,
          truckH,
          truckL,
        )
      )
        continue;

      // (b) collision
      if (
        collidesWith(
          ep.x,
          ep.y,
          ep.z,
          u.width_cm,
          u.height_cm,
          u.length_cm,
          placed,
        )
      )
        continue;

      // (c) support — reject EPs where base coverage < threshold    // ← ADD
      if (
        // ← ADD
        !isSufficientlySupported(
          // ← ADD
          ep.x, // ← ADD
          ep.y, // ← ADD
          ep.z, // ← ADD
          u.width_cm, // X                                          // ← ADD
          u.length_cm, // Z — depth axis in OptiTruck convention     // ← ADD
          placed, // ← ADD
        ) // ← ADD
      )
        // ← ADD
        continue; // ← ADD

      // (d) merit: minimize |RSx - w| + |RSy - h| + |RSz - d|
      const merit =
        Math.abs(ep.rsX - u.width_cm) +
        Math.abs(ep.rsY - u.height_cm) +
        Math.abs(ep.rsZ - u.length_cm);

      if (merit < bestMerit) {
        bestMerit = merit;
        bestEP = ep;
      }
    }

    if (!bestEP) {
      unplaced.push(u);
      continue;
    }

    const placedUnit: PlacedUnit = {
      source: u.source,
      x_coordinate: bestEP.x,
      y_coordinate: bestEP.y,
      z_coordinate: bestEP.z,
      width_cm: u.width_cm,
      height_cm: u.height_cm,
      length_cm: u.length_cm,
      weight_kg: u.weight_kg,
    };
    placed.push(placedUnit);

    const newRawEPs = generateEPsForPlacement(placedUnit, placed);
    const remaining = eps.filter((e) => e !== bestEP);
    const merged = [
      ...remaining,
      ...newRawEPs.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        rsX: 0,
        rsY: 0,
        rsZ: 0,
      })),
    ];
    const pruned = merged.filter((ep) => !isInsidePlaced(ep, placed));
    const deduped = dedupeEPs(pruned);
    eps = deduped.map((ep) =>
      computeResidualSpace(ep, placed, truckW, truckH, truckL),
    );
  }

  const volumeUsed = placed.reduce((s, p) => s + volume(p), 0);
  return { placed, unplaced, volumeUsed };
}

// =============================================================================
// Main entry point — C-EPBFD composite (paper Section 5.5)
// =============================================================================

export function extremePoint(items: ShipmentItems[], truck: Truck) {
  // 1. Read truck dimensions. TypeORM decimal columns return strings.
  const truckW = Number(truck.width_cm);
  const truckH = Number(truck.height_cm);
  const truckL = Number(truck.length_cm);
  const truckVolume = truckW * truckH * truckL;

  // 2. One PackUnit per physical instance (processor expands quantity upstream).
  const units: PackUnit[] = items.map((it) => ({
    source: it,
    width_cm: Number(it.width_cm),
    height_cm: Number(it.height_cm),
    length_cm: Number(it.length_cm),
    weight_kg: Number(it.weight_kg ?? 0),
    stopIndex: (it as any).stopIndex ?? 0,
  }));

  // 3. Filter items that don't fit individually — they're impossible.
  const trivialUnplaced: PackUnit[] = [];
  const candidates: PackUnit[] = [];
  for (const u of units) {
    if (
      u.width_cm > truckW + EPS ||
      u.height_cm > truckH + EPS ||
      u.length_cm > truckL + EPS
    ) {
      trivialUnplaced.push(u);
    } else {
      candidates.push(u);
    }
  }

  if (candidates.length === 0) {
    return formatResult([], trivialUnplaced, truckVolume);
  }

  // 4. C-EPBFD composite sweep (paper Section 5.5):
  //    For each δ ∈ [DELTA_MIN, DELTA_MAX] and each clustered sort rule,
  //    run a full EP-BFD pass and keep the best result by item count
  //    (tiebreak: volume used).
  let bestResult: PassResult | null = null;

  for (let delta = DELTA_MIN; delta <= DELTA_MAX; delta++) {
    // Clustered Area-Height
    const sortedAH = clusteredAreaHeight(candidates, truckW, truckL, delta);
    const resultAH = epBfdPass(sortedAH, truckW, truckH, truckL);
    if (isBetter(resultAH, bestResult)) bestResult = resultAH;

    // Clustered Height-Area
    const sortedHA = clusteredHeightArea(candidates, truckH, delta);
    const resultHA = epBfdPass(sortedHA, truckW, truckH, truckL);
    if (isBetter(resultHA, bestResult)) bestResult = resultHA;
  }

  if (!bestResult) {
    return formatResult([], [...trivialUnplaced, ...candidates], truckVolume);
  }

  // Combine trivially-rejected with run-rejected for the final unplaced list.
  const allUnplaced = [...trivialUnplaced, ...bestResult.unplaced];
  return formatResult(bestResult.placed, allUnplaced, truckVolume);
}

function isBetter(candidate: PassResult, current: PassResult | null): boolean {
  if (current === null) return true;
  if (candidate.placed.length > current.placed.length) return true;
  if (
    candidate.placed.length === current.placed.length &&
    candidate.volumeUsed > current.volumeUsed
  ) {
    return true;
  }
  return false;
}

// ----- Result shaping --------------------------------------------------------

function formatResult(
  placed: PlacedUnit[],
  unplaced: PackUnit[],
  truckVolume: number,
) {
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
