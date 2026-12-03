import { config } from "zod";

/**
 * The hub's pages run under a Content-Security-Policy without `unsafe-eval`
 * (apps/server/src/security-headers.ts). Zod would otherwise try `new Function` to speed up
 * parsing, which the policy refuses (and reports). Imported first by every page's entry.
 */
config({ jitless: true });
