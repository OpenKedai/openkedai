import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { del } from "../lib/api";
import { useHubFeature } from "../lib/hub";
import { t } from "../lib/i18n";
import { useSession } from "../lib/session";
import { LanguageSelect } from "./LanguageSelect";
import { usePageTitle } from "./layout";
import { SourceLink } from "./SourceLink";
import { ThemeSelect } from "./ThemeSelect";
import { Mark, Wordmark } from "./Wordmark";

/** The pages in groups, so the menu reads as four short lists. */
const NAV = [
  {
    group: "office.nav.group.sales",
    items: [
      { to: "/", label: "office.nav.reports" },
      { to: "/shifts", label: "office.nav.shifts" },
      { to: "/hours", label: "office.nav.attendance" },
    ],
  },
  {
    group: "office.nav.group.service",
    items: [
      { to: "/menu", label: "office.nav.menu" },
      // Only when the hub lists the feature (ADR 0040); the same build always does.
      { to: "/stock", label: "office.nav.stock", feature: "stock" },
      { to: "/tables", label: "office.nav.tables" },
      { to: "/kitchen", label: "office.nav.kitchen" },
      { to: "/qr", label: "office.nav.guest" },
    ],
  },
  {
    group: "office.nav.shop",
    items: [
      { to: "/staff", label: "office.nav.staff" },
      { to: "/payments", label: "office.nav.payments" },
      { to: "/einvoice", label: "office.nav.einvoice" },
      { to: "/settings", label: "office.nav.settings" },
    ],
  },
  {
    group: "office.nav.group.system",
    items: [
      { to: "/devices", label: "office.nav.devices" },
      { to: "/plugins", label: "office.nav.plugins" },
      { to: "/account", label: "office.nav.account" },
    ],
  },
] as const;

/** The signed-in layout: a sidebar on wide screens, a top bar with a menu button on phones. */
export function Shell() {
  const session = useSession();
  const stock = useHubFeature("stock");
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => del("/api/session"),
    onSettled: async () => {
      queryClient.clear();
      await navigate({ to: "/sign-in" });
    },
  });

  // Escape folds the phone's menu away again.
  useEffect(() => {
    if (!open) return;
    // Not while a dialog is open over the page: Escape closes that first (ui/useModal.ts).
    const onKey = (event: KeyboardEvent) =>
      event.key === "Escape" && !document.querySelector('[aria-modal="true"]') && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const nav = (
    <nav className="flex flex-col gap-4 p-3" aria-label={t("office.nav.open")}>
      {NAV.map(({ group, items }) => (
        <div key={group} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-quiet">
            {t(group)}
          </p>
          {items
            .filter((item) => !("feature" in item) || stock)
            .map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                activeOptions={{ exact: item.to === "/" }}
                // Hover only where it isn't the current page, so that one keeps its amber.
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink-soft transition-colors [&:not([data-status=active])]:hover:bg-chip/70 [&:not([data-status=active])]:hover:text-ink"
                activeProps={{ className: "bg-primary-tint text-primary-strong" }}
              >
                {t(item.label)}
              </Link>
            ))}
        </div>
      ))}
      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <button
          type="button"
          onClick={() => signOut.mutate()}
          disabled={signOut.isPending}
          className="rounded-lg px-3 py-1.5 text-left text-sm font-medium text-muted transition-colors hover:bg-chip/70 hover:text-ink"
        >
          {t("office.nav.signOut")}
        </button>
        <SourceLink className="self-start px-3 text-xs text-quiet hover:underline" />
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden w-60 shrink-0 border-r border-border bg-subtle lg:block">
        <div className="sticky top-0">
          <ShopName name={session.shop.name} who={session.staff.name} />
          {nav}
        </div>
      </aside>
      {/* Phones and tablets: one slim sticky row, so the page keeps the screen. */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-subtle/95 px-4 py-2 backdrop-blur sm:px-6 lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <Mark className="size-6 shrink-0 text-primary" />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-ink">{session.shop.name}</p>
            <p className="truncate text-xs text-quiet">{session.staff.name}</p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="office-nav"
          onClick={() => setOpen(!open)}
          className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ring-1 transition-colors ${open ? "bg-chip/70 text-ink ring-control" : "text-ink-soft ring-control hover:bg-chip/60"}`}
        >
          {t("office.nav.open")}
        </button>
      </header>
      {open && (
        <div
          id="office-nav"
          className="border-b border-border bg-subtle shadow-sm motion-safe:animate-[ok-fade_150ms_ease-out] lg:hidden"
        >
          {nav}
        </div>
      )}
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}

function ShopName({ name, who }: { name: string; who: string }) {
  return (
    <div className="px-6 py-4 lg:py-6">
      <Wordmark className="text-sm" />
      <p className="mt-2 truncate text-base font-semibold text-ink">{name}</p>
      <p className="truncate text-xs text-quiet">{who}</p>
    </div>
  );
}

/** The signed-out layout: one centred card. */
export function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  usePageTitle(title);
  return (
    <div className="flex min-h-dvh items-start justify-center px-4 py-10 sm:items-center">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Wordmark className="text-xl" />
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        <div className="rounded-2xl bg-raised p-6 shadow-sm ring-1 ring-border">{children}</div>
        <div className="mx-auto max-w-48 space-y-3">
          <LanguageSelect />
          <ThemeSelect />
        </div>
        <p className="text-center">
          <SourceLink className="text-xs text-quiet hover:underline" />
        </p>
      </div>
    </div>
  );
}
