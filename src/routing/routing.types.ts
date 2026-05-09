export interface RouteStop {
  shipmentId: string;
  lat: number;
  lng: number;
  dropPoint: string;
}

export interface Warehouse {
  lat: number;
  lng: number;
}

export interface RoutingInput {
  warehouse: Warehouse;
  stops: RouteStop[];
}

export interface RoutingOutput {
  orderedStops: RouteStop[];
  totalDistanceKm: number;
}
