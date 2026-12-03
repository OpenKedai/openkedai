import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post, put } from "../lib/api";
import { t } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Button, Checkbox, Field, Select, TextInput } from "../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page } from "../ui/layout";
import { SaveBar, useDraft } from "../ui/SaveBar";

type Localized = string | Record<string, string>;
type SettingField = {
  key: string;
  label: Localized;
  help?: Localized;
  type: "text" | "number" | "boolean" | "select";
  secret?: boolean;
  default?: string | number | boolean;
  options?: { value: string; label: Localized }[];
};
type TenantStatus = {
  tenantId: string;
  state: "running" | "failed";
  problem?: string;
  events?: { state: string; lastError?: string; failedEventId?: string };
};
type PluginStatus =
  | {
      id: string;
      name: Localized;
      version: string;
      description?: Localized;
      state: "running" | "failed";
      problem?: string;
      tenants: TenantStatus[];
    }
  | { source: string; state: "not loaded"; problem: string };
type Settings = {
  fields: SettingField[];
  values: Record<string, string | number | boolean | undefined>;
};
type Value = string | number | boolean | null;
/** What's been changed and not saved yet, by plugin and setting. */
type Changes = Record<string, Record<string, Value>>;
const NO_CHANGES: Changes = {};

/** Plugin names and labels may be given per language; English until M8. */
const text = (value: Localized | undefined) =>
  value === undefined
    ? ""
    : typeof value === "string"
      ? value
      : (value.en ?? Object.values(value)[0] ?? "");

/** Installed plugins: their state for this shop, and their settings forms (ADR 0018). */
export function Plugins() {
  const session = useSession();
  const query = useQuery({
    queryKey: ["plugins"],
    queryFn: () => get<{ plugins: PluginStatus[] }>("/api/plugins"),
  });
  const queryClient = useQueryClient();
  // Every plugin's settings save together, with the page's save bar.
  const draft = useDraft(NO_CHANGES);
  const changes = draft.draft ?? NO_CHANGES;
  const save = useMutation({
    mutationFn: (all: Changes) =>
      Promise.all(
        Object.entries(all).map(async ([pluginId, values]) => {
          const saved = await put<Settings>(`/api/plugins/${pluginId}/settings`, values);
          queryClient.setQueryData(["plugins", pluginId, "settings"], saved);
        }),
      ),
  });
  const plugins = query.data?.plugins;
  return (
    <Page title={t("office.plugins.title")}>
      <ErrorNotice error={query.error} />
      {!plugins ? (
        query.isLoading && <Loading />
      ) : plugins.length === 0 ? (
        <Card>
          <p className="text-sm text-quiet">{t("office.plugins.empty")}</p>
        </Card>
      ) : (
        plugins.map((plugin) =>
          plugin.state === "not loaded" ? (
            <Card key={plugin.source} title={plugin.source}>
              <Notice tone="error">
                {t("office.plugins.failed")}: {plugin.problem}
              </Notice>
            </Card>
          ) : (
            <PluginCard
              key={plugin.id}
              plugin={plugin}
              shopId={session.shop.id}
              changes={changes[plugin.id] ?? {}}
              onChange={(key, value) =>
                draft.change({ ...changes, [plugin.id]: { ...changes[plugin.id], [key]: value } })
              }
            />
          ),
        )
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const sent = changes;
          save.mutate(sent, { onSuccess: () => draft.markSaved(NO_CHANGES) });
        }}
      >
        <SaveBar
          dirty={draft.dirty}
          justSaved={draft.justSaved}
          pending={save.isPending}
          problem={save.error ? t("office.error", { message: save.error.message }) : undefined}
          onDiscard={() => {
            save.reset();
            draft.discard();
          }}
        />
      </form>
    </Page>
  );
}

function PluginCard({
  plugin,
  shopId,
  changes,
  onChange,
}: {
  plugin: Extract<PluginStatus, { id: string }>;
  shopId: string;
  changes: Record<string, Value>;
  onChange: (key: string, value: Value) => void;
}) {
  const status = plugin.tenants.find((tenant) => tenant.tenantId === shopId);
  const queryClient = useQueryClient();
  const skip = useMutation({
    mutationFn: () => post(`/api/plugins/${plugin.id}/skip-failed-event`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["plugins"] }),
  });
  const failing = status?.events?.state === "failing";
  return (
    <Card
      title={
        <>
          {text(plugin.name)}{" "}
          <span className="ml-1 text-sm font-normal text-quiet tabular-nums">{plugin.version}</span>
        </>
      }
    >
      <div className="space-y-4">
        {plugin.description && <p className="text-sm text-muted">{text(plugin.description)}</p>}
        {plugin.problem || status?.problem ? (
          <Notice tone="error">{plugin.problem ?? status?.problem}</Notice>
        ) : failing ? (
          <Notice tone="error">
            <p>{t("office.plugins.error", { message: status?.events?.lastError ?? "" })}</p>
            <Button
              className="mt-2"
              variant="danger"
              onClick={() => skip.mutate()}
              disabled={skip.isPending}
            >
              {t("office.plugins.skip")}
            </Button>
          </Notice>
        ) : null}
        <ErrorNotice error={skip.error} />
        {plugin.state === "running" && (
          <PluginSettings pluginId={plugin.id} changes={changes} onChange={onChange} />
        )}
      </div>
    </Card>
  );
}

function PluginSettings({
  pluginId,
  changes,
  onChange,
}: {
  pluginId: string;
  changes: Record<string, Value>;
  onChange: (key: string, value: Value) => void;
}) {
  const query = useQuery({
    queryKey: ["plugins", pluginId, "settings"],
    queryFn: () => get<Settings>(`/api/plugins/${pluginId}/settings`),
  });
  const settings = query.data;
  if (!settings || settings.fields.length === 0) return null;
  const current = (field: SettingField) =>
    field.key in changes ? changes[field.key] : (settings.values[field.key] ?? field.default);
  const change = (field: SettingField, value: Value) => onChange(field.key, value);

  return (
    <div className="space-y-4 border-t border-border-soft pt-4">
      <h3 className="text-sm font-semibold">{t("office.plugins.settings")}</h3>
      {settings.fields.map((field) => {
        const value = current(field);
        if (field.type === "boolean") {
          return (
            <Checkbox
              key={field.key}
              label={text(field.label)}
              checked={Boolean(value)}
              onChange={(on) => change(field, on)}
            />
          );
        }
        return (
          <Field key={field.key} label={text(field.label)} hint={text(field.help)}>
            {(id) =>
              field.type === "select" ? (
                <Select
                  id={id}
                  value={String(value ?? "")}
                  onChange={(e) => change(field, e.target.value)}
                >
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {text(option.label)}
                    </option>
                  ))}
                </Select>
              ) : field.secret ? (
                <div className="flex gap-2">
                  <TextInput
                    id={id}
                    type="password"
                    autoComplete="off"
                    placeholder={settings.values[field.key] ? t("office.plugins.secretSet") : ""}
                    value={typeof changes[field.key] === "string" ? String(changes[field.key]) : ""}
                    onChange={(e) => change(field, e.target.value)}
                  />
                  {Boolean(settings.values[field.key]) && (
                    <Button variant="ghost" onClick={() => change(field, null)}>
                      {t("office.plugins.clear")}
                    </Button>
                  )}
                </div>
              ) : (
                <TextInput
                  id={id}
                  type={field.type === "number" ? "number" : "text"}
                  value={value === null || value === undefined ? "" : String(value)}
                  onChange={(e) =>
                    change(
                      field,
                      field.type === "number"
                        ? e.target.value === ""
                          ? null
                          : Number(e.target.value)
                        : e.target.value,
                    )
                  }
                />
              )
            }
          </Field>
        );
      })}
    </div>
  );
}
