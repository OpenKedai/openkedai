import type { FastifyInstance } from "fastify";
import type { Office } from "./context";
import { registerAttendanceRoutes } from "./routes-attendance";
import { registerBusinessRoutes } from "./routes-business";
import { registerDeviceAdminRoutes } from "./routes-devices";
import { registerFloorRoutes } from "./routes-floor";
import { registerImportRoutes } from "./routes-import";
import { registerKitchenRoutes } from "./routes-kitchen";
import { registerMenuRoutes } from "./routes-menu";
import { registerReportRoutes } from "./routes-reports";
import { registerSessionRoutes } from "./routes-session";
import { registerShopRoutes } from "./routes-shop";
import { registerStockRoutes } from "./routes-stock";
import { registerTenderRoutes } from "./routes-tenders";
import { registerTillRoutes } from "./routes-till";
import { registerVariantRoutes } from "./routes-variants";
import { serveBackOffice } from "./static";

export { Accounts } from "./accounts";
export { newAttemptLimiter, type Office } from "./context";
export { type SignedIn, signedIn } from "./session";

/**
 * The back office (M7, ADR 0020): sign-in, the setup wizard, menu and product import (ADR 0038), tables, kitchen stations,
 * payment types, staff, outlet settings, devices and pairing, reports and exports, staff hours
 * (ADR 0034), and the web app itself when `webDir` is given. Call after `setUpHub()`, before `listen()`.
 */
export function setUpBackOffice(
  app: FastifyInstance,
  office: Office,
  { webDir }: { webDir?: string } = {},
): void {
  registerSessionRoutes(app, office);
  registerMenuRoutes(app, office);
  registerImportRoutes(app, office);
  registerFloorRoutes(app, office);
  registerKitchenRoutes(app, office);
  registerTenderRoutes(app, office);
  registerShopRoutes(app, office);
  registerBusinessRoutes(app, office);
  registerDeviceAdminRoutes(app, office);
  registerTillRoutes(app, office);
  registerReportRoutes(app, office);
  registerAttendanceRoutes(app, office);
  registerStockRoutes(app, office);
  registerVariantRoutes(app, office);
  if (webDir) serveBackOffice(app, webDir);
}
