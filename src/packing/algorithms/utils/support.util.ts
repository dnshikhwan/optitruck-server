// =============================================================================
// Base Support Ratio — shared utility for all OptiTruck packing algorithms
//
// Computes what fraction of a candidate item's base footprint is physically
// supported by the truck floor or the top faces of already-placed items.
//
// Used as an inline placement gate in all five algorithms to ensure visual
// credibility of results. Items that cannot meet the minimum support threshold
// at a given position are rejected and the algorithm tries the next candidate
// position instead.
//
// Literature basis:
//   Bortfeldt & Wäscher (2013) survey: support ratio is a recognised practical
//   constraint in the CLP literature, with 100% required by some authors
//   (Araujo & Armentano 2007, Fanslau & Bortfeldt 2010) and partial support
//   accepted by others (Jin et al. 2004, Junqueira et al. 2012).
// =============================================================================

const EPS = 1e-6;

// Minimal interface — every algorithm's internal placed-item type satisfies
// this. No need to import algorithm-specific types.
export interface SupportCheckItem {
  x_coordinate: number;
  y_coordinate: number;
  z_coordinate: number;
  width_cm: number;
  height_cm: number;
  length_cm: number;
}

// Default threshold: 75% base coverage.
// Prevents visually floating items while keeping utilization reasonable.
// Set to 1.0 for strict full-support enforcement.
export const DEFAULT_SUPPORT_THRESHOLD = 1.0;

/**
 * Returns the fraction [0, 1] of the candidate item's base that is supported.
 *
 * @param x          - candidate X position (left edge)
 * @param y          - candidate Y position (bottom face)
 * @param z          - candidate Z position (front edge)
 * @param w          - item width (X axis)
 * @param d          - item depth (Z axis)
 * @param placed     - items already committed to the truck
 */
export function computeSupportRatio(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  placed: SupportCheckItem[],
): number {
  // Floor always fully supports — condition (5) from de Castro Silva (2003)
  if (y < EPS) return 1.0;

  const baseArea = w * d;
  if (baseArea < EPS) return 1.0;

  let coveredArea = 0;

  for (const s of placed) {
    // Only items whose top face is flush with the candidate's bottom face
    if (Math.abs(s.y_coordinate + s.height_cm - y) > EPS) continue;

    // Intersection of candidate base [x, x+w] × [z, z+d]
    // with supporter top [sx, sx+sw] × [sz, sz+sd]
    const overlapX =
      Math.min(x + w, s.x_coordinate + s.width_cm) -
      Math.max(x, s.x_coordinate);
    const overlapZ =
      Math.min(z + d, s.z_coordinate + s.length_cm) -
      Math.max(z, s.z_coordinate);

    if (overlapX > EPS && overlapZ > EPS) {
      coveredArea += overlapX * overlapZ;
    }
    // No double-counting risk: placed items never overlap each other,
    // so their top faces at the same Y level cannot overlap either.
  }

  return Math.min(coveredArea / baseArea, 1.0);
}

/**
 * Convenience gate: returns true if the candidate position meets the minimum
 * support threshold. Drop this directly into each algorithm's placement loop.
 *
 * Usage (inside any algorithm's candidate evaluation):
 *
 *   if (!isSufficientlySupported(x, y, z, w, d, placed)) continue;
 */
export function isSufficientlySupported(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  placed: SupportCheckItem[],
  threshold = DEFAULT_SUPPORT_THRESHOLD,
): boolean {
  return computeSupportRatio(x, y, z, w, d, placed) >= threshold;
}
