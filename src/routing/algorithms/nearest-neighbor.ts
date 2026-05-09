import { haversineDistance } from './distance';
import { RoutingInput, RoutingOutput, RouteStop } from '../routing.types';

export function nearestNeighbor(input: RoutingInput): RoutingOutput {
  const { warehouse, stops } = input;

  const unvisited = [...stops];
  const orderedStops: RouteStop[] = [];

  let currentLat = warehouse.lat;
  let currentLng = warehouse.lng;
  let totalDistanceKm = 0;

  while (unvisited.length > 0) {
    let nearestIndex = 0;
    let nearestDistance = haversineDistance(
      currentLat,
      currentLng,
      unvisited[0].lat,
      unvisited[0].lng,
    );

    for (let i = 1; i < unvisited.length; i++) {
      const distance = haversineDistance(
        currentLat,
        currentLng,
        unvisited[i].lat,
        unvisited[i].lng,
      );
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = i;
      }
    }

    totalDistanceKm += nearestDistance;
    const nearest = unvisited.splice(nearestIndex, 1)[0];
    orderedStops.push(nearest);

    currentLat = nearest.lat;
    currentLng = nearest.lng;
  }

  // return to depot
  totalDistanceKm += haversineDistance(
    currentLat,
    currentLng,
    warehouse.lat,
    warehouse.lng,
  );

  return { orderedStops, totalDistanceKm };
}
