import { type DependencyList, useCallback, useEffect, useState } from "react";

/** Runs an async load when its dependencies change, with a `reload` for after edits. */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList) {
  const [value, setValue] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: callers pass the dependencies of `load`
  const run = useCallback(load, deps);

  const reload = useCallback(async () => {
    try {
      setValue(await run());
      setError(null);
    } catch (caught) {
      setError(String(caught));
    }
  }, [run]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { value, error, reload, setValue };
}
