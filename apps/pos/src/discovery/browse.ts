import { type Browse, HUB_SERVICE_TYPE } from "@openkedai/sync";
import { nativeDiscovery } from "../../modules/openkedai-discovery";

/** Browses for hubs with the app's native mDNS module; null where it isn't built in (web, Expo Go). */
export const browseHubs: Browse | null = makeBrowse(nativeDiscovery);

function makeBrowse(native: typeof nativeDiscovery): Browse | null {
  return native ? (timeoutMs) => native.browse(HUB_SERVICE_TYPE, timeoutMs) : null;
}
