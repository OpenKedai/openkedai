import { get } from "./api";

export type Ask = "none" | "optional" | "required";

/** One of the owner's payment types (M12), e.g. "Maybank card". */
export type TenderType = {
  id: string;
  name: string;
  method: "card" | "qr" | "ewallet" | "other";
  reference: Ask;
  last4: Ask;
  sortOrder: number;
};

export const tendersQuery = {
  queryKey: ["tenders"],
  queryFn: () => get<{ tenders: TenderType[] }>("/api/admin/tenders"),
};
