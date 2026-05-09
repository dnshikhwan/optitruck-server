// src/packing/validators/support.validator.ts

import { PlacedItemForValidation, overlapArea2D } from './types';

export interface SupportResult {
  ok: boolean;
  avgSupportRatio: number;
  unsupportedItemIds: string[];
}

// Floating-point tolerance for "touching" checks. Items whose y values are
// within 0.01cm (0.1mm) are considered to be in contact. Needed because
// decimal arithmetic in TypeORM/JS may introduce tiny errors.
const CONTACT_EPSILON = 0.01;

export function validateSupport(
  placedItems: PlacedItemForValidation[],
  supportThreshold: number = 0.7,
): SupportResult {
  // Analogy: imagine each box is a person standing on a balance board. As long
  // as at least 70% of their feet are on solid ground, they can stand stably.
  // Less than that and they tip. The threshold is your stability margin —
  // 0.7 is common in warehouse logistics; you can tighten to 0.9 for fragile
  // loads or loosen to 0.5 if your algorithm needs more placement freedom.

  const unsupported: string[] = [];
  let ratioSum = 0;

  for (const item of placedItems) {
    // Floor contact: y = 0 means sitting on the truck bed, always fully supported.
    if (item.y <= CONTACT_EPSILON) {
      ratioSum += 1.0;
      continue;
    }

    const baseArea = item.width_cm * item.length_cm;
    let supportedArea = 0;

    // Find every other item whose top face is at exactly item's bottom y.
    // Their xy footprint overlap with item contributes to support.
    for (const supporter of placedItems) {
      if (supporter.id === item.id) continue;

      const supporterTopY = supporter.y + supporter.height_cm;
      // Use an absolute difference check so we're immune to rounding.
      if (Math.abs(supporterTopY - item.y) > CONTACT_EPSILON) continue;

      supportedArea += overlapArea2D(item, supporter);
    }

    // Cap at 1.0 to handle edge cases where multiple supporters' overlap
    // arithmetic slightly exceeds the base area due to adjacency.
    const ratio = Math.min(supportedArea / baseArea, 1.0);
    ratioSum += ratio;

    if (ratio < supportThreshold) {
      unsupported.push(item.id);
    }
  }

  const avgSupportRatio =
    placedItems.length > 0 ? ratioSum / placedItems.length : 1.0;

  return {
    ok: unsupported.length === 0,
    avgSupportRatio,
    unsupportedItemIds: unsupported,
  };
}
