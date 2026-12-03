import { useBlocker } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { t } from "../lib/i18n";
import { Button } from "./controls";

/**
 * A settings form's values, and whether they differ from what the hub has. Devices get a change
 * as soon as it's saved, so nothing is saved until the manager presses Save (the save bar).
 */
export function useDraft<T>(loaded: T | undefined) {
  const [saved, setSaved] = useState<T>();
  const [draft, setDraft] = useState<T>();
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (loaded === undefined || saved !== undefined) return;
    setSaved(loaded);
    setDraft(loaded);
  }, [loaded, saved]);
  // "Saved" shows for a moment, then the bar goes away.
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 3000);
    return () => clearTimeout(timer);
  }, [justSaved]);
  const dirty = draft !== undefined && JSON.stringify(draft) !== JSON.stringify(saved);
  return {
    draft,
    dirty,
    justSaved: justSaved && !dirty,
    change: (next: T) => {
      setDraft(next);
      setJustSaved(false);
    },
    discard: () => setDraft(saved),
    /** After the hub took the changes: `value` is what it now has (the draft by default). */
    markSaved: (value?: T) => {
      const next = value ?? draft;
      setSaved(next);
      setDraft(next);
      setJustSaved(true);
    },
  };
}

/**
 * The bar at the bottom of a settings page: it appears once something changes, with Discard and
 * Save, says "Saved" for a moment after saving, and asks before leaving with unsaved changes.
 * Put it inside the page's form: Save submits it.
 */
export function SaveBar({
  dirty,
  justSaved,
  pending,
  problem,
  onDiscard,
}: {
  dirty: boolean;
  justSaved: boolean;
  pending: boolean;
  /** Why the last save didn't go through. */
  problem?: string | undefined;
  onDiscard: () => void;
}) {
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm(t("office.unsavedLeave")),
    enableBeforeUnload: dirty,
  });
  if (!dirty && !justSaved) return null;
  return (
    <>
      {/* index.css leaves room under the page while this shows, so it never covers the end. */}
      <div
        data-save-bar
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-overlay/95 backdrop-blur motion-safe:animate-[ok-rise_180ms_cubic-bezier(0.2,0.8,0.2,1)] lg:left-60"
      >
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-end gap-3 px-4 py-3 sm:px-6">
          <p
            role={problem ? "alert" : "status"}
            className={`mr-auto text-sm ${problem ? "font-medium text-danger" : dirty ? "text-muted" : "font-medium text-success"}`}
          >
            {problem ?? (dirty ? t("office.unsaved") : t("office.saved"))}
          </p>
          {dirty && (
            <>
              <Button variant="ghost" onClick={onDiscard} disabled={pending}>
                {t("office.discard")}
              </Button>
              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? t("office.saving") : t("office.save")}
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
