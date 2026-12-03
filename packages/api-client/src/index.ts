/**
 * @openkedai/api-client
 *
 * Typed client for the OpenKedai server API, used by the POS app and the back office.
 */
export {
  CustomerDisplay,
  type CustomerDisplayOptions,
  DISPLAY_KEYS,
  DISPLAY_OFFLINE_MS,
  DISPLAY_THANKS_MS,
  type DisplayScreen,
  type DisplayStatus,
  type DisplayView,
} from "./customer-display";
export {
  checkCompatible,
  createHubClient,
  type HubClient,
  type HubClientOptions,
  type LiveConnection,
} from "./hub";
export {
  KitchenScreen,
  type KitchenScreenOptions,
  type KitchenStatus,
  type KitchenStorage,
  type KitchenView,
} from "./kitchen-screen";
export {
  type FetchLike,
  HubError,
  type HubErrorKind,
  type ResponseLike,
  type SocketFactory,
  type SocketLike,
} from "./runtime";
