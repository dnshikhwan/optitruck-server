// =============================================================================
// Greedy Search for the 3D Bin Packing Problem (paper-faithful)
//
// Reference: de Castro Silva, Soma & Maculan (2003)
//   "A greedy search for the three-dimensional bin packing problem:
//    the packing static stability case."
//   Intl. Trans. in Op. Res. 10, 141-153.
//   DOI: 10.1111/1475-3995.00400
//
// Adapted for OptiTruck: single-truck context (no outer multi-bin loop, no
// L2 lower bound). Keeps every other paper element intact:
//   - non-increasing volume sort
//   - 3D corner points (Fig. 1) with false-corner filtering
//   - place at corner that minimizes envelope unused space (Ev)
//   - static stability: force conditions (5), (6), (7) AND moment balance
//   - no rotation (paper does not rotate)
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

// One physical unit to pack. The processor already expanded by quantity
// upstream (each input element with `instanceIndex` is one physical unit),
// so this algorithm MUST NOT re-expand — doing so produces N × quantity
// duplicates and the bin overflows with phantom items.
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

// ----- Geometry primitives ---------------------------------------------------

function volume(u: { width_cm: number; height_cm: number; length_cm: number }) {
  return u.width_cm * u.height_cm * u.length_cm;
}

// Paper section 3: gravity center G of an item with origin (x, y, z) and
// dimensions (w, h, d) is (x + w/2, y + h/2, z + d/2).
function gravityCenter(p: PlacedUnit) {
  return {
    Gx: p.x_coordinate + p.width_cm / 2,
    Gy: p.y_coordinate + p.height_cm / 2,
    Gz: p.z_coordinate + p.length_cm / 2,
  };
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

function footprintsOverlap(a: PlacedUnit, b: PlacedUnit): boolean {
  const xOverlap =
    a.x_coordinate < b.x_coordinate + b.width_cm - EPS &&
    a.x_coordinate + a.width_cm > b.x_coordinate + EPS;
  const zOverlap =
    a.z_coordinate < b.z_coordinate + b.length_cm - EPS &&
    a.z_coordinate + a.length_cm > b.z_coordinate + EPS;
  return xOverlap && zOverlap;
}

// ----- Force balance: conditions (5), (6), (7) -------------------------------
// At least ONE of these must hold for the new item to be statically stable
// in isolation (i.e. not floating, not falling).

// Condition (5): item lies directly on the bin floor.
function condition5(y: number): boolean {
  return Math.abs(y) < EPS;
}

// Condition (6): the new item's gravity center G lies directly on the
// top face of some single placed item s.
//     y_j == y_s + h_s
//     x_s <= Gx_j <= x_s + w_s
//     z_s <= Gz_j <= z_s + d_s
function condition6(
  Gx: number,
  Gz: number,
  y: number,
  placed: PlacedUnit[],
): boolean {
  for (const s of placed) {
    const top = s.y_coordinate + s.height_cm;
    if (Math.abs(top - y) > EPS) continue;
    const inX =
      Gx >= s.x_coordinate - EPS && Gx <= s.x_coordinate + s.width_cm + EPS;
    const inZ =
      Gz >= s.z_coordinate - EPS && Gz <= s.z_coordinate + s.length_cm + EPS;
    if (inX && inZ) return true;
  }
  return false;
}

// Condition (7): the gravity center lies on a line segment between two
// support points Q (on item q) and R (on item r), both at height y.
// Geometrically this means G straddles two supporters at the same level —
// e.g. a plank resting across two boxes. We accept it if Gx and Gz lie in
// the bounding rectangle that the union of q's and r's top faces forms,
// which is the standard interpretation in the follow-up literature.
function lambdaRangeForAxis(
  G: number,
  qLow: number,
  qHigh: number,
  rLow: number,
  rHigh: number,
): [number, number] | null {
  let lo = 0;
  let hi = 1;

  // Lower-edge constraint: rLow + λ(qLow − rLow) ≤ G
  // i.e. the smallest achievable G value at λ must not exceed G.
  const dLow = qLow - rLow;
  const yLow = G - rLow;
  if (Math.abs(dLow) < EPS) {
    // Edge slope is zero; constraint reduces to a constant check.
    if (yLow < -EPS) return null;
  } else if (dLow > 0) {
    hi = Math.min(hi, yLow / dLow);
  } else {
    lo = Math.max(lo, yLow / dLow);
  }

  // Upper-edge constraint: G ≤ rHigh + λ(qHigh − rHigh)
  const dHigh = qHigh - rHigh;
  const yHigh = G - rHigh;
  if (Math.abs(dHigh) < EPS) {
    if (yHigh > EPS) return null;
  } else if (dHigh > 0) {
    lo = Math.max(lo, yHigh / dHigh);
  } else {
    hi = Math.min(hi, yHigh / dHigh);
  }

  if (lo > hi + EPS) return null;
  return [lo, hi];
}

function lambdaSpansPair(
  Gx: number,
  Gz: number,
  q: PlacedUnit,
  r: PlacedUnit,
): boolean {
  const xRange = lambdaRangeForAxis(
    Gx,
    q.x_coordinate,
    q.x_coordinate + q.width_cm,
    r.x_coordinate,
    r.x_coordinate + r.width_cm,
  );
  if (!xRange) return false;

  const zRange = lambdaRangeForAxis(
    Gz,
    q.z_coordinate,
    q.z_coordinate + q.length_cm,
    r.z_coordinate,
    r.z_coordinate + r.length_cm,
  );
  if (!zRange) return false;

  // A single λ must satisfy both axes — intersect the ranges.
  const lo = Math.max(xRange[0], zRange[0]);
  const hi = Math.min(xRange[1], zRange[1]);
  return lo <= hi + EPS;
}

function condition7(
  Gx: number,
  Gz: number,
  y: number,
  placed: PlacedUnit[],
): boolean {
  const supporters = placed.filter(
    (s) => Math.abs(s.y_coordinate + s.height_cm - y) < EPS,
  );
  if (supporters.length < 2) return false;

  for (let i = 0; i < supporters.length; i++) {
    for (let j = i + 1; j < supporters.length; j++) {
      if (lambdaSpansPair(Gx, Gz, supporters[i], supporters[j])) return true;
    }
  }
  return false;
}

function isForceBalanced(candidate: PlacedUnit, placed: PlacedUnit[]): boolean {
  if (condition5(candidate.y_coordinate)) return true;
  const { Gx, Gz } = gravityCenter(candidate);
  if (condition6(Gx, Gz, candidate.y_coordinate, placed)) return true;
  if (condition7(Gx, Gz, candidate.y_coordinate, placed)) return true;
  return false;
}

// ----- Moment balance (paper eqs. 1, 2 + Fig. 7) -----------------------------
//
// The paper's moment check addresses the case in Fig. 3b where item 5
// passes condition (6) but the substack {3, 4, 5} still rotates because
// their COMBINED gravity center sits outside item 3's support footprint.
//
// Implementation: for every placed unit p that is NOT on the floor,
// collect the substack rooted at p (p plus everything stacked transitively
// above it), compute the volume-weighted CoM (homogeneous density makes
// weight ~ volume per paper section 3), and verify that CoM projects onto
// the union of p's immediate supporters. If any substack's CoM escapes
// its support, the packing is unstable and the candidate is rejected.
function isMomentBalanced(placed: PlacedUnit[]): boolean {
  for (const p of placed) {
    if (condition5(p.y_coordinate)) continue;

    const substack = collectSubstackAbove(p, placed);
    let mass = 0,
      mx = 0,
      mz = 0;
    for (const u of substack) {
      const v = volume(u);
      mx += (u.x_coordinate + u.width_cm / 2) * v;
      mz += (u.z_coordinate + u.length_cm / 2) * v;
      mass += v;
    }
    if (mass < EPS) continue;
    const cx = mx / mass;
    const cz = mz / mass;

    const supporters = placed.filter(
      (s) =>
        Math.abs(s.y_coordinate + s.height_cm - p.y_coordinate) < EPS &&
        footprintsOverlap(p, s),
    );
    if (supporters.length === 0) return false;

    if (!projectsOntoSupport(cx, cz, supporters)) return false;
  }
  return true;
}

function projectsOntoSupport(
  cx: number,
  cz: number,
  supporters: PlacedUnit[],
): boolean {
  // Direct projection onto any single supporter's top face — unchanged.
  for (const s of supporters) {
    const inX =
      cx >= s.x_coordinate - EPS && cx <= s.x_coordinate + s.width_cm + EPS;
    const inZ =
      cz >= s.z_coordinate - EPS && cz <= s.z_coordinate + s.length_cm + EPS;
    if (inX && inZ) return true;
  }
  // Spanning two supporters — paper-faithful convex-combination check.
  for (let i = 0; i < supporters.length; i++) {
    for (let j = i + 1; j < supporters.length; j++) {
      if (lambdaSpansPair(cx, cz, supporters[i], supporters[j])) return true;
    }
  }
  return false;
}

// BFS upward: p plus everything resting on p plus everything resting on
// those, and so on. Touching tops + overlapping footprints = "rests on".
function collectSubstackAbove(
  p: PlacedUnit,
  placed: PlacedUnit[],
): PlacedUnit[] {
  const stack: PlacedUnit[] = [p];
  const visited = new Set<PlacedUnit>([p]);
  const queue: PlacedUnit[] = [p];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const top = cur.y_coordinate + cur.height_cm;
    for (const u of placed) {
      if (visited.has(u)) continue;
      if (Math.abs(u.y_coordinate - top) < EPS && footprintsOverlap(cur, u)) {
        visited.add(u);
        stack.push(u);
        queue.push(u);
      }
    }
  }
  return stack;
}

// ----- Envelope (Ev) and corner mechanics ------------------------------------

// Paper's "unused space inside the envelope": Ev's bounding-box volume minus
// the sum of all box volumes inside it. The candidate placement that yields
// the SMALLEST value of this is chosen.
function envelopeUnusedSpace(
  candidate: {
    x_coordinate: number;
    y_coordinate: number;
    z_coordinate: number;
    width_cm: number;
    height_cm: number;
    length_cm: number;
  },
  placed: PlacedUnit[],
): number {
  let maxX = candidate.x_coordinate + candidate.width_cm;
  let maxY = candidate.y_coordinate + candidate.height_cm;
  let maxZ = candidate.z_coordinate + candidate.length_cm;
  let total = candidate.width_cm * candidate.height_cm * candidate.length_cm;
  for (const p of placed) {
    maxX = Math.max(maxX, p.x_coordinate + p.width_cm);
    maxY = Math.max(maxY, p.y_coordinate + p.height_cm);
    maxZ = Math.max(maxZ, p.z_coordinate + p.length_cm);
    total += volume(p);
  }
  return maxX * maxY * maxZ - total;
}

// Paper Fig. 1: after placing a unit at (x, y, z) with dims (w, h, d), three
// new corner points are generated:
//     (x + w, y, z)   — to the right
//     (x, y + h, z)   — on top
//     (x, y, z + d)   — behind
// Then "false" corners are pruned: corner b is hidden by corner a if a and b
// share two coordinates and a's third axis value is strictly smaller (so a
// sits in front of b along that axis, making b unreachable).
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

// =============================================================================
// Inner pass: one full run with a chosen seed item placed at the origin.
// This corresponds to the body of the paper's outer For j ← 1 to n loop.
// =============================================================================

interface PassResult {
  placed: PlacedUnit[];
  unplaced: PackUnit[];
  usedVolume: number;
}
function packWithSeed(
  units: PackUnit[],
  seedIndex: number,
  truckW: number,
  truckH: number,
  truckL: number,
  truckMaxWeight: number,
): PassResult {
  const seed = units[seedIndex];
  const remainingPool: PackUnit[] = units.filter((_, i) => i !== seedIndex);

  const placed: PlacedUnit[] = [];
  const unplaced: PackUnit[] = [];
  let totalWeight = 0;
  let corners: CornerPoint[] = [
    { x_coordinate: 0, y_coordinate: 0, z_coordinate: 0 },
  ];

  // Seed: floor placement always satisfies support (y = 0)
  if (
    seed.width_cm <= truckW + EPS &&
    seed.height_cm <= truckH + EPS &&
    seed.length_cm <= truckL + EPS &&
    seed.weight_kg <= truckMaxWeight + EPS
  ) {
    const seedPlaced: PlacedUnit = {
      source: seed.source,
      x_coordinate: 0,
      y_coordinate: 0,
      z_coordinate: 0,
      width_cm: seed.width_cm,
      height_cm: seed.height_cm,
      length_cm: seed.length_cm,
      weight_kg: seed.weight_kg,
    };
    placed.push(seedPlaced);
    totalWeight += seed.weight_kg;
    corners = updateCorners(seedPlaced, []);
  } else {
    unplaced.push(seed);
  }

  while (remainingPool.length > 0) {
    let bestUnitIdx = -1;
    let bestCorner: CornerPoint | null = null;
    let bestWaste = Infinity;
    let bestStopIndex = -1;

    for (let ui = 0; ui < remainingPool.length; ui++) {
      const u = remainingPool[ui];

      if (totalWeight + u.weight_kg > truckMaxWeight + EPS) continue;

      for (const c of corners) {
        // (a) bounds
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

        // (b) collision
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

        // (c) support — cheap O(n) area check before expensive stability  // ← ADD
        //     Rejects positions where the item's base is less than 75%    // ← ADD
        //     physically supported by the floor or items below it.        // ← ADD
        if (
          // ← ADD
          !isSufficientlySupported(
            // ← ADD
            c.x_coordinate, // ← ADD
            c.y_coordinate, // ← ADD
            c.z_coordinate, // ← ADD
            u.width_cm, // X                                             // ← ADD
            u.length_cm, // Z — depth axis in OptiTruck convention        // ← ADD
            placed, // ← ADD
          ) // ← ADD
        )
          // ← ADD
          continue; // ← ADD

        const candidate: PlacedUnit = {
          source: u.source,
          x_coordinate: c.x_coordinate,
          y_coordinate: c.y_coordinate,
          z_coordinate: c.z_coordinate,
          width_cm: u.width_cm,
          height_cm: u.height_cm,
          length_cm: u.length_cm,
          weight_kg: u.weight_kg,
        };

        // (d) force balance — conditions (5), (6), (7)
        if (!isForceBalanced(candidate, placed)) continue;

        // (e) moment balance — push, check, pop
        placed.push(candidate);
        const balanced = isMomentBalanced(placed);
        placed.pop();
        if (!balanced) continue;

        const waste = envelopeUnusedSpace(candidate, placed);
        if (
          u.stopIndex > bestStopIndex || // ← prefer higher stop
          (u.stopIndex === bestStopIndex && waste < bestWaste) // ← then minimize waste
        ) {
          bestWaste = waste;
          bestStopIndex = u.stopIndex; // ← ADD
          bestUnitIdx = ui;
          bestCorner = c;
        }
      }
    }

    if (bestUnitIdx === -1 || !bestCorner) {
      unplaced.push(...remainingPool);
      break;
    }

    const chosen = remainingPool[bestUnitIdx];
    const placedUnit: PlacedUnit = {
      source: chosen.source,
      x_coordinate: bestCorner.x_coordinate,
      y_coordinate: bestCorner.y_coordinate,
      z_coordinate: bestCorner.z_coordinate,
      width_cm: chosen.width_cm,
      height_cm: chosen.height_cm,
      length_cm: chosen.length_cm,
      weight_kg: chosen.weight_kg,
    };
    placed.push(placedUnit);
    totalWeight += chosen.weight_kg;
    corners = updateCorners(
      placedUnit,
      corners.filter((c) => c !== bestCorner),
    );
    remainingPool.splice(bestUnitIdx, 1);
  }

  const usedVolume = placed.reduce((s, p) => s + volume(p), 0);
  return { placed, unplaced, usedVolume };
}

// =============================================================================
// Main entry point
// =============================================================================

export interface GreedySearchOptions {
  // When true, run the paper's outer For j ← 1 to n loop: try every item
  // as the initial seed and keep the run with the largest packed volume.
  //
  // Single-truck adaptation: the paper minimizes the number of bins used
  // (minbin / s_otm), which is meaningless when there is exactly one truck.
  // The natural translation is "maximize the packed volume on this truck"
  // — same outer-loop structure, single-truck objective.
  //
  // Cost: multiplies runtime by n. Recommended ON for thesis benchmarking
  // (where you want the densest possible reference packing), OFF for the
  // production pipeline (one fast pass with the largest item as seed).
  multiStart?: boolean;
}

export function greedySearch(
  items: ShipmentItems[],
  truck: Truck,
  options: GreedySearchOptions = {},
) {
  const { multiStart = false } = options;

  // 1. Read truck dimensions. TypeORM decimal columns come back as STRINGS,
  //    so every dimension read goes through Number() — known OptiTruck gotcha.
  const truckW = Number(truck.width_cm);
  const truckH = Number(truck.height_cm);
  const truckL = Number(truck.length_cm);
  const truckMaxWeight = Number(
    (truck as { max_weight_kg?: number }).max_weight_kg ?? Infinity,
  );
  const truckVolume = truckW * truckH * truckL;

  // 2. Each input element is ALREADY one physical unit to place.
  //    The processor (PackingProcessor.process) flattens shipment_items by
  //    quantity upstream, attaching shipmentItemId + instanceIndex to each
  //    clone. We must NOT re-expand here — the spread `...item` carries the
  //    original `quantity` field, so naive re-expansion yields N × quantity
  //    placements (the "27 in, 69 packed" bug).
  const units: PackUnit[] = items.map((it) => ({
    source: it,
    width_cm: Number(it.width_cm),
    height_cm: Number(it.height_cm),
    length_cm: Number(it.length_cm),
    weight_kg: Number(it.weight_kg),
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

  // 4. Outer pass — paper For j ← 1 to n loop, adapted for single truck.
  //    Either run once with the largest item as seed (production), or run
  //    n times trying every item as seed and keep the densest result
  //    (thesis benchmarking).
  let bestRun: PassResult = packWithSeed(
    units,
    0,
    truckW,
    truckH,
    truckL,
    truckMaxWeight,
  );
  if (multiStart) {
    for (let seedIdx = 1; seedIdx < units.length; seedIdx++) {
      const run = packWithSeed(
        units,
        seedIdx,
        truckW,
        truckH,
        truckL,
        truckMaxWeight,
      );
      // Single-truck objective: maximize packed volume on the one truck
      // (instead of the paper's minimize-bin-count objective).
      if (run.usedVolume > bestRun.usedVolume) {
        bestRun = run;
      }
    }
  }

  // 5. Shape the return contract for the OptiTruck packing pipeline.
  //    placedItems carry the placement coords + dimensions + a back-reference
  //    to the ShipmentItems entity, so the worker can persist PlacedItem rows.
  const placedItems = bestRun.placed.map((p) => ({
    item: p.source,
    x_coordinate: p.x_coordinate,
    y_coordinate: p.y_coordinate,
    z_coordinate: p.z_coordinate,
    width_cm: p.width_cm,
    height_cm: p.height_cm,
    length_cm: p.length_cm,
  }));

  const unplacedItems = bestRun.unplaced.map((u) => ({
    item: u.source,
  }));

  const pct = (bestRun.usedVolume / truckVolume) * 100;
  const usedVolumePercent = Math.round(pct * 100) / 100;
  const wastedVolumePercent = Math.round((100 - pct) * 100) / 100;

  return {
    placedItems,
    unplacedItems,
    usedVolumePercent,
    wastedVolumePercent,
  };
}
