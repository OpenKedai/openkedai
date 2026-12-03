import {
  type CountryPack,
  REGISTER_MODES,
  SALES_CHANNELS,
  type SalesChannel,
  SERVICE_CHARGE_BASES,
  type ServiceChargeBase,
  TAX_KINDS,
  type TaxKind,
} from "./types";

/** Thrown when a country pack is invalid; `problems` lists each one with its path. */
export class CountryPackError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid country pack:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
    this.name = "CountryPackError";
    this.problems = problems;
  }
}

type Data = Record<string, unknown>;

/**
 * Checks untrusted data (e.g. a parsed JSON file) against the country pack
 * rules and returns it typed. Mirrors `country-pack.schema.json`, plus checks
 * the schema cannot express (unique codes, references between fields).
 */
export function parseCountryPack(data: unknown): CountryPack {
  const problems: string[] = [];
  const problem = (path: string, message: string) => problems.push(`${path}: ${message}`);

  if (!isObject(data)) throw new CountryPackError(["pack: expected an object"]);

  if (typeof data.country !== "string" || !/^[A-Z]{2}$/.test(data.country)) {
    problem("country", "expected a two-letter country code");
  }
  checkText(data, "name", "name", problem);

  if (isObject(data.currency)) {
    const currency = data.currency;
    if (typeof currency.code !== "string" || !/^[A-Z]{3}$/.test(currency.code)) {
      problem("currency.code", "expected a three-letter currency code");
    }
    checkText(currency, "symbol", "currency.symbol", problem);
    checkInteger(currency.minorUnits, 0, 4, "currency.minorUnits", problem);
  } else problem("currency", "expected an object");

  const codes = checkTaxCodes(data.taxCodes, problem);
  if (typeof data.unregisteredTaxCode !== "string" || !codes.has(data.unregisteredTaxCode)) {
    problem(
      "unregisteredTaxCode",
      `${String(data.unregisteredTaxCode)} is not one of the tax codes`,
    );
  }

  if (isObject(data.serviceCharge)) {
    const charge = data.serviceCharge;
    checkInteger(
      charge.defaultRateBasisPoints,
      0,
      10_000,
      "serviceCharge.defaultRateBasisPoints",
      problem,
    );
    if (charge.taxable !== false) {
      problem("serviceCharge.taxable", "only untaxed service charge is supported");
    }
    if (!SERVICE_CHARGE_BASES.includes(charge.base as ServiceChargeBase)) {
      problem("serviceCharge.base", `expected one of ${SERVICE_CHARGE_BASES.join(", ")}`);
    }
    checkList(charge.channels, "serviceCharge.channels", problem, (channel, path) => {
      if (!SALES_CHANNELS.includes(channel as SalesChannel)) {
        problem(path, `expected one of ${SALES_CHANNELS.join(", ")}`);
      }
    });
  } else problem("serviceCharge", "expected an object");

  if (isObject(data.cashRounding)) {
    checkInteger(data.cashRounding.increment, 1, 1000, "cashRounding.increment", problem);
  } else problem("cashRounding", "expected an object");

  if (isObject(data.productDefaults)) {
    const defaults = data.productDefaults;
    for (const mode of REGISTER_MODES) {
      const path = `productDefaults.${mode}.taxCode`;
      const entry = defaults[mode];
      const code = isObject(entry) ? entry.taxCode : undefined;
      if (typeof code !== "string" || !codes.has(code)) {
        problem(path, `${String(code)} is not one of the tax codes`);
      }
    }
  } else problem("productDefaults", "expected an object");

  if (isObject(data.receipt)) {
    const receipt = data.receipt;
    checkList(receipt.requiredFields, "receipt.requiredFields", problem, (field, path) => {
      if (typeof field !== "string" || field === "") problem(path, "expected a non-empty string");
    });
    checkText(receipt, "taxRegistrationLabel", "receipt.taxRegistrationLabel", problem);
  } else problem("receipt", "expected an object");

  if (problems.length > 0) throw new CountryPackError(problems);
  return data as CountryPack;
}

/** Validates the tax code list and returns the set of valid codes. */
function checkTaxCodes(value: unknown, problem: (path: string, message: string) => void) {
  const codes = new Set<string>();
  if (!Array.isArray(value) || value.length === 0) {
    problem("taxCodes", "expected a non-empty array");
    return codes;
  }
  for (const [index, item] of (value as unknown[]).entries()) {
    const path = `taxCodes[${index}]`;
    if (!isObject(item)) {
      problem(path, "expected an object");
      continue;
    }
    const code = item.code;
    if (typeof code !== "string" || !/^[A-Z0-9_]{1,16}$/.test(code)) {
      problem(`${path}.code`, "expected up to 16 capital letters, digits or underscores");
    }
    const kind = item.kind as TaxKind;
    const rate = item.rateBasisPoints;
    if (!TAX_KINDS.includes(kind)) {
      problem(`${path}.kind`, `expected one of ${TAX_KINDS.join(", ")}`);
    } else if (checkInteger(rate, 0, 10_000, `${path}.rateBasisPoints`, problem)) {
      if (kind === "standard" && rate === 0) {
        problem(`${path}.rateBasisPoints`, "a standard tax code needs a rate above 0");
      } else if (kind !== "standard" && rate !== 0) {
        problem(`${path}.rateBasisPoints`, `a ${kind} kind tax code must have rate 0`);
      }
    }
    checkText(item, "name", `${path}.name`, problem);
    if (item.names !== undefined) checkNames(item.names, `${path}.names`, problem);
    if (item.description !== undefined && typeof item.description !== "string") {
      problem(`${path}.description`, "expected a string");
    }
    if (typeof code === "string") {
      if (codes.has(code)) problem(`${path}.code`, `duplicate tax code ${code}`);
      codes.add(code);
    }
  }
  return codes;
}

/** Names by language tag (`ms`, `zh-Hans`), each a non-empty string. */
function checkNames(
  value: unknown,
  path: string,
  problem: (path: string, message: string) => void,
): void {
  if (!isObject(value)) {
    problem(path, "expected an object of names by language");
    return;
  }
  for (const [tag, name] of Object.entries(value)) {
    if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)) {
      problem(`${path}["${tag}"]`, "expected a language tag such as ms or zh-Hans");
    } else if (typeof name !== "string" || name === "") {
      problem(`${path}["${tag}"]`, "expected a non-empty string");
    }
  }
}

function checkText(
  parent: Data,
  key: string,
  path: string,
  problem: (path: string, message: string) => void,
): void {
  const value = parent[key];
  if (typeof value !== "string" || value === "") problem(path, "expected a non-empty string");
}

function checkInteger(
  value: unknown,
  min: number,
  max: number,
  path: string,
  problem: (path: string, message: string) => void,
): boolean {
  const valid = Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
  if (!valid) problem(path, `expected an integer from ${min} to ${max}`);
  return valid;
}

function checkList(
  value: unknown,
  path: string,
  problem: (path: string, message: string) => void,
  checkItem: (item: unknown, path: string) => void,
): void {
  if (!Array.isArray(value)) {
    problem(path, "expected an array");
    return;
  }
  for (const [index, item] of (value as unknown[]).entries()) checkItem(item, `${path}[${index}]`);
}

function isObject(value: unknown): value is Data {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
