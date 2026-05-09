// src/packing/validators/types.ts

import { FragilityLevel } from 'src/shipments/entities/shipment_items.entity';

export interface PlacedItemForValidation {
  // Unique identifier for logging/reporting. Use shipmentItemId + instanceIndex
  // to distinguish multiple copies of the same item (quantity > 1).
  id: string;

  // Position of the near-cab, bottom-left corner of the box.
  x: number;
  y: number;
  z: number;

  // Post-rotation dimensions along each axis.
  // width_cm is the x extent, height_cm the y extent, length_cm the z extent.
  width_cm: number;
  height_cm: number;
  length_cm: number;

  // Needed by CoG and fragility validators.
  weight_kg: number;

  // Needed by LIFO validator.
  stop_index: number;

  // Needed by fragility validator.
  is_stackable: boolean;
  fragility: FragilityLevel;
  max_stack_weight_kg: number | null;
}

// Small geometric helpers used by multiple validators.
// Exported so the validators can share them without re-importing from each other.

export function overlaps1D(
  a1: number,
  a2: number,
  b1: number,
  b2: number,
): boolean {
  // Strict-less-than on both sides means touching edges do NOT count as overlap.
  // That's the right behavior for xy footprint checks (two boxes sitting side by
  // side at x=100 and x=200 with width 100 each should not be considered overlapping).
  return a1 < b2 && b1 < a2;
}

export function overlapArea2D(
  a: { x: number; z: number; width_cm: number; length_cm: number },
  b: { x: number; z: number; width_cm: number; length_cm: number },
): number {
  // Compute the area of the rectangle where A and B overlap in the x-z plane
  // (the "footprint" plane, since y is the vertical gravity axis).
  // Math.max(0, ...) clamps negative results to zero when there's no overlap.
  const xOverlap = Math.max(
    0,
    Math.min(a.x + a.width_cm, b.x + b.width_cm) - Math.max(a.x, b.x),
  );
  const zOverlap = Math.max(
    0,
    Math.min(a.z + a.length_cm, b.z + b.length_cm) - Math.max(a.z, b.z),
  );
  return xOverlap * zOverlap;
}
