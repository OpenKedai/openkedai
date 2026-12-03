import { headerKey } from "../fields";
import { easystore } from "./easystore";
import { ireap } from "./ireap";
import { lightspeedR } from "./lightspeed-r";
import { lightspeedX } from "./lightspeed-x";
import { loyverse } from "./loyverse";
import { odoo } from "./odoo";
import type { Preset } from "./preset";
import { shopify } from "./shopify";
import { square } from "./square";
import { storehub } from "./storehub";
import { woocommerce } from "./woocommerce";
import { zettle } from "./zettle";

export type { Preset } from "./preset";

/** Other systems' export files the import recognises, in the order they are tried. */
export const PRESETS: readonly Preset[] = [
  storehub,
  loyverse,
  square,
  shopify,
  lightspeedX,
  lightspeedR,
  zettle,
  easystore,
  ireap,
  woocommerce,
  odoo,
];

/** "openkedai": the import's own columns; "other": any other file, mapped from its header. */
export const SOURCES = ["openkedai", "other", ...PRESETS.map((preset) => preset.id)] as const;

export const presetById = (id: string) => PRESETS.find((preset) => preset.id === id);

/** The preset whose export this header is, if any. */
export function recognise(header: readonly string[]): Preset | undefined {
  const keys = new Set(header.map(headerKey));
  return PRESETS.find((preset) => preset.recognise(keys));
}
