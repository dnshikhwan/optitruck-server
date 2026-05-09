import { haversineDistance } from './distance';
import { RoutingInput, RoutingOutput, RouteStop } from '../routing.types';

function calculateTotalDistance(
  warehouse: RoutingInput['warehouse'],
  stops: RouteStop[],
): number {
  let total = haversineDistance(
    warehouse.lat,
    warehouse.lng,
    stops[0].lat,
    stops[0].lng,
  );

  for (let i = 0; i < stops.length - 1; i++) {
    total += haversineDistance(
      stops[i].lat,
      stops[i].lng,
      stops[i + 1].lat,
      stops[i + 1].lng,
    );
  }

  total += haversineDistance(
    stops[stops.length - 1].lat,
    stops[stops.length - 1].lng,
    warehouse.lat,
    warehouse.lng,
  );

  return total;
}

export function twoOpt(
  input: RoutingInput,
  nnRoute: RouteStop[],
): RoutingOutput {
  const { warehouse } = input;

  let bestRoute = [...nnRoute];
  let bestDistance = calculateTotalDistance(warehouse, bestRoute);
  let improved = true;

  while (improved) {
    improved = false;

    for (let i = 0; i < bestRoute.length - 1; i++) {
      for (let j = i + 1; j < bestRoute.length; j++) {
        const newRoute = [
          ...bestRoute.slice(0, i),
          ...bestRoute.slice(i, j + 1).reverse(),
          ...bestRoute.slice(j + 1),
        ];

        const newDistance = calculateTotalDistance(warehouse, newRoute);

        if (newDistance < bestDistance) {
          bestRoute = newRoute;
          bestDistance = newDistance;
          improved = true;
        }
      }
    }
  }

  return { orderedStops: bestRoute, totalDistanceKm: bestDistance };
}
