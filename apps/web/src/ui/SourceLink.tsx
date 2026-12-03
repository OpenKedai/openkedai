import type { HubInfo } from "@openkedai/sync";
import { useEffect, useState } from "react";
import { t } from "../lib/i18n";

let source: Promise<string | undefined> | undefined;

/** Where this hub's source code is (AGPL section 13, ADR 0037), asked once per page load. */
function sourceUrl(): Promise<string | undefined> {
  source ??= fetch("/api/hub", { credentials: "omit", headers: { accept: "application/json" } })
    .then((response) => (response.ok ? (response.json() as Promise<HubInfo>) : undefined))
    .then((info) =>
      info?.sourceUrl && /^https?:\/\//.test(info.sourceUrl) ? info.sourceUrl : undefined,
    )
    .catch(() => {
      // Unreachable for now: the next page to show the link asks again.
      source = undefined;
      return undefined;
    });
  return source;
}

/** A small "Source code" link, shown once the hub has said where its source is. */
export function SourceLink({ className }: { className: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let mounted = true;
    void sourceUrl().then((found) => {
      if (mounted) setUrl(found);
    });
    return () => {
      mounted = false;
    };
  }, []);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      {t("app.sourceCode")}
    </a>
  );
}
