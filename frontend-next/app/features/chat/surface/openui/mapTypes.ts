export type Coordinates = [number, number];
export type Place = {
  id: string;
  label: string;
  category: string;
  coordinates: Coordinates;
  sourceUrl?: string;
};
