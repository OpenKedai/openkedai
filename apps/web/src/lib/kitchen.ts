import { get } from "./api";

export type Station = {
  id: string;
  name: string;
  /** Empty: every item. */
  categoryIds: string[];
  warnMinutes: number;
  lateMinutes: number;
  /** Paid orders' tickets leave the screens: for shops that serve before guests pay. */
  clearWhenPaid: boolean;
  sortOrder: number;
};

export const stationsQuery = {
  queryKey: ["stations"],
  queryFn: () => get<{ stations: Station[] }>("/api/admin/stations"),
};
