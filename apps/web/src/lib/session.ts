import { queryOptions, useQuery } from "@tanstack/react-query";
import { ApiError, get } from "./api";
import { type Currency, MYR } from "./format";

export type Role = "owner" | "manager";

export type SessionView = {
  email: string;
  shop: { id: string; name: string };
  staff: { id: string; name: string; role: Role };
  shops: { id: string; name: string }[];
  currency: Currency;
};

/** Who is signed in, or null. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async (): Promise<SessionView | null> => {
    try {
      return await get<SessionView>("/api/session");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 60_000,
});

export function useSession(): SessionView {
  const { data } = useQuery(sessionQuery);
  if (!data) throw new Error("Not signed in");
  return data;
}

export function useCurrency(): Currency {
  return useQuery(sessionQuery).data?.currency ?? MYR;
}
