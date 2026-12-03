import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { sessionQuery } from "./lib/session";
import { Account } from "./pages/Account";
import { Attendance } from "./pages/Attendance";
import { Devices } from "./pages/Devices";
import { Floor } from "./pages/Floor";
import { Guest } from "./pages/Guest";
import { Kitchen } from "./pages/Kitchen";
import { Menu } from "./pages/Menu";
import { ImportProducts } from "./pages/menu/ImportProducts";
import { Payments } from "./pages/Payments";
import { Plugins } from "./pages/Plugins";
import { Redeem } from "./pages/Redeem";
import { Reports } from "./pages/Reports";
import { Settings } from "./pages/Settings";
import { Setup } from "./pages/Setup";
import { ShiftDetail, Shifts } from "./pages/Shifts";
import { SignIn } from "./pages/SignIn";
import { Staff } from "./pages/Staff";
import { Stock } from "./pages/Stock";
import { StockTake } from "./pages/stock/StockTake";
import { Shell } from "./ui/Shell";

type Context = { queryClient: QueryClient };

const root = createRootRouteWithContext<Context>()({ component: Outlet });

const signIn = createRoute({ getParentRoute: () => root, path: "/sign-in", component: SignIn });
const setup = createRoute({ getParentRoute: () => root, path: "/setup", component: Setup });
const redeem = createRoute({ getParentRoute: () => root, path: "/code", component: Redeem });

/** Everything else needs someone signed in. */
const signedIn = createRoute({
  getParentRoute: () => root,
  id: "signed-in",
  component: Shell,
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery);
    if (!session) throw redirect({ to: "/sign-in" });
  },
});

const reports = createRoute({ getParentRoute: () => signedIn, path: "/", component: Reports });
const shifts = createRoute({ getParentRoute: () => signedIn, path: "/shifts", component: Shifts });
const attendance = createRoute({
  getParentRoute: () => signedIn,
  path: "/hours",
  component: Attendance,
});
const menu = createRoute({ getParentRoute: () => signedIn, path: "/menu", component: Menu });
const menuImport = createRoute({
  getParentRoute: () => signedIn,
  path: "/menu/import",
  component: ImportProducts,
});
const stock = createRoute({ getParentRoute: () => signedIn, path: "/stock", component: Stock });
const stockTake = createRoute({
  getParentRoute: () => signedIn,
  path: "/stock/take",
  component: StockTake,
});
const floor = createRoute({ getParentRoute: () => signedIn, path: "/tables", component: Floor });
const kitchen = createRoute({
  getParentRoute: () => signedIn,
  path: "/kitchen",
  component: Kitchen,
});
const payments = createRoute({
  getParentRoute: () => signedIn,
  path: "/payments",
  component: Payments,
});
const einvoice = createRoute({
  getParentRoute: () => signedIn,
  path: "/einvoice",
  // Loaded when opened: it carries the MSIC code list (about 70 KB).
  component: lazyRouteComponent(() => import("./pages/EInvoice"), "EInvoice"),
});
const guest = createRoute({ getParentRoute: () => signedIn, path: "/qr", component: Guest });
const staff = createRoute({ getParentRoute: () => signedIn, path: "/staff", component: Staff });
const settings = createRoute({
  getParentRoute: () => signedIn,
  path: "/settings",
  component: Settings,
});
const plugins = createRoute({
  getParentRoute: () => signedIn,
  path: "/plugins",
  component: Plugins,
});
const account = createRoute({
  getParentRoute: () => signedIn,
  path: "/account",
  component: Account,
});

const devices = createRoute({
  getParentRoute: () => signedIn,
  path: "/devices",
  component: Devices,
  // `?pair=1` opens the pairing dialog, e.g. right after the setup wizard.
  validateSearch: (search: Record<string, unknown>): { pair?: boolean } =>
    search.pair ? { pair: true } : {},
});

const shiftDetail = createRoute({
  getParentRoute: () => signedIn,
  path: "/shifts/$shiftId",
  component: ShiftDetail,
});

const tree = root.addChildren([
  signIn,
  setup,
  redeem,
  signedIn.addChildren([
    reports,
    shifts,
    shiftDetail,
    attendance,
    menu,
    menuImport,
    stock,
    stockTake,
    floor,
    kitchen,
    payments,
    guest,
    einvoice,
    staff,
    settings,
    devices,
    plugins,
    account,
  ]),
]);

export function makeRouter(queryClient: QueryClient) {
  return createRouter({ routeTree: tree, context: { queryClient }, defaultPreload: "intent" });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
