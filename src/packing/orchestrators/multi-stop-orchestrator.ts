// =============================================================================
// Multi-Stop LIFO Orchestrator — Lightweight (no zoning, no fallback)
//
// Purpose:
//   Wraps any paper-faithful single-stop packing algorithm to produce
//   multi-stop packings. No zone partitioning. The orchestrator sorts items
//   by stopIndex descending and feeds them to the algorithm as one flat
//   list against the full truck. The algorithm's natural fill-from-origin
//   bias places later-delivery items deeper in the truck and earlier-
//   delivery items closer to the door.
//
// LIFO compliance is NOT guaranteed by construction:
//   The algorithms don't know about delivery order. Vertical stacking
//   (later-delivery item on top of earlier-delivery item) and edge cases
//   in horizontal placement can produce LIFO violations. These are
//   reported by the post-hoc LIFO validator that runs alongside the
//   other validators (support, fragility, CoG) in the algorithm
//   comparison view. The orchestrator does not gate on validator results
//   — it returns the algorithm's output as-is.
//
// Why this is paper-faithful:
//   The algorithm sees one truck and one item list, exactly the shape the
//   papers specify. No sub-trucks, no preplaced items, no constraint
//   injection. Identical to single-stop benchmarking against OR-Library
//   instances, but with items pre-sorted by stop.
//
// Real-world analogy:
//   Imagine telling the loaders "load this stuff in this order, the
//   driver knows what to grab at each stop." No chalk lines on the floor.
//   The natural tendency to fill the back of the truck first means later-
//   delivery items end up at the back, but there's no physical wall
//   preventing a stop-2 item from sitting on top of a stop-1 item if
//   that's where the algorithm wants to put it.
//
// Trade-off (documented in thesis):
//   This produces denser, more natural-looking packings than strict zoning,
//   but cannot guarantee LIFO compliance. The benchmark dataset includes
//   per-algorithm LIFO violation counts so the trade-off is quantifiable
//   in the results section.
// =============================================================================

import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
import { RouteStop } from 'src/routing/entities/routing-result.entity';

// ----- Type contracts (must match the algorithms' return shape) --------------

export interface PlacedItemRecord {
  item: ShipmentItems;
  x_coordinate: number;
  y_coordinate: number;
  z_coordinate: number;
  width_cm: number;
  height_cm: number;
  length_cm: number;
}

export interface UnplacedItemRecord {
  item: ShipmentItems;
}

export interface PackingResult {
  placedItems: PlacedItemRecord[];
  unplacedItems: UnplacedItemRecord[];
  usedVolumePercent: number;
  wastedVolumePercent: number;
}

// Algorithm function signature: takes items and a truck, returns a packing
// result. Identical to single-stop benchmarking; the orchestrator imposes
// no orchestrator-specific machinery on the algorithm.
export type AlgorithmFn = (
  items: ShipmentItems[],
  truck: Truck,
) => PackingResult;

// Internal type for the runtime metadata the packing processor attaches.
type ItemWithStop = ShipmentItems & { stopIndex?: number };

// =============================================================================
// Main entry point
// =============================================================================

export function orchestrateMultiStop(
  algorithm: AlgorithmFn,
  expandedItems: ShipmentItems[],
  truck: Truck,
  stopSequence: RouteStop[],
): PackingResult {
  // ----- Single-stop fast path ----------------------------------------------
  //
  // No multi-stop ordering exists with zero or one stops. Pass through to
  // the algorithm directly with the full truck. Identical to OR-Library
  // single-bin benchmarking behavior.
  if (stopSequence.length <= 1) {
    return algorithm(expandedItems, truck);
  }

  // ----- Lightweight multi-stop pass ----------------------------------------
  //
  // Sort items by stopIndex DESCENDING. Latest-delivery items go first in
  // the input list, earliest-delivery items last. The algorithm's natural
  // tendency to fill from origin outward (placing the first-received items
  // at low z, later items at higher z) creates an emergent LIFO ordering
  // along the depth axis.
  //
  // Stable sort preserves any within-stop ordering already present in the
  // input. This matters because the upstream packing processor may have
  // applied its own priority sort within each stop (e.g., heaviest first,
  // most fragile last) and the algorithm uses input order as a tiebreaker
  // in some scoring rules.
  //
  // Exception: items missing stopIndex metadata default to stopIndex 0
  // (treated as first delivery). In practice every item should have
  // stopIndex attached by the packing processor before reaching here;
  // the fallback exists only to avoid crashes during early integration
  // testing.
  const sortedItems = [...expandedItems].sort((a, b) => {
    const stopA = (a as ItemWithStop).stopIndex ?? 0;
    const stopB = (b as ItemWithStop).stopIndex ?? 0;
    return stopB - stopA;
  });

  // Single algorithm invocation against the full truck. The algorithm
  // receives a flat sorted list and packs without any awareness of the
  // multi-stop structure. Coordinates returned are already in truck-
  // absolute space — no translation needed.
  return algorithm(sortedItems, truck);
}
