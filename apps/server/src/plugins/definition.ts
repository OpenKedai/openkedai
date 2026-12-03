import { isPluginId } from "@openkedai/events";
import { PLUGIN_API_VERSION, type PluginDefinition } from "@openkedai/plugin-sdk";
import { z } from "zod";

/** The oldest plugin API this server still runs: version 2 only added payments (ADR 0027). */
export const OLDEST_PLUGIN_API = 1;

const text = z.string().trim().min(1).max(200);
const localizedText = z.union([
  text,
  z.looseObject({ en: text, ms: text.optional(), "zh-Hans": text.optional() }),
]);

const settingField = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("text"),
    default: z.string().optional(),
    required: z.boolean().optional(),
    maxLength: z.number().int().min(1).optional(),
    secret: z.boolean().optional(),
  }),
  z.looseObject({
    type: z.literal("number"),
    default: z.number().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    integer: z.boolean().optional(),
  }),
  z.looseObject({ type: z.literal("boolean"), default: z.boolean().optional() }),
  z.looseObject({
    type: z.literal("select"),
    options: z.array(z.looseObject({ value: z.string().min(1), label: localizedText })).min(1),
    default: z.string().optional(),
  }),
]);

const definitionSchema = z.looseObject({
  id: z.string().refine(isPluginId, "Expected 2–40 lowercase letters, digits and single hyphens"),
  name: localizedText,
  description: localizedText.optional(),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "Expected a semver version"),
  apiVersion: z.number().int(),
  settings: z
    .array(
      z.intersection(
        z.looseObject({
          key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "Expected lowercase letters, digits, _"),
          label: localizedText,
          help: localizedText.optional(),
        }),
        settingField,
      ),
    )
    .optional(),
  contributes: z.union([z.function(), z.record(z.string(), z.unknown())]).optional(),
  setup: z.function().optional(),
});

/**
 * Checks that a module's default export is a plugin this server can run.
 * Returns the definition, or what is wrong with it.
 */
export function checkDefinition(
  value: unknown,
): { definition: PluginDefinition } | { problem: string } {
  const result = definitionSchema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "plugin"}: ${i.message}`);
    return { problem: `Not a valid plugin: ${issues.join("; ")}` };
  }
  const definition = value as PluginDefinition;
  if (definition.apiVersion < OLDEST_PLUGIN_API || definition.apiVersion > PLUGIN_API_VERSION) {
    return {
      problem: `Written for plugin API ${definition.apiVersion}; this server supports ${OLDEST_PLUGIN_API} to ${PLUGIN_API_VERSION}`,
    };
  }
  const keys = new Set<string>();
  for (const field of definition.settings ?? []) {
    if (keys.has(field.key)) return { problem: `Duplicate setting "${field.key}"` };
    keys.add(field.key);
    if (field.type === "select" && field.default !== undefined) {
      if (!field.options.some((option) => option.value === field.default)) {
        return { problem: `Setting "${field.key}": default is not one of its options` };
      }
    }
  }
  return { definition };
}
