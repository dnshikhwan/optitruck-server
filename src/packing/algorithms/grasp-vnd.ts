// =============================================================================
// GRASP/VND — paper-faithful, single-truck adaptation
//
// Reference: Parreño, F., Alvarez-Valdes, R., Oliveira, J.F. & Tamarit, J.M.
//   (2010) "A hybrid GRASP/VND algorithm for two- and three-dimensional
//   bin packing." Annals of Operations Research 179:203-220.
//   DOI: 10.1007/s10479-008-0449-4
//
// Algorithm structure (paper §3):
//   1. Constructive phase (§3.1): track "maximal spaces" — empty axis-aligned
//      parallelepipeds inside the truck. At each step, pick the maximal
//      space closest to a base corner, then pick a box or layer that fits
//      there using Best-Volume or Best-Fit scoring. Update the space list
//      after placement. Repeat until no item fits.
//   2. Randomization (§3.1 end): reactive GRASP. δ ∈ {0.1, ..., 0.9}.
//      RCL = top 100δ% of candidates by score. Pick at random from RCL.
//      Reactive: probabilities updated based on which δ produced good
//      solutions in past iterations (Prais & Ribeiro 2000).
//   3. Improvement phase (§3.2): in the single-truck case, only Move 1
//      survives cleanly — see "single-truck adaptation" below.
//
// Single-truck adaptation:
//   The paper minimizes BIN COUNT. We have ONE truck. So the algorithm's
//   outer "open new bin when current one fills up" loop becomes "stop when
//   the truck fills up." Items that don't fit go to unplaced.
//
//   The paper's Move 2 ("operate on below-average bins"), Move 3 ("split a
//   bin and empty half"), and Move 4 ("remove all boxes from two bins,
//   repack with constraint that an unpacked item starts bin 1") all
//   require multi-bin context. With one bin they reduce to either no-ops
//   or undefined operations. We retain Move 1 ("remove last k% of items,
//   repack deterministically") which IS well-defined for single bin and is
//   the conceptual foundation of Moves 2-3 anyway. Move 4 is the strongest
//   per the paper's results, but it is fundamentally a multi-bin move.
//
//   Validators (lifo_ok, support_ok, fragility_ok) run on the result post-
//   hoc, same as the other four algorithms in our benchmark suite. The
//   paper has no constraints (§1: "orientation of the items is fixed,
//   i.e. they cannot be rotated"). We honor that: no rotation, no support
//   ratio, no LIFO, no fragility — pure geometric packing.
//
// Expected behavior:
//   The paper documents GRASP/VND as one of the strongest 3D-BPP heuristics,
//   matching state-of-the-art on standard benchmarks. With our single-bin
//   adaptation and only Move 1 active, we expect performance comparable to
//   or slightly weaker than the paper's full multi-bin VNDseq, which is the
//   honest trade-off of the simplified scope.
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
  x_coordinate: number;
  y_coordinate: number;
  z_coordinate: number;
  width_cm: number;
  height_cm: number;
  length_cm: number;
  weight_kg: number;
}

// Maximal space: an axis-aligned empty parallelepiped inside the truck.
// Defined by its lower-rear corner (x, y, z) and its size (w, h, d).
interface MaximalSpace {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

// A "layer": a rectangular arrangement of same-type boxes (paper §3.1 Step 2,
// "we consider the possibility of packing a layer, that is, packing several
// of these boxes arranged in rows and columns").
interface LayerCandidate {
  template: PackUnit; // the box type being layered
  countX: number; // boxes along x within the layer
  countY: number; // boxes along y within the layer
  countZ: number; // boxes along z within the layer
  totalBoxes: number; // countX * countY * countZ
  layerW: number; // total layer width
  layerH: number; // total layer height
  layerD: number; // total layer depth
  layerVolume: number; // total layer volume (Best-Volume score)
  bestFitScore: number[]; // sorted-distances vector (Best-Fit score)
  spaceIndex: number; // index into the spaces list of the chosen space
  stopIndex: number;
}

const EPS = 1e-6;

// Paper §3.1: "δ is initially taken at random from a set of discrete values
// {0.1, ..., 0.8, 0.9}". Nine values, not eleven.
const DELTA_VALUES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

// Paper §4 reports 50,000 iterations on a Pentium-class machine in ~150s for
// 3D instances. That's a target, not a constraint. Our compute budget is
// smaller; pick a sensible number that keeps benchmarking practical.
const MAX_ITERATIONS = 10000;

// Paper §3.2 Move 1: "We choose the value k at random from [30, 90]."
const MIN_DELETE_PERCENT = 30;
const MAX_DELETE_PERCENT = 90;

// Paper §3.1: "the constructive phase has a target, a maximum number of
// bins to use". With one truck, the target is always 1. No outer loop.

// Paper §3.1 Table 1 result: "any of the strategies using one or two corners
// is a good choice". We use the 4 BASE corners (paper end of §4.3 says they
// can be selected at each iteration randomly). For a truck with rear door
// access, all 4 base corners are physically meaningful.
type BaseCorner = 'origin' | 'right' | 'rear' | 'right-rear';
const BASE_CORNERS: BaseCorner[] = ['origin', 'right', 'rear', 'right-rear'];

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
// Maximal Spaces — paper §3.1 Step 1 and Step 3
// =============================================================================
//
// Paper Figure 2 illustrates: when a box is packed in a maximal space's
// corner, the space is replaced by up to 6 sub-spaces (one per axis-direction
// of unused remainder). Spaces don't have to be disjoint. After splitting,
// inclusions are removed.

function spaceContains(big: MaximalSpace, small: MaximalSpace): boolean {
  return (
    big.x <= small.x + EPS &&
    big.y <= small.y + EPS &&
    big.z <= small.z + EPS &&
    big.x + big.w >= small.x + small.w - EPS &&
    big.y + big.h >= small.y + small.h - EPS &&
    big.z + big.d >= small.z + small.d - EPS
  );
}

function spaceIntersectsItem(
  s: MaximalSpace,
  ix: number,
  iy: number,
  iz: number,
  iw: number,
  ih: number,
  id: number,
): boolean {
  return (
    ix < s.x + s.w - EPS &&
    ix + iw > s.x + EPS &&
    iy < s.y + s.h - EPS &&
    iy + ih > s.y + EPS &&
    iz < s.z + s.d - EPS &&
    iz + id > s.z + EPS
  );
}

// Split a maximal space by a placed item into up to 6 sub-spaces (one per
// axis-direction of remainder). Each sub-space is the maximal extent of
// "what's left of s after subtracting the item's box, in this axis-direction."
function splitSpace(
  s: MaximalSpace,
  ix: number,
  iy: number,
  iz: number,
  iw: number,
  ih: number,
  id: number,
): MaximalSpace[] {
  const subs: MaximalSpace[] = [];

  if (ix > s.x + EPS) {
    subs.push({ x: s.x, y: s.y, z: s.z, w: ix - s.x, h: s.h, d: s.d });
  }
  if (ix + iw < s.x + s.w - EPS) {
    subs.push({
      x: ix + iw,
      y: s.y,
      z: s.z,
      w: s.x + s.w - (ix + iw),
      h: s.h,
      d: s.d,
    });
  }
  if (iy > s.y + EPS) {
    subs.push({ x: s.x, y: s.y, z: s.z, w: s.w, h: iy - s.y, d: s.d });
  }
  if (iy + ih < s.y + s.h - EPS) {
    subs.push({
      x: s.x,
      y: iy + ih,
      z: s.z,
      w: s.w,
      h: s.y + s.h - (iy + ih),
      d: s.d,
    });
  }
  if (iz > s.z + EPS) {
    subs.push({ x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, d: iz - s.z });
  }
  if (iz + id < s.z + s.d - EPS) {
    subs.push({
      x: s.x,
      y: s.y,
      z: iz + id,
      w: s.w,
      h: s.h,
      d: s.z + s.d - (iz + id),
    });
  }

  return subs;
}

// Update the space list after an item is placed: split intersecting spaces,
// then prune dominated spaces (paper §3.1 Step 3: "we check the list and
// eliminate possible inclusions").
function updateSpaces(
  spaces: MaximalSpace[],
  ix: number,
  iy: number,
  iz: number,
  iw: number,
  ih: number,
  id: number,
): MaximalSpace[] {
  const next: MaximalSpace[] = [];
  for (const s of spaces) {
    if (!spaceIntersectsItem(s, ix, iy, iz, iw, ih, id)) {
      next.push(s);
    } else {
      next.push(...splitSpace(s, ix, iy, iz, iw, ih, id));
    }
  }
  // Prune dominated spaces: keep only spaces not contained in any other.
  return next.filter(
    (a, i) =>
      !next.some(
        (b, j) => i !== j && !spacesEqual(a, b) && spaceContains(b, a),
      ),
  );
}

function spacesEqual(a: MaximalSpace, b: MaximalSpace): boolean {
  return (
    Math.abs(a.x - b.x) < EPS &&
    Math.abs(a.y - b.y) < EPS &&
    Math.abs(a.z - b.z) < EPS &&
    Math.abs(a.w - b.w) < EPS &&
    Math.abs(a.h - b.h) < EPS &&
    Math.abs(a.d - b.d) < EPS
  );
}

// =============================================================================
// Corner-based space selection — paper §3.1 Step 1
// =============================================================================
//
// Paper Step 1: "we take the maximal space with the minimum distance to a
// corner of the bin and use the volume of the space as a tie-breaker. The
// corner of the maximal space with the lowest distance to a corner of the
// bin will be the corner into which the boxes will be packed."
//
// For each space, find its closest base-corner of the bin and the distance.
// Globally pick the (space, corner) pair with minimum distance.

interface CornerSelection {
  spaceIndex: number;
  corner: BaseCorner;
  // Where in the space's coordinate frame to anchor the placement origin
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  // Direction the placement extends — but paper places into the corner's
  // direction, so we need to know which way to grow within the space
  growX: 1 | -1;
  growZ: 1 | -1;
}

// Compute the corner of the space nearest the given bin corner, plus distance.
function spaceCornerToBinCorner(
  s: MaximalSpace,
  corner: BaseCorner,
  truckW: number,
  truckL: number,
): {
  dist: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  growX: 1 | -1;
  growZ: 1 | -1;
} {
  // Bin corners are at y=0 (base) for all four; x and z vary.
  // Origin: (0, 0, 0)         — front-left
  // Right:  (W, 0, 0)         — front-right
  // Rear:   (0, 0, L)         — rear-left
  // RR:     (W, 0, L)         — rear-right
  let binX: number, binZ: number;
  switch (corner) {
    case 'origin':
      binX = 0;
      binZ = 0;
      break;
    case 'right':
      binX = truckW;
      binZ = 0;
      break;
    case 'rear':
      binX = 0;
      binZ = truckL;
      break;
    case 'right-rear':
      binX = truckW;
      binZ = truckL;
      break;
  }

  // The space's corner closest to the bin corner. Always y=s.y (gravity),
  // and x/z chosen to minimize distance.
  const spaceX = binX <= s.x + s.w / 2 ? s.x : s.x + s.w;
  const spaceZ = binZ <= s.z + s.d / 2 ? s.z : s.z + s.d;
  const spaceY = s.y; // base of space (closest to bin floor at y=0)

  const dx = binX - spaceX;
  const dy = 0 - spaceY; // bin corner is at y=0
  const dz = binZ - spaceZ;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

  // Growth direction: from the chosen space-corner into the space.
  const growX: 1 | -1 = spaceX === s.x ? 1 : -1;
  const growZ: 1 | -1 = spaceZ === s.z ? 1 : -1;

  return {
    dist,
    anchorX: spaceX,
    anchorY: spaceY,
    anchorZ: spaceZ,
    growX,
    growZ,
  };
}

// Paper Step 1: globally pick (space, corner) pair minimizing distance,
// volume as tiebreaker.
function selectSpaceAndCorner(
  spaces: MaximalSpace[],
  truckW: number,
  truckL: number,
  allowedCorners: BaseCorner[] = BASE_CORNERS, // ← ADD parameter
): CornerSelection | null {
  if (spaces.length === 0) return null;

  let best: CornerSelection | null = null;
  let bestDist = Infinity;
  let bestVol = -Infinity;

  for (let i = 0; i < spaces.length; i++) {
    const s = spaces[i];
    const sVol = s.w * s.h * s.d;
    for (const corner of allowedCorners) {
      // ← use allowedCorners not BASE_CORNERS
      const sc = spaceCornerToBinCorner(s, corner, truckW, truckL);
      if (
        sc.dist < bestDist - EPS ||
        (Math.abs(sc.dist - bestDist) < EPS && sVol > bestVol + EPS)
      ) {
        bestDist = sc.dist;
        bestVol = sVol;
        best = {
          spaceIndex: i,
          corner,
          anchorX: sc.anchorX,
          anchorY: sc.anchorY,
          anchorZ: sc.anchorZ,
          growX: sc.growX,
          growZ: sc.growZ,
        };
      }
    }
  }

  return best;
}

// =============================================================================
// Layer enumeration — paper §3.1 Step 2
// =============================================================================
//
// "If there are several boxes with the same dimensions, we consider the
// possibility of packing a layer, that is, packing several of these boxes
// arranged in rows and columns." Layer = (countX × countY × countZ) of the
// same box type.
//
// Type key: same dimensions = same type. (Paper has no constraints, so type
// is purely dimensional.)

function getTypeKey(u: PackUnit): string {
  return `${u.width_cm}x${u.height_cm}x${u.length_cm}x${u.stopIndex}`; // ← ADD
}

function groupByType(units: PackUnit[]): Map<string, PackUnit[]> {
  const groups = new Map<string, PackUnit[]>();
  for (const u of units) {
    const key = getTypeKey(u);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(u);
  }
  return groups;
}

// Best-Fit score: paper §3.1 Step 2 (ii):
//   "We compute the distance from each side of the layer to each side of the
//   maximal space and order these distances in a vector in non-decreasing
//   order. The box or layer is chosen using the lexicographical order."
function computeBestFitScore(
  layerW: number,
  layerH: number,
  layerD: number,
  s: MaximalSpace,
): number[] {
  const distances = [s.w - layerW, s.h - layerH, s.d - layerD];
  // Layer must fit in space, so all distances >= 0. Sort ascending.
  return distances.sort((a, b) => a - b);
}

// Lexicographic comparison for Best-Fit: smaller is better (tighter fit).
function bestFitLessThan(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i] - EPS) return true;
    if (a[i] > b[i] + EPS) return false;
  }
  return false;
}

// Enumerate all layers of all types fitting in the chosen space.
function enumerateLayers(
  remainingByType: Map<string, PackUnit[]>,
  selection: CornerSelection,
  space: MaximalSpace,
  spaceIndex: number,
): LayerCandidate[] {
  const layers: LayerCandidate[] = [];

  for (const [, items] of remainingByType) {
    if (items.length === 0) continue;
    const template = items[0];
    const w = template.width_cm;
    const h = template.height_cm;
    const d = template.length_cm;
    const available = items.length;

    const maxX = Math.floor((space.w + EPS) / w);
    const maxY = Math.floor((space.h + EPS) / h);
    const maxZ = Math.floor((space.d + EPS) / d);
    if (maxX <= 0 || maxY <= 0 || maxZ <= 0) continue;

    for (let cx = 1; cx <= maxX; cx++) {
      for (let cy = 1; cy <= maxY; cy++) {
        for (let cz = 1; cz <= maxZ; cz++) {
          const total = cx * cy * cz;
          if (total > available) continue;
          const layerW = cx * w;
          const layerH = cy * h;
          const layerD = cz * d;
          const layerVolume = layerW * layerH * layerD;
          layers.push({
            template,
            countX: cx,
            countY: cy,
            countZ: cz,
            totalBoxes: total,
            layerW,
            layerH,
            layerD,
            layerVolume,
            bestFitScore: computeBestFitScore(layerW, layerH, layerD, space),
            spaceIndex,
            stopIndex: template.stopIndex,
          });
        }
      }
    }
  }

  return layers;
}

// =============================================================================
// RCL construction — paper §3.1 randomization
// =============================================================================
//
// Paper: "The configuration is selected at random from among a restricted
// set of candidates composed of the best 100δ% of the blocks."
//
// Best-Volume: HIGHER volume is better. Sort desc, take top ⌈n·δ⌉.
// Best-Fit: LOWER bestFitScore (lex) is better. Sort asc, take top ⌈n·δ⌉.

type Criterion = 'best-volume' | 'best-fit';

function buildRCL(
  candidates: LayerCandidate[],
  criterion: Criterion,
  delta: number,
): LayerCandidate[] {
  if (candidates.length === 0) return [];

  const sorted = [...candidates];

  if (criterion === 'best-volume') {
    sorted.sort((a, b) => {
      const stopDiff = b.stopIndex - a.stopIndex; // ← ADD: last stop first
      if (stopDiff !== 0) return stopDiff;
      return b.layerVolume - a.layerVolume;
    });
  } else {
    sorted.sort((a, b) => {
      const stopDiff = b.stopIndex - a.stopIndex; // ← ADD
      if (stopDiff !== 0) return stopDiff;
      return bestFitLessThan(a.bestFitScore, b.bestFitScore) ? -1 : 1;
    });
  }

  const rclSize = Math.max(1, Math.ceil(sorted.length * delta));
  return sorted.slice(0, rclSize);
}

// =============================================================================
// Reactive δ — paper §3.1 (Prais & Ribeiro 2000)
// =============================================================================
//
// Paper: "after a certain number of iterations the relative quality of the
// solutions obtained with each value of δ is taken into account and the
// probability of values consistently producing better solutions is
// increased."

interface ReactiveState {
  weights: number[]; // probability weight per δ value (sum = 1)
  improvements: number[]; // total improvement signal accumulated per δ
  selections: number[]; // total times each δ was chosen
}

function initReactiveState(): ReactiveState {
  const n = DELTA_VALUES.length;
  const uniform = 1 / n;
  return {
    weights: new Array(n).fill(uniform),
    improvements: new Array(n).fill(0),
    selections: new Array(n).fill(0),
  };
}

function pickDelta(state: ReactiveState): { delta: number; index: number } {
  const r = Math.random();
  let cum = 0;
  for (let i = 0; i < state.weights.length; i++) {
    cum += state.weights[i];
    if (r <= cum) {
      state.selections[i]++;
      return { delta: DELTA_VALUES[i], index: i };
    }
  }
  // Fallback (rounding errors)
  const last = DELTA_VALUES.length - 1;
  state.selections[last]++;
  return { delta: DELTA_VALUES[last], index: last };
}

function updateReactiveState(
  state: ReactiveState,
  index: number,
  improvementSignal: number,
): void {
  state.improvements[index] += improvementSignal;

  // Recompute weights: base + accumulated improvements, normalized.
  const base = 1.0;
  const raw = state.improvements.map((imp) => base + imp);
  const total = raw.reduce((s, x) => s + x, 0);
  for (let i = 0; i < state.weights.length; i++) {
    state.weights[i] = raw[i] / total;
  }
}

// =============================================================================
// Constructive phase — paper §3.1
// =============================================================================

interface ConstructiveResult {
  placed: PlacedUnit[];
  unplaced: PackUnit[];
  totalVolume: number;
}

// One pass of the constructive algorithm: fill the truck once.
// `randomize=false` runs deterministic Best-X (used by Move 1 repack).
function constructive(
  units: PackUnit[],
  truckW: number,
  truckH: number,
  truckL: number,
  criterion: Criterion,
  delta: number,
  randomize: boolean,
): ConstructiveResult {
  const placed: PlacedUnit[] = [];
  let spaces: MaximalSpace[] = [
    { x: 0, y: 0, z: 0, w: truckW, h: truckH, d: truckL },
  ];

  let remaining: PackUnit[] = [...units];

  while (remaining.length > 0 && spaces.length > 0) {
    // ← ADD: determine which stop group is currently being placed.
    //   Higher stopIndex = later delivery = must go deeper (low z, near cab).
    //   Restrict to front corners so these items never end up near the doors.
    //   stopIndex=0 (first delivery) uses all corners to fill remaining gaps.
    const currentMaxStop = remaining.reduce(
      // ← ADD
      (max, u) => Math.max(max, u.stopIndex),
      0, // ← ADD
    ); // ← ADD
    const allowedCorners: BaseCorner[] = // ← ADD
      currentMaxStop > 0 // ← ADD
        ? ['origin', 'right'] // ← ADD front-only: cab → doors
        : BASE_CORNERS; // ← ADD last stop: fill any gap

    // ← CHANGE: pass allowedCorners
    const sel = selectSpaceAndCorner(spaces, truckW, truckL, allowedCorners);
    if (!sel) break;
    const space = spaces[sel.spaceIndex];

    const remByType = groupByType(remaining);
    const allCandidates = enumerateLayers(
      remByType,
      sel,
      space,
      sel.spaceIndex,
    );

    const feasible = allCandidates.filter(
      (c) =>
        c.layerW <= space.w + EPS &&
        c.layerH <= space.h + EPS &&
        c.layerD <= space.d + EPS,
    );

    if (feasible.length === 0) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    const withSupport = feasible.filter((c) => {
      const ox = sel.growX === 1 ? space.x : space.x + space.w - c.layerW;
      const oz = sel.growZ === 1 ? space.z : space.z + space.d - c.layerD;
      return isSufficientlySupported(
        ox,
        space.y,
        oz,
        c.layerW,
        c.layerD,
        placed,
      );
    });

    if (withSupport.length === 0) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    let chosen: LayerCandidate;
    if (randomize) {
      const rcl = buildRCL(withSupport, criterion, delta);
      chosen = rcl[Math.floor(Math.random() * rcl.length)];
    } else {
      chosen = buildRCL(withSupport, criterion, 0.0001)[0];
    }

    const w = chosen.template.width_cm;
    const h = chosen.template.height_cm;
    const d = chosen.template.length_cm;

    const originX =
      sel.growX === 1 ? space.x : space.x + space.w - chosen.layerW;
    const originY = space.y;
    const originZ =
      sel.growZ === 1 ? space.z : space.z + space.d - chosen.layerD;

    const typeKey = getTypeKey(chosen.template);
    const matching: PackUnit[] = [];
    const others: PackUnit[] = [];
    for (const u of remaining) {
      if (matching.length < chosen.totalBoxes && getTypeKey(u) === typeKey) {
        matching.push(u);
      } else {
        others.push(u);
      }
    }
    if (matching.length < chosen.totalBoxes) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    let idx = 0;
    let layerPlacedOk = true;
    const placedThisLayer: PlacedUnit[] = [];
    for (let iz = 0; iz < chosen.countZ; iz++) {
      for (let iy = 0; iy < chosen.countY; iy++) {
        for (let ix = 0; ix < chosen.countX; ix++) {
          const px = originX + ix * w;
          const py = originY + iy * h;
          const pz = originZ + iz * d;
          if (
            !fitsInTruck(px, py, pz, w, h, d, truckW, truckH, truckL) ||
            collidesWith(px, py, pz, w, h, d, [...placed, ...placedThisLayer])
          ) {
            layerPlacedOk = false;
            break;
          }
          const item = matching[idx++];
          placedThisLayer.push({
            source: item.source,
            x_coordinate: px,
            y_coordinate: py,
            z_coordinate: pz,
            width_cm: w,
            height_cm: h,
            length_cm: d,
            weight_kg: item.weight_kg,
          });
        }
        if (!layerPlacedOk) break;
      }
      if (!layerPlacedOk) break;
    }

    if (!layerPlacedOk) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    placed.push(...placedThisLayer);
    remaining = others;
    spaces = updateSpaces(
      spaces,
      originX,
      originY,
      originZ,
      chosen.layerW,
      chosen.layerH,
      chosen.layerD,
    );
  }

  const totalVolume = placed.reduce((s, p) => s + volume(p), 0);
  return { placed, unplaced: remaining, totalVolume };
}

// =============================================================================
// Move 1 — paper §3.2
// =============================================================================
//
// "The first procedure starts by eliminating the last k% items in the
// solution (for instance, the last 50%), in the order described above. ...
// The removed items plus the unpacked items are then packed again using the
// deterministic constructive procedure."
//
// "We choose the value k at random from [30, 90]." (paper §3.2)
//
// Paper tries Best-Volume and Best-Fit for the repack and reports both.
// We try both and keep whichever is better.

function applyMove1(
  current: ConstructiveResult,
  truckW: number,
  truckH: number,
  truckL: number,
): ConstructiveResult {
  if (current.placed.length === 0) return current;

  const kPercent =
    MIN_DELETE_PERCENT +
    Math.floor(Math.random() * (MAX_DELETE_PERCENT - MIN_DELETE_PERCENT + 1));
  const removeCount = Math.max(
    1,
    Math.floor((current.placed.length * kPercent) / 100),
  );
  const keepCount = current.placed.length - removeCount;

  const kept = current.placed.slice(0, keepCount);
  const removed = current.placed.slice(keepCount);

  // Free pool for repack: removed-from-truck + originally-unplaced.
  const freePool: PackUnit[] = [
    ...removed.map((p) => ({
      source: p.source,
      width_cm: p.width_cm,
      height_cm: p.height_cm,
      length_cm: p.length_cm,
      weight_kg: p.weight_kg,
      stopIndex: (p.source as any).stopIndex ?? 0,
    })),
    ...current.unplaced,
  ];

  // Re-pack: kept items are immobile obstacles; free pool items are placed
  // around them. Rebuild the space list from the kept set.
  let spaces: MaximalSpace[] = [
    { x: 0, y: 0, z: 0, w: truckW, h: truckH, d: truckL },
  ];
  for (const p of kept) {
    spaces = updateSpaces(
      spaces,
      p.x_coordinate,
      p.y_coordinate,
      p.z_coordinate,
      p.width_cm,
      p.height_cm,
      p.length_cm,
    );
  }

  // Try Best-Volume repack
  const bv = repackInto(
    kept,
    freePool,
    spaces,
    truckW,
    truckH,
    truckL,
    'best-volume',
  );
  // Try Best-Fit repack
  const bf = repackInto(
    kept,
    freePool,
    spaces,
    truckW,
    truckH,
    truckL,
    'best-fit',
  );

  // Pick the better repack result
  const move1Result =
    bv.placed.length > bf.placed.length ||
    (bv.placed.length === bf.placed.length && bv.totalVolume > bf.totalVolume)
      ? bv
      : bf;

  // Accept move only if it improves on `current` (paper §3.2: "A move is
  // considered to improve the solution if the total volume of boxes packed
  // into the bins is increased").
  if (
    move1Result.placed.length > current.placed.length ||
    (move1Result.placed.length === current.placed.length &&
      move1Result.totalVolume > current.totalVolume + EPS)
  ) {
    return move1Result;
  }
  return current;
}

// Repack helper: kept items + free pool, with spaces pre-built around kept.
function repackInto(
  kept: PlacedUnit[],
  freePool: PackUnit[],
  initialSpaces: MaximalSpace[],
  truckW: number,
  truckH: number,
  truckL: number,
  criterion: Criterion,
): ConstructiveResult {
  const placed: PlacedUnit[] = [...kept];
  let spaces = [...initialSpaces];
  let remaining = [...freePool];

  while (remaining.length > 0 && spaces.length > 0) {
    // ← ADD: same corner restriction as constructive
    const currentMaxStop = remaining.reduce(
      // ← ADD
      (max, u) => Math.max(max, u.stopIndex),
      0, // ← ADD
    ); // ← ADD
    const allowedCorners: BaseCorner[] = // ← ADD
      currentMaxStop > 0 // ← ADD
        ? ['origin', 'right'] // ← ADD
        : BASE_CORNERS; // ← ADD

    // ← CHANGE: pass allowedCorners
    const sel = selectSpaceAndCorner(spaces, truckW, truckL, allowedCorners);
    if (!sel) break;
    const space = spaces[sel.spaceIndex];

    const remByType = groupByType(remaining);
    const candidates = enumerateLayers(remByType, sel, space, sel.spaceIndex);
    const feasible = candidates.filter(
      (c) =>
        c.layerW <= space.w + EPS &&
        c.layerH <= space.h + EPS &&
        c.layerD <= space.d + EPS,
    );

    if (feasible.length === 0) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    const withSupport = feasible.filter((c) => {
      const ox = sel.growX === 1 ? space.x : space.x + space.w - c.layerW;
      const oz = sel.growZ === 1 ? space.z : space.z + space.d - c.layerD;
      return isSufficientlySupported(
        ox,
        space.y,
        oz,
        c.layerW,
        c.layerD,
        placed,
      );
    });

    if (withSupport.length === 0) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    const chosen = buildRCL(withSupport, criterion, 0.0001)[0];
    const w = chosen.template.width_cm;
    const h = chosen.template.height_cm;
    const d = chosen.template.length_cm;
    const originX =
      sel.growX === 1 ? space.x : space.x + space.w - chosen.layerW;
    const originY = space.y;
    const originZ =
      sel.growZ === 1 ? space.z : space.z + space.d - chosen.layerD;

    const typeKey = getTypeKey(chosen.template);
    const matching: PackUnit[] = [];
    const others: PackUnit[] = [];
    for (const u of remaining) {
      if (matching.length < chosen.totalBoxes && getTypeKey(u) === typeKey) {
        matching.push(u);
      } else {
        others.push(u);
      }
    }
    if (matching.length < chosen.totalBoxes) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    let idx = 0;
    let ok = true;
    const layerPlaced: PlacedUnit[] = [];
    for (let iz = 0; iz < chosen.countZ && ok; iz++) {
      for (let iy = 0; iy < chosen.countY && ok; iy++) {
        for (let ix = 0; ix < chosen.countX && ok; ix++) {
          const px = originX + ix * w;
          const py = originY + iy * h;
          const pz = originZ + iz * d;
          if (
            !fitsInTruck(px, py, pz, w, h, d, truckW, truckH, truckL) ||
            collidesWith(px, py, pz, w, h, d, [...placed, ...layerPlaced])
          ) {
            ok = false;
            break;
          }
          const item = matching[idx++];
          layerPlaced.push({
            source: item.source,
            x_coordinate: px,
            y_coordinate: py,
            z_coordinate: pz,
            width_cm: w,
            height_cm: h,
            length_cm: d,
            weight_kg: item.weight_kg,
          });
        }
      }
    }

    if (!ok) {
      spaces = spaces.filter((_, i) => i !== sel.spaceIndex);
      continue;
    }

    placed.push(...layerPlaced);
    remaining = others;
    spaces = updateSpaces(
      spaces,
      originX,
      originY,
      originZ,
      chosen.layerW,
      chosen.layerH,
      chosen.layerD,
    );
  }

  const totalVolume = placed.reduce((s, p) => s + volume(p), 0);
  return { placed, unplaced: remaining, totalVolume };
}

// =============================================================================
// Main entry — GRASP outer loop
// =============================================================================

export function graspVnd(items: ShipmentItems[], truck: Truck) {
  const truckW = Number(truck.width_cm);
  const truckH = Number(truck.height_cm);
  const truckL = Number(truck.length_cm);
  const truckVolume = truckW * truckH * truckL;

  // One PackUnit per physical instance. Processor expands quantity upstream.
  const allUnits: PackUnit[] = items.map((it) => ({
    source: it,
    width_cm: Number(it.width_cm),
    height_cm: Number(it.height_cm),
    length_cm: Number(it.length_cm),
    weight_kg: Number(it.weight_kg ?? 0),
    stopIndex: (it as any).stopIndex ?? 0,
  }));

  // Filter items that don't fit individually
  const trivialUnplaced: PackUnit[] = [];
  const candidates: PackUnit[] = [];
  for (const u of allUnits) {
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

  // Reactive δ state
  const reactive = initReactiveState();

  // Best result tracker
  let best: ConstructiveResult = {
    placed: [],
    unplaced: candidates,
    totalVolume: 0,
  };

  // Cold-start: round-robin through all 9 δ values once, so each δ is sampled
  // before reactive weights start adjusting. This prevents any single early-
  // iteration δ from dominating the weight distribution.
  const COLD_START = DELTA_VALUES.length;

  for (let iter = 1; iter <= MAX_ITERATIONS; iter++) {
    // δ selection: round-robin during cold-start, reactive afterward
    let delta: number;
    let deltaIdx: number;
    if (iter <= COLD_START) {
      deltaIdx = iter - 1;
      delta = DELTA_VALUES[deltaIdx];
      reactive.selections[deltaIdx]++;
    } else {
      const picked = pickDelta(reactive);
      delta = picked.delta;
      deltaIdx = picked.index;
    }

    // Alternate criterion per iteration (paper §3.2: Move 1 tested with both)
    const criterion: Criterion = iter % 2 === 0 ? 'best-volume' : 'best-fit';

    // Constructive phase (randomized via δ)
    let result = constructive(
      candidates,
      truckW,
      truckH,
      truckL,
      criterion,
      delta,
      true,
    );

    // Improvement phase: Move 1 (the only one well-defined for single-bin)
    result = applyMove1(result, truckW, truckH, truckL);

    // Update best
    const improved =
      result.placed.length > best.placed.length ||
      (result.placed.length === best.placed.length &&
        result.totalVolume > best.totalVolume + EPS);

    let signal = 0;
    if (improved) {
      const countDelta = result.placed.length - best.placed.length;
      if (countDelta > 0) {
        signal = countDelta * 100;
      } else {
        signal = Math.min(50, (result.totalVolume - best.totalVolume) / 1e5);
      }
      best = result;
    }

    // Reactive update (after cold-start)
    if (iter > COLD_START) {
      updateReactiveState(reactive, deltaIdx, signal);
    } else if (improved) {
      reactive.improvements[deltaIdx] += signal;
    }
    if (iter === COLD_START) {
      // First reactive recompute, using accumulated improvement signals
      updateReactiveState(reactive, 0, 0);
    }
  }

  const allUnplaced = [...trivialUnplaced, ...best.unplaced];
  return formatResult(best.placed, allUnplaced, truckVolume);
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
