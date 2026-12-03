/**
 * @openkedai/country-my
 *
 * Malaysia country pack: SST codes and rates, service charge defaults, 5-sen cash
 * rounding and receipt fields, as data (see ADR 0006). The pack is validated when
 * this module loads, so a bad edit fails fast.
 */
import { type CountryPack, parseCountryPack } from "@openkedai/core";
import pack from "../data/pack.json";

export const malaysia: CountryPack = parseCountryPack(pack);

export * from "./msic";
export * from "./myinvois";
