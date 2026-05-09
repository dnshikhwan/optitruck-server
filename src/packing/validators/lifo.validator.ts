// src/packing/validators/lifo.validator.ts

import { DoorSide } from 'src/trucks/entities/truck.entity';
import { PlacedItemForValidation, overlaps1D } from './types';

export interface LifoResult {
  ok: boolean;
  violations: number;
  violatingPairs: Array<{
    blockerId: string;
    blockedId: string;
    reason: 'horizontal' | 'vertical';
  }>;
}

export function validateLifo(
  placedItems: PlacedItemForValidation[],
  doorSide: DoorSide,
): LifoResult {
  // Analogy: think of each item in the truck as a passenger on a bus with
  // multiple stops. A passenger getting off at stop 2 should not have someone
  // going to stop 5 in their way — they shouldn't have to step over them
  // (vertical block) or wait for them to move out of the aisle (horizontal
  // block) when the bus reaches stop 2.
  //
  // LIFO compliance means a LATER-delivery item must NEVER be positioned
  // such that extracting an EARLIER-delivery item would require disturbing
  // the later-delivery one. This has two physical realizations:
  //
  //   1. Horizontal blocking: later-stop item is between an earlier-stop
  //      item and the door, in the same vertical column. To slide the
  //      earlier item out, you'd have to move the later item first.
  //
  //   2. Vertical blocking: later-stop item sits on top of an earlier-stop
  //      item. To lift the earlier item out, you'd have to remove the later
  //      item first.
  //
  // The reverse — earlier-delivery on top of or in front of later-delivery
  // — is FINE. The earlier item gets removed first at its stop, and the
  // later item below/behind stays in place for its delivery. That's the
  // correct LIFO orientation.

  const violatingPairs: LifoResult['violatingPairs'] = [];

  // Double loop over all pairs. O(n²) is fine for FYP-scale inputs (< 1000
  // items). If optimization is needed, spatial hashing reduces this.
  for (const blocker of placedItems) {
    for (const blocked of placedItems) {
      if (blocker.id === blocked.id) continue;

      // Only check if the blocker is visited LATER than the blocked item.
      // Same-stop pairs don't constrain each other (both unload together).
      // Earlier-stop blockers don't matter (they're removed first anyway).
      if (blocker.stop_index <= blocked.stop_index) continue;

      if (isHorizontallyBlocking(blocker, blocked, doorSide)) {
        violatingPairs.push({
          blockerId: blocker.id,
          blockedId: blocked.id,
          reason: 'horizontal',
        });
        // Don't continue — also check vertical to surface both reasons if
        // both apply (rare in practice but possible if an item is both
        // above AND in front).
      }

      if (isVerticallyBlocking(blocker, blocked)) {
        violatingPairs.push({
          blockerId: blocker.id,
          blockedId: blocked.id,
          reason: 'vertical',
        });
      }
    }
  }

  return {
    ok: violatingPairs.length === 0,
    violations: violatingPairs.length,
    violatingPairs,
  };
}

// Horizontal blocking: blocker is in the door-direction past blocked, in the
// same vertical column. Extracting blocked would require pushing through
// blocker.
function isHorizontallyBlocking(
  blocker: PlacedItemForValidation,
  blocked: PlacedItemForValidation,
  doorSide: DoorSide,
): boolean {
  // For REAR door: exit axis is z, door is at max-z. Blocker is in the way
  // if it sits at higher z than blocked's far edge AND shares the xy column.
  if (doorSide === DoorSide.REAR) {
    const sharesX = overlaps1D(
      blocker.x,
      blocker.x + blocker.width_cm,
      blocked.x,
      blocked.x + blocked.width_cm,
    );
    const sharesY = overlaps1D(
      blocker.y,
      blocker.y + blocker.height_cm,
      blocked.y,
      blocked.y + blocked.height_cm,
    );
    if (!sharesX || !sharesY) return false;

    return blocker.z >= blocked.z + blocked.length_cm;
  }

  // LEFT / RIGHT doors out of FYP scope. Pattern is identical, axes swap.
  return false;
}

// Vertical blocking: blocker sits on top of blocked. Extracting blocked
// would require lifting blocker off first.
//
// "On top of" means: blocker's bottom is at or above blocked's top, with
// overlapping floor footprint (xz). Doesn't have to be DIRECTLY on top —
// any item resting in the column above blocked counts, even with gaps.
function isVerticallyBlocking(
  blocker: PlacedItemForValidation,
  blocked: PlacedItemForValidation,
): boolean {
  // Floor footprint overlap (xz plane)
  const sharesX = overlaps1D(
    blocker.x,
    blocker.x + blocker.width_cm,
    blocked.x,
    blocked.x + blocked.width_cm,
  );
  const sharesZ = overlaps1D(
    blocker.z,
    blocker.z + blocker.length_cm,
    blocked.z,
    blocked.z + blocked.length_cm,
  );
  if (!sharesX || !sharesZ) return false;

  // Blocker's bottom must be at or above blocked's top.
  return blocker.y >= blocked.y + blocked.height_cm;
}
