// src/packing/validators/fragility.validator.ts

import { FragilityLevel } from 'src/shipments/entities/shipment_items.entity';
import { PlacedItemForValidation, overlapArea2D } from './types';

export interface FragilityResult {
  ok: boolean;
  violations: number;
  violatingItemIds: string[];
}

// If max_stack_weight_kg is null, fall back to this multiple of the item's
// own weight as a heuristic. An item can bear up to N times its own weight.
// 2.0 is a conservative, common default for generic cartons.
const DEFAULT_STACK_WEIGHT_MULTIPLIER = 2.0;

export function validateFragility(
  placedItems: PlacedItemForValidation[],
): FragilityResult {
  // Analogy: stacking boxes is like building a human pyramid. Everyone has a
  // max weight they can hold on their shoulders. Some people say "not me"
  // (is_stackable = false). Others say "anything but metal" (fragility HIGH).
  // If someone's actual load exceeds their limit, the pyramid collapses.

  const violations: string[] = [];

  for (const base of placedItems) {
    const loadAbove = computeWeightAbove(base, placedItems);

    // Rule 1: some items refuse any load. If anything is above, violation.
    if (!base.is_stackable && loadAbove > 0) {
      violations.push(base.id);
      continue;
    }

    // Rule 2: highest fragility also means no stacking allowed.
    // This catches cases where is_stackable wasn't explicitly set to false but
    // the item is too delicate to bear weight (lab instruments, glassware).
    if (base.fragility === FragilityLevel.HIGH && loadAbove > 0) {
      violations.push(base.id);
      continue;
    }

    // Rule 3: respect the declared max stacking weight, or fall back to heuristic.
    const maxLoad =
      base.max_stack_weight_kg ??
      base.weight_kg * DEFAULT_STACK_WEIGHT_MULTIPLIER;

    if (loadAbove > maxLoad) {
      violations.push(base.id);
    }
  }

  return {
    ok: violations.length === 0,
    violations: violations.length,
    violatingItemIds: violations,
  };
}

function computeWeightAbove(
  base: PlacedItemForValidation,
  all: PlacedItemForValidation[],
): number {
  // Sum the weight of every item whose footprint overlaps the base's footprint
  // AND whose bottom is at or above the base's top. This captures the full
  // cumulative load bearing on this item — not just the item directly on top
  // but everything in the column above it.

  let total = 0;
  const baseTop = base.y + base.height_cm;

  for (const candidate of all) {
    if (candidate.id === base.id) continue;
    if (candidate.y < baseTop) continue; // candidate's bottom is below base's top

    // Only items whose footprint actually overlaps ours contribute to the load.
    // If a box sits on a neighboring column, it's not pressing on us.
    const sharedArea = overlapArea2D(base, candidate);
    if (sharedArea > 0) {
      total += candidate.weight_kg;
    }
  }

  return total;
}
