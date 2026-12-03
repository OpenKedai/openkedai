import { z } from "zod";

type Def = Record<string, unknown> & { type: string };
type Any = z.ZodType & { _zod: { def: Def }; clone(def: Def): Any };

/** What to do with fields a schema doesn't know: drop them, or keep them as they are. */
export type UnknownFields = "drop" | "keep";

const caches: Record<UnknownFields, WeakMap<object, Any>> = {
  drop: new WeakMap(),
  keep: new WeakMap(),
};

/**
 * A copy of `schema` that doesn't refuse fields it doesn't know, at any depth: it drops them
 * (`drop`, for reading a newer hub's answers) or keeps them as received (`keep`, for events from
 * elsewhere, ADR 0030). What the schema does know is checked as strictly as before, refinements
 * and transforms included. The schema itself is unchanged.
 */
export function relax<S extends z.ZodType>(schema: S, unknown: UnknownFields): S {
  return loosen(schema as unknown as Any, unknown) as unknown as S;
}

function loosen(schema: Any, unknown: UnknownFields): Any {
  const cache = caches[unknown];
  const known = cache.get(schema);
  if (known) return known;
  const def = schema._zod.def;
  const inner = (key: string) => loosen(def[key] as Any, unknown);
  let copy: Any;
  switch (def.type) {
    case "object": {
      const shape = def.shape as Record<string, Any>;
      copy = schema.clone({
        ...def,
        shape: Object.fromEntries(
          Object.entries(shape).map(([key, value]) => [key, loosen(value, unknown)]),
        ),
        catchall: unknown === "keep" ? z.unknown() : undefined,
      });
      break;
    }
    case "array":
      copy = schema.clone({ ...def, element: inner("element") });
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "nonoptional":
    case "readonly":
    case "catch":
      copy = schema.clone({ ...def, innerType: inner("innerType") });
      break;
    case "union":
      copy = schema.clone({
        ...def,
        options: (def.options as Any[]).map((option) => loosen(option, unknown)),
      });
      break;
    case "record":
      copy = schema.clone({ ...def, valueType: inner("valueType") });
      break;
    case "pipe":
      copy = schema.clone({ ...def, in: inner("in"), out: inner("out") });
      break;
    case "intersection":
      copy = schema.clone({ ...def, left: inner("left"), right: inner("right") });
      break;
    default:
      copy = schema;
  }
  cache.set(schema, copy);
  return copy;
}
