import { zhDisplay, zhDisplayServer } from "./zh-display";
import { zhEInvoice } from "./zh-einvoice";
import { zhGuest, zhGuestServer } from "./zh-guest";
import { zhKitchen } from "./zh-kitchen";
import { zhOffice } from "./zh-office";
import { zhPayments } from "./zh-payments";
import { zhPos } from "./zh-pos";
import { zhPrint } from "./zh-print";
import { zhRetail } from "./zh-retail";
import { zhServer } from "./zh-server";
import { zhStaff } from "./zh-staff";
import { zhStock } from "./zh-stock";
import { zhTables } from "./zh-tables";
import { zhTheme } from "./zh-theme";
import { zhTill, zhTillServer } from "./zh-till";

/** Simplified Chinese (简体中文): the same keys and placeholders as `en`. */
export const zhHans = {
  ...zhPos,
  ...zhTables,
  ...zhRetail,
  ...zhStaff,
  ...zhKitchen,
  ...zhPayments,
  ...zhEInvoice,
  ...zhPrint,
  ...zhOffice,
  ...zhServer,
  ...zhGuest,
  ...zhGuestServer,
  ...zhTill,
  ...zhTillServer,
  ...zhDisplay,
  ...zhDisplayServer,
  ...zhTheme,
  ...zhStock,
};
