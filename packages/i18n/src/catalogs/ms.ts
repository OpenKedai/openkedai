import { msDisplay, msDisplayServer } from "./ms-display";
import { msEInvoice } from "./ms-einvoice";
import { msGuest, msGuestServer } from "./ms-guest";
import { msKitchen } from "./ms-kitchen";
import { msOffice } from "./ms-office";
import { msPayments } from "./ms-payments";
import { msPos } from "./ms-pos";
import { msPrint } from "./ms-print";
import { msRetail } from "./ms-retail";
import { msServer } from "./ms-server";
import { msStaff } from "./ms-staff";
import { msStock } from "./ms-stock";
import { msTables } from "./ms-tables";
import { msTheme } from "./ms-theme";
import { msTill, msTillServer } from "./ms-till";

/** Malay (Bahasa Melayu): the same keys and placeholders as `en`. */
export const ms = {
  ...msPos,
  ...msTables,
  ...msRetail,
  ...msStaff,
  ...msKitchen,
  ...msPayments,
  ...msEInvoice,
  ...msPrint,
  ...msOffice,
  ...msServer,
  ...msGuest,
  ...msGuestServer,
  ...msTill,
  ...msTillServer,
  ...msDisplay,
  ...msDisplayServer,
  ...msTheme,
  ...msStock,
};
