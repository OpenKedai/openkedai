import { type RefObject, useEffect, useRef, useState } from "react";

/** The open modals, newest last: only the top one answers Escape and Tab. */
const open: HTMLElement[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What every dialog, sheet and side menu does with the keyboard: Escape closes it, focus moves
 * into it (unless a field there already has it), Tab stays inside it, the page behind doesn't
 * scroll, and focus goes back to where it was (usually the button that opened it) on close.
 */
export function useModal(ref: RefObject<HTMLElement | null>, onClose: () => void): void {
  // The latest onClose, so a parent passing a new function each render doesn't re-run the setup.
  const close = useRef(onClose);
  close.current = onClose;
  // Read while rendering: a field with autoFocus inside takes focus before any effect runs.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (!box.contains(document.activeElement)) {
      const first = box.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? box).focus({ preventScroll: true });
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    open.push(box);

    const onKey = (event: KeyboardEvent) => {
      if (open.at(-1) !== box) return;
      if (event.key === "Escape") {
        // Escape while typing Chinese with an input method cancels the word, not the form.
        if (event.isComposing) return;
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (item) => item.offsetParent !== null || item === document.activeElement,
      );
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first || !box.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(box), 1);
      document.body.style.overflow = overflow;
      // Back to the opener, if it's still on the page.
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref, opener]);
}
