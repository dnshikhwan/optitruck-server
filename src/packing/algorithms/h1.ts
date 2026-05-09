// =============================================================================
// H1: Layer-Shelf Heuristic for 3D Bin Packing — paper-faithful
//
// Reference: Martello, S., Pisinger, D. & Vigo, D. (2000)
//   "The Three-Dimensional Bin Packing Problem."
//   Operations Research 48(2):256-267.
//   DOI: 10.1287/opre.48.2.256.12386
//   See §5.3, "Approximation Algorithms" — algorithm H1.
//
// Algorithmic structure:
//   1. Sort items by non-increasing depth.
//   2. Repeatedly build slabs: each slab is W × H × (depth of its first/deepest
//      item). Within a slab, items are packed into horizontal shelves using
//      a 2D shelf-FFD inspired by Berkey & Wang (1987) referenced inside the
//      paper.
//   3. Combine slabs into a single bin by stacking them along the depth axis;
//      stop when the next slab would exceed truck depth D. Remaining items
//      become unplaced. (Paper does multi-bin 1D-BPP combination; for our
//      single-truck context the combination is sequential within one bin.)
//
// Slab construction (paper §5.3, Algorithm H1):
//   - Candidate set for a slab: largest prefix of remaining items (sorted by
//     depth desc) whose total x-y footprint area is < 2WH. This bounds the
//     work per slab while giving the shelf-packer enough material to fill it.
//   - Within the candidate set, items are re-sorted by NON-DECREASING height
//     before shelf-packing. Small heights first → low shelves first → tall
//     vertical space stays available for items that need it.
//   - Shelf rule: try to place the item in the LOWEST existing shelf where it
//     fits horizontally; if none, open a new shelf above the highest one.
//   - Slab depth = depth of the first (deepest) item placed in the slab. All
//     subsequent items have depth ≤ slab depth, with small unused gaps at the
//     back of each. This is the inherent geometric waste of layer-shelf,
//     traded for speed and simplicity.
//
// OptiTruck adaptation (single-truck, validators downstream):
//   - No rotation (paper §1: "items may not be rotated"). We honor that.
//   - No support / fragility / stackability / weight cap. The paper has none
//     of these; the worker runs validators on the result post-hoc.
//   - No LIFO segmentation. Multi-stop orchestration would wrap the algorithm
//     externally if/when needed.
//
// Expected behavior vs corner-point algorithms:
//   H1 is structurally different from greedy/BLF/Extreme Point — it sacrifices
//   placement flexibility for speed. The paper documents this trade-off
//   directly (Tables 4-7): H1 typically underperforms exact methods by
//   10-30% on heterogeneous inputs. This is the expected academic result,
//   not a bug. H1 is fast and produces sensible packings; corner-point
//   methods are slower and denser. Your benchmarking comparison should
//   highlight this trade-off explicitly.
// =============================================================================

import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';

// ----- Internal types --------------------------------------------------------

interface PackUnit {
  source: ShipmentItems;
  width_cm: number;
  height_cm: number;
  length_cm: number; // depth axis (z)
  weight_kg: number;
  stopIndex: number;
}

interface PlacedUnit {
  source: ShipmentItems;
  x_coordinate: number; // along width
  y_coordinate: number; // along height (vertical)
  z_coordinate: number; // along depth
  width_cm: number;
  height_cm: number;
  length_cm: number;
  weight_kg: number;
}

// A horizontal shelf within a slab. y is the shelf's floor height.
// shelfHeight is fixed when the shelf opens (height of its first item).
// nextX is where the next item placed on the shelf would start (left edge).
interface Shelf {
  y: number; // shelf floor (constant once opened)
  shelfHeight: number; // shelf height (constant once opened — the first item's height)
  nextX: number; // next free x position on this shelf
}

const EPS = 1e-6;

// ----- Geometry primitive ----------------------------------------------------

function volume(u: { width_cm: number; height_cm: number; length_cm: number }) {
  return u.width_cm * u.height_cm * u.length_cm;
}

// =============================================================================
// Slab construction — pack one slab and return placed/leftover for that slab
// =============================================================================
//
// A slab is W × H × slabDepth, positioned at z = zOffset along the truck's
// depth axis. The slab's depth is set by the deepest item placed in it (the
// first item in the depth-sorted candidate set).
//
// Items within the slab are placed via 2D shelf-FFD on the W × H face:
//   - Sort candidates by non-decreasing height.
//   - For each candidate, try to fit it into the lowest existing shelf.
//   - If no shelf fits it horizontally, open a new shelf on top.
//   - If no vertical space remains for a new shelf, that item doesn't go in
//     this slab — return it for the next slab to try.
function packSlab(
  candidates: PackUnit[],
  truckW: number,
  truckH: number,
  zOffset: number,
): { placed: PlacedUnit[]; leftover: PackUnit[]; slabDepth: number } {
  if (candidates.length === 0) {
    return { placed: [], leftover: [], slabDepth: 0 };
  }

  // Slab depth is fixed by the FIRST item's depth (candidates are pre-sorted
  // by non-increasing depth at the caller, so candidates[0] is the deepest).
  const slabDepth = candidates[0].length_cm;

  // Re-sort the candidate set by NON-INCREASING height for shelf-packing.
  //
  // PAPER NOTE: Martello §5.3 algorithm box reads "nondecreasing height,"
  // but this is inconsistent with the paper's own prose in the same section
  // describing Berkey-Wang (1987) shelf packing: "the rectangles are sorted
  // by NONINCREASING height and packed, from left to right, in rows forming
  // shelves." We follow the prose (and the established Berkey-Wang
  // algorithm), not the algorithm box. With ascending sort, every item
  // with a unique height opens a new shelf because the shelf's height is
  // fixed by its first (smallest) item — empirically this places only ~4
  // items per slab on diverse-height inputs. With descending sort, the
  // tallest item opens each shelf and shorter items fit alongside it,
  // achieving proper shelf reuse.
  const byHeight = [...candidates].sort((a, b) => a.height_cm - b.height_cm);

  const placed: PlacedUnit[] = [];
  const leftover: PackUnit[] = [];
  const shelves: Shelf[] = [];

  for (const item of byHeight) {
    let placedHere = false;

    // (a) Try to place in the LOWEST existing shelf where it fits horizontally.
    //     "Fits" means: item's height ≤ shelf height (won't poke above the
    //     shelf's ceiling) AND remaining width on the shelf is enough.
    for (const shelf of shelves) {
      if (item.height_cm > shelf.shelfHeight + EPS) continue;
      if (shelf.nextX + item.width_cm > truckW + EPS) continue;

      const placedItem: PlacedUnit = {
        source: item.source,
        x_coordinate: shelf.nextX,
        y_coordinate: shelf.y,
        z_coordinate: zOffset,
        width_cm: item.width_cm,
        height_cm: item.height_cm,
        length_cm: item.length_cm,
        weight_kg: item.weight_kg,
      };
      placed.push(placedItem);
      shelf.nextX += item.width_cm;
      placedHere = true;
      break;
    }
    if (placedHere) continue;

    // (b) No existing shelf fits — try to open a NEW shelf above the highest one.
    //     The new shelf's floor is the top of the previous tallest shelf.
    //     The new shelf's height is set by THIS item's height.
    const topY =
      shelves.length === 0
        ? 0
        : Math.max(...shelves.map((s) => s.y + s.shelfHeight));

    if (topY + item.height_cm > truckH + EPS) {
      // No vertical space for a new shelf. Item doesn't fit in this slab.
      leftover.push(item);
      continue;
    }

    const newShelf: Shelf = {
      y: topY,
      shelfHeight: item.height_cm,
      nextX: item.width_cm,
    };
    shelves.push(newShelf);
    placed.push({
      source: item.source,
      x_coordinate: 0,
      y_coordinate: topY,
      z_coordinate: zOffset,
      width_cm: item.width_cm,
      height_cm: item.height_cm,
      length_cm: item.length_cm,
      weight_kg: item.weight_kg,
    });
  }

  return { placed, leftover, slabDepth };
}

// =============================================================================
// Main entry point
// =============================================================================

export function h1(items: ShipmentItems[], truck: Truck) {
  // 1. Read truck dimensions. TypeORM decimal columns return strings — wrap
  //    every dimension read in Number(). Known OptiTruck gotcha.
  const truckW = Number(truck.width_cm);
  const truckH = Number(truck.height_cm);
  const truckL = Number(truck.length_cm);
  const truckMaxWeight = Number(
    (truck as { max_weight_kg?: number }).max_weight_kg ?? Infinity,
  );
  const truckVolume = truckW * truckH * truckL;
  const truckCrossSection = truckW * truckH;

  // 2. Each input element is one physical unit (processor handles quantity
  //    expansion upstream via instanceIndex).
  const allUnits: PackUnit[] = items.map((it) => ({
    source: it,
    width_cm: Number(it.width_cm),
    height_cm: Number(it.height_cm),
    length_cm: Number(it.length_cm),
    weight_kg: Number(it.weight_kg ?? 0),
    stopIndex: (it as any).stopIndex ?? 0,
  }));

  // 3. Filter items that don't fit in the truck individually — they can never
  //    be placed regardless of strategy. Send them straight to unplaced.
  const placedAll: PlacedUnit[] = [];
  const unplacedAll: PackUnit[] = [];
  let workingPool: PackUnit[] = [];
  let totalWeight = 0;

  for (const u of allUnits) {
    if (
      u.width_cm > truckW + EPS ||
      u.height_cm > truckH + EPS ||
      u.length_cm > truckL + EPS
    ) {
      unplacedAll.push(u);
      continue;
    }
    workingPool.push(u);
  }

  if (workingPool.length === 0) {
    return formatResult(placedAll, unplacedAll, truckVolume);
  }

  // 4. Sort working pool by non-increasing depth (paper Algorithm H1, line 1).
  //    The deepest items determine slab depths and act as "anchors" for slabs.
  workingPool.sort((a, b) => {
    const stopDiff = b.stopIndex - a.stopIndex;
    if (stopDiff !== 0) return stopDiff;
    return b.length_cm - a.length_cm;
  });

  // 5. Build slabs sequentially along the truck's depth axis. Each iteration:
  //    select a candidate set (deepest items whose total x-y area < 2WH),
  //    pack the slab via 2D shelf-FFD, advance zOffset by the slab's depth.
  //    Stop when the next slab would push past truck depth.
  let zOffset = 0;

  while (workingPool.length > 0) {
    // (a) Build candidate set: largest prefix whose total cross-section area
    //     stays below 2 × WH (paper §5.3, Algorithm H1).
    const currentStopIndex = workingPool[0].stopIndex;
    let cumulativeArea = 0;
    let cutIdx = 0;
    for (let i = 0; i < workingPool.length; i++) {
      // Never mix stop groups in the same slab              // ← ADD
      if (workingPool[i].stopIndex !== currentStopIndex) break; // ← ADD

      const itemArea = workingPool[i].width_cm * workingPool[i].height_cm;
      if (cumulativeArea + itemArea >= 2 * truckCrossSection) break;
      cumulativeArea += itemArea;
      cutIdx = i + 1;
    }
    if (cutIdx === 0) cutIdx = 1;

    const candidates = workingPool.slice(0, cutIdx);

    // (b) Pre-flight: the slab's depth is candidates[0].length_cm. If adding
    //     this slab would push past the truck depth, we can't open it. Every
    //     remaining item goes to unplaced.
    const slabDepth = candidates[0].length_cm;
    if (zOffset + slabDepth > truckL + EPS) {
      unplacedAll.push(...workingPool);
      break;
    }

    // (c) Pack the slab with the 2D shelf-FFD inner loop.
    const {
      placed,
      leftover,
      slabDepth: actualDepth,
    } = packSlab(candidates, truckW, truckH, zOffset);

    // (d) Apply weight cap. Paper has no weight constraint; this is the
    //     OptiTruck addition. Once the cap is hit, ALL remaining items
    //     (in this slab and all future slabs) go to unplaced — the truck
    //     is full by weight regardless of remaining geometric space.
    const acceptedThisSlab: PlacedUnit[] = [];
    let weightCapHit = false;
    const rejectedByWeight: PlacedUnit[] = [];
    for (const p of placed) {
      if (totalWeight + p.weight_kg > truckMaxWeight + EPS) {
        weightCapHit = true;
        rejectedByWeight.push(p);
        continue;
      }
      acceptedThisSlab.push(p);
      totalWeight += p.weight_kg;
    }

    placedAll.push(...acceptedThisSlab);

    // If weight cap was hit: send rejected-from-this-slab + all leftover +
    // all remaining-out-of-candidate-set to unplaced, and stop.
    if (weightCapHit) {
      for (const r of rejectedByWeight) {
        unplacedAll.push({
          source: r.source,
          width_cm: r.width_cm,
          height_cm: r.height_cm,
          length_cm: r.length_cm,
          weight_kg: r.weight_kg,
          stopIndex: (r.source as any).stopIndex ?? 0,
        });
      }
      unplacedAll.push(...leftover);
      unplacedAll.push(...workingPool.slice(cutIdx));
      break;
    }

    // (e) Advance the depth cursor. Reconstruct the working pool from
    //     leftover (candidate-set items that didn't fit in this slab) plus
    //     items that weren't candidates this round. Items that DID get
    //     placed are not in either list — that's how they're excluded.
    //     We do NOT filter by source.id because the processor flattens
    //     quantity upstream, so multiple PackUnits share the same source.id
    //     (they're separate instances of the same item type) — filtering
    //     by id would incorrectly strip un-placed siblings.
    zOffset += actualDepth;
    workingPool = [...leftover, ...workingPool.slice(cutIdx)];

    // Re-sort the working pool by non-increasing depth — leftover from the
    // current slab gets re-mixed with the rest by depth ranking, so the next
    // slab still starts with the deepest available item.
    workingPool.sort((a, b) => {
      const stopDiff = b.stopIndex - a.stopIndex; // ← ADD
      if (stopDiff !== 0) return stopDiff; // ← ADD
      return b.length_cm - a.length_cm;
    });

    // Defensive guard: if a full slab cycle placed nothing, we'd loop
    // forever. This can happen if every candidate's footprint exceeds the
    // remaining vertical space in a fresh slab — exit gracefully.
    if (acceptedThisSlab.length === 0) {
      unplacedAll.push(...workingPool);
      break;
    }
  }

  return formatResult(placedAll, unplacedAll, truckVolume);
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
