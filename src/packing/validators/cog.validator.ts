// src/packing/validators/cog.validator.ts

import { PlacedItemForValidation } from './types';

export interface CogResult {
  ok: boolean;
  cogRatio: number;
}

export function validateCog(
  placedItems: PlacedItemForValidation[],
  truckLengthCm: number,
  cogMinRatio: number,
  cogMaxRatio: number,
): CogResult {
  // Analogy: picture the loaded truck as a seesaw with the pivot in the middle.
  // If all the heavy stuff is on one side, the truck tilts and the axles get
  // unevenly loaded. The CoG ratio tells you where the "balance point" of the
  // cargo sits along the length of the cargo bay, expressed as a fraction
  // (0 = cab wall, 1 = door). Acceptable is usually 0.35 to 0.65 — the middle
  // third of the cargo bay.

  let totalWeight = 0;
  let weightedZSum = 0;

  for (const item of placedItems) {
    // The center of the box is at z + length_cm / 2, which is where you'd
    // imagine its weight concentrated as a point mass.
    const centerZ = item.z + item.length_cm / 2;
    totalWeight += item.weight_kg;
    weightedZSum += item.weight_kg * centerZ;
  }

  // Edge case: empty truck has no CoG. Treat as ok with a neutral ratio.
  if (totalWeight === 0) {
    return { ok: true, cogRatio: 0.5 };
  }

  // Weighted average z position of all mass, as a fraction of the cargo length.
  const cogZ = weightedZSum / totalWeight;
  const cogRatio = cogZ / truckLengthCm;

  const ok = cogRatio >= cogMinRatio && cogRatio <= cogMaxRatio;

  return { ok, cogRatio };
}
