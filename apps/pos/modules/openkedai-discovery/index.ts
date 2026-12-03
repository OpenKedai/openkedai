import { requireOptionalNativeModule } from "expo";

/** One mDNS service, resolved to its IPv4 addresses, port and TXT record. */
export type NativeService = {
  name: string;
  addresses: string[];
  port: number;
  txt: Record<string, string>;
};

/**
 * mDNS browsing (M8.5). `null` where it isn't built in (the web preview, Expo
 * Go), so the app simply doesn't look for hubs there.
 */
type NativeDiscovery = {
  /** Browses `type` (e.g. `_openkedai._tcp`) for `timeoutMs`, resolving each service found. */
  browse(type: string, timeoutMs: number): Promise<NativeService[]>;
};

export const nativeDiscovery = requireOptionalNativeModule<NativeDiscovery>("OpenKedaiDiscovery");
