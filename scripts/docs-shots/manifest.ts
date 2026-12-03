/**
 * Every screenshot in the docs: its name (the file is docs/images/<lang>/<name>.jpg), the shop it
 * is taken in, the screen (its size is in screens.ts: SCREENS), the guide it's for, what it shows,
 * and the steps from where the screen starts to the moment of the picture. The entries are in
 * manifest-service.ts, manifest-admin.ts, manifest-retail.ts and manifest-stock.ts (the till's
 * tools, stock, scale labels, the import's mapping and the customer display), run in the order of
 * `shots` below; a new area can have a file of its own, added to `shots`.
 *
 * Where a screen starts:
 * - `tablet` (the counter, owner signed in, shift open) and `phone` (the waiter's phone): the
 *   same paired device every time; steps usually begin with `posHome(page)`, back at the register.
 * - `office`: the back office, signed in as the owner; steps go to a page by its address.
 * - `kds`: the kitchen display, paired, on the Kitchen station.
 * - `guest`, or any screen with `fresh: true`: a new browser, nothing on it yet.
 *
 * `height` keeps only the top of the screen; `theme: "dark"` asks the browser for dark mode (with
 * `fresh`, as the paired screens keep theirs). `at` is the shop's time on screen (default 11:45;
 * the café's tables and tickets are staged for then, in cafe.ts), and `lead` how many minutes
 * before it the steps start. `after` runs once the picture is taken, to put back anything the
 * steps changed that later shots would show. Steps must not depend on another shot having run,
 * so `--only` gives the same picture.
 */
import { adminShots } from "./manifest-admin.ts";
import { retailShots } from "./manifest-retail.ts";
import { serviceShots } from "./manifest-service.ts";
import { stockShots } from "./manifest-stock.ts";
import type { ScreenName, Steps } from "./screens.ts";

export type Shot = {
  name: string;
  shop: "cafe" | "retail";
  screen: ScreenName;
  /** A new browser for this shot, instead of the screen's paired device. */
  fresh?: boolean;
  /** The guide the image is for. */
  guide: string;
  /** What the picture shows, for --list and the report. */
  shows: string;
  at?: string;
  /** Minutes between the start of the steps and the time on screen (default 1). */
  lead?: number;
  /** Only the top of the screen, this many CSS pixels high (for a sheet on an empty phone). */
  height?: number;
  /** Dark mode in the browser; needs `fresh`. */
  theme?: "dark";
  steps: (s: Steps) => Promise<void>;
  after?: (s: Steps) => Promise<void>;
};

export const shots: Shot[] = [...serviceShots, ...adminShots, ...retailShots, ...stockShots];
