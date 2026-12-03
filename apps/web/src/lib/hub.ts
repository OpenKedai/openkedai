import type { HubInfo } from "@openkedai/sync";
import type { HubFeature } from "@openkedai/sync/version";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { get } from "./api";

/** The hub's info: its name, API version and the features it lists (ADR 0035). */
export const hubInfoQuery = queryOptions({
  queryKey: ["hub-info"],
  queryFn: () => get<HubInfo>("/api/hub"),
  staleTime: Number.POSITIVE_INFINITY,
});

/** Whether the hub lists a feature; false until its info has loaded. */
export function useHubFeature(feature: HubFeature): boolean {
  return useQuery(hubInfoQuery).data?.features?.includes(feature) ?? false;
}
