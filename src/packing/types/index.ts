export interface PackingItem {
  id: string;
  length: number;
  width: number;
  height: number;
  weight: number;
}

export interface PlacedItem {
  id: string;
  x: number;
  y: number;
  z: number;
  width: number;
  length: number;
  height: number;
  weight: number;
  packed: boolean;
}

export interface Truck {
  length: number;
  width: number;
  height: number;
  maxWeight: number;
}

export interface PackingResult {
  placedItems: PlacedItem[];
  unplacedItems: PackingItem[];
  volumeUtilization: number;
  weightUtilization: number;
}
