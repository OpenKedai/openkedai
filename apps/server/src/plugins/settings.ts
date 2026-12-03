import type { SettingField, SettingValue, SettingValues } from "@openkedai/plugin-sdk";

/**
 * A plugin's settings for one tenant: values the owner saved, then
 * `OPENKEDAI_PLUGIN_<ID>_<KEY>` environment variables (handy for self-hosters),
 * then the plugin's defaults.
 */
export function resolveSettings(
  pluginId: string,
  fields: readonly SettingField[],
  saved: Readonly<Record<string, unknown>>,
  env: NodeJS.ProcessEnv,
): SettingValues {
  const values: Record<string, SettingValue | undefined> = {};
  for (const field of fields) {
    const fromEnv = env[envName(pluginId, field.key)];
    const candidates = [
      saved[field.key],
      fromEnv === undefined ? undefined : coerce(field, fromEnv),
    ];
    const value = candidates.find(
      (candidate) => candidate !== undefined && check(field, candidate) === null,
    );
    values[field.key] = (value as SettingValue | undefined) ?? field.default;
  }
  return Object.freeze(values);
}

/** `OPENKEDAI_PLUGIN_ACME_LOYALTY_API_KEY` for plugin `acme-loyalty`, key `api_key`. */
export function envName(pluginId: string, key: string): string {
  return `OPENKEDAI_PLUGIN_${pluginId}_${key}`.replaceAll("-", "_").toUpperCase();
}

function coerce(field: SettingField, raw: string): unknown {
  switch (field.type) {
    case "number":
      return raw.trim() === "" ? undefined : Number(raw);
    case "boolean":
      return ["1", "true", "yes", "on"].includes(raw.toLowerCase())
        ? true
        : ["0", "false", "no", "off"].includes(raw.toLowerCase())
          ? false
          : undefined;
    default:
      return raw;
  }
}

/** What is wrong with a value for a field, or null when it is fine. */
export function check(field: SettingField, value: unknown): string | null {
  switch (field.type) {
    case "text":
      if (typeof value !== "string") return "Expected text";
      if (field.required && value.trim() === "") return "Required";
      if (field.maxLength !== undefined && value.length > field.maxLength) {
        return `At most ${field.maxLength} characters`;
      }
      return null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "Expected a number";
      if (field.integer && !Number.isInteger(value)) return "Expected a whole number";
      if (field.min !== undefined && value < field.min) return `At least ${field.min}`;
      if (field.max !== undefined && value > field.max) return `At most ${field.max}`;
      return null;
    case "boolean":
      return typeof value === "boolean" ? null : "Expected true or false";
    case "select":
      return field.options.some((option) => option.value === value)
        ? null
        : "Expected one of the options";
  }
}

/**
 * Checks values the owner wants to save. Unknown keys are rejected; a key set
 * to `null` clears the saved value.
 */
export function checkSettings(
  fields: readonly SettingField[],
  values: Readonly<Record<string, unknown>>,
): { values: Record<string, SettingValue | null> } | { problems: Record<string, string> } {
  const problems: Record<string, string> = {};
  const checked: Record<string, SettingValue | null> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = fields.find((candidate) => candidate.key === key);
    const problem = !field ? "Unknown setting" : value === null ? null : check(field, value);
    if (problem) problems[key] = problem;
    else checked[key] = value as SettingValue | null;
  }
  return Object.keys(problems).length > 0 ? { problems } : { values: checked };
}

/** Settings safe to show in a browser: secret values become `true` (set) or `false`. */
export function visibleSettings(fields: readonly SettingField[], values: SettingValues) {
  return Object.fromEntries(
    fields.map((field) => {
      const value = values[field.key];
      return [field.key, field.type === "text" && field.secret ? Boolean(value) : value];
    }),
  );
}
