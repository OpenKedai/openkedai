import { get } from "./api";

export type Area = { id: string; name: string; sortOrder: number };
export type DiningTable = {
  id: string;
  areaId: string | null;
  name: string;
  seats: number;
  sortOrder: number;
};
export type FloorData = { areas: Area[]; tables: DiningTable[] };

export const floorQuery = {
  queryKey: ["floor"],
  queryFn: () => get<FloorData>("/api/admin/floor"),
};
