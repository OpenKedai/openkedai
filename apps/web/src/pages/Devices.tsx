import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { get, patch, post } from "../lib/api";
import { dateTime, time } from "../lib/format";
import { t } from "../lib/i18n";
import { Button, Field, FormButtons, RowButton, TextInput } from "../ui/controls";
import { Card, Cell, Dialog, ErrorNotice, Loading, Notice, Page, Table } from "../ui/layout";
import { QrCode } from "../ui/QrCode";
import { DisplayPairing, useCustomerDisplays } from "./devices/DisplayPairing";

type Device = {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  removedAt: string | null;
  lastSeenAt: string | null;
  /** A customer display follows the till `registerId` (ADR 0041). */
  kind?: "device" | "display";
  registerId?: string;
};
type DeviceData = { devices: Device[] };
type Pairing = { code: string; expiresAt: string; addresses: string[]; link: string };

const devicesQuery = {
  queryKey: ["devices"],
  queryFn: () => get<DeviceData>("/api/admin/devices"),
  refetchInterval: 30_000,
};

/** The shop's POS devices and customer displays: pair, rename and remove. */
export function Devices() {
  const search = useSearch({ strict: false }) as { pair?: boolean };
  const query = useQuery(devicesQuery);
  const [pairing, setPairing] = useState(Boolean(search.pair));
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [addingDisplay, setAddingDisplay] = useState(false);
  const displays = useCustomerDisplays();
  const queryClient = useQueryClient();
  const set = (data: DeviceData) => queryClient.setQueryData(devicesQuery.queryKey, data);
  const remove = useMutation({
    mutationFn: (device: Device) => post<DeviceData>(`/api/admin/devices/${device.id}/remove`),
    onSuccess: set,
  });
  const data = query.data;
  const names = new Map(data?.devices.map((device) => [device.id, device.name]));
  // The tills a display can follow: devices that aren't displays and aren't removed.
  const tills = (data?.devices ?? []).filter(
    (device) => device.kind !== "display" && !device.removedAt,
  );

  return (
    <Page
      title={t("office.devices.title")}
      actions={
        <>
          {displays && (
            <Button onClick={() => setAddingDisplay(true)}>{t("office.display.add")}</Button>
          )}
          <Button variant="primary" onClick={() => setPairing(true)}>
            {t("office.devices.pair")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-quiet">{t("office.devices.hint")}</p>
      <ErrorNotice error={query.error ?? remove.error} />
      {!data ? (
        query.isLoading && <Loading />
      ) : data.devices.length === 0 ? (
        <Card>
          <p className="text-sm text-quiet">{t("office.devices.empty")}</p>
        </Card>
      ) : (
        <Card>
          <Table
            head={[
              { label: t("office.devices.code.column"), wide: true },
              t("office.devices.name"),
              { label: t("office.devices.lastSeen"), wide: true },
              t("office.devices.status"),
              { label: "", wide: true },
            ]}
          >
            {data.devices.map((device) => (
              <tr key={device.id}>
                <Cell wide className="font-mono">
                  {device.code}
                </Cell>
                <Cell>
                  <RowButton onClick={() => setRenaming(device)}>{device.name}</RowButton>
                  <span className="ml-2 font-mono text-xs text-quiet sm:hidden">{device.code}</span>
                  {device.kind === "display" && (
                    <span className="block text-xs text-quiet" data-testid="display-row">
                      {t("office.display.kind", {
                        till: names.get(device.registerId ?? "") ?? "—",
                      })}
                    </span>
                  )}
                </Cell>
                <Cell wide className="text-muted">
                  {device.lastSeenAt ? dateTime(device.lastSeenAt) : t("office.devices.never")}
                </Cell>
                <Cell>
                  {device.removedAt ? (
                    <span className="rounded bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                      {t("office.devices.removed")}
                    </span>
                  ) : (
                    <span className="rounded bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                      {t("office.devices.active")}
                    </span>
                  )}
                </Cell>
                <Cell wide className="whitespace-nowrap text-right">
                  <Button variant="ghost" onClick={() => setRenaming(device)}>
                    {t("office.devices.rename")}
                  </Button>
                  {!device.removedAt && (
                    <Button
                      variant="dangerGhost"
                      onClick={() =>
                        window.confirm(t("office.devices.confirmRemove", { name: device.name })) &&
                        remove.mutate(device)
                      }
                    >
                      {t("office.remove")}
                    </Button>
                  )}
                </Cell>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {pairing && (
        <PairDialog
          onClose={() => {
            setPairing(false);
            void queryClient.invalidateQueries({ queryKey: devicesQuery.queryKey });
          }}
        />
      )}
      {addingDisplay && (
        <DisplayPairing
          tills={tills}
          onClose={() => {
            setAddingDisplay(false);
            void queryClient.invalidateQueries({ queryKey: devicesQuery.queryKey });
          }}
        />
      )}
      {renaming && (
        <RenameDialog
          device={renaming}
          onRemove={
            renaming.removedAt
              ? undefined
              : () => {
                  if (!window.confirm(t("office.devices.confirmRemove", { name: renaming.name })))
                    return;
                  remove.mutate(renaming);
                  setRenaming(null);
                }
          }
          onDone={(next) => {
            if (next) set(next);
            setRenaming(null);
          }}
        />
      )}
    </Page>
  );
}

function PairDialog({ onClose }: { onClose: () => void }) {
  const query = useQuery({
    queryKey: ["pairing"],
    queryFn: () => post<Pairing>("/api/admin/pairing"),
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const pairing = query.data;
  return (
    <Dialog title={t("office.devices.pairTitle")} onClose={onClose} closeButton={false}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("office.devices.pairSteps")}</p>
        <ErrorNotice error={query.error} />
        {pairing ? (
          <>
            <div className="flex justify-center">
              <QrCode value={pairing.link} label={t("office.devices.pairTitle")} size={240} />
            </div>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-quiet">{t("office.devices.code")}</dt>
                <dd
                  className="font-mono text-2xl font-semibold tracking-widest"
                  data-testid="pairing-code"
                >
                  {pairing.code}
                </dd>
              </div>
              <div>
                <dt className="text-quiet">{t("office.devices.addresses")}</dt>
                {pairing.addresses.map((address) => (
                  <dd key={address} className="font-mono">
                    {address}
                  </dd>
                ))}
              </div>
            </dl>
            <Notice>{t("office.devices.expires", { time: time(pairing.expiresAt) })}</Notice>
          </>
        ) : (
          <Loading />
        )}
        <div className="flex justify-end gap-3">
          <Button onClick={() => void query.refetch()}>{t("office.devices.newCode")}</Button>
          <Button variant="primary" onClick={onClose}>
            {t("office.close")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RenameDialog({
  device,
  onDone,
  onRemove,
}: {
  device: Device;
  onDone: (data?: DeviceData) => void;
  onRemove: (() => void) | undefined;
}) {
  const [name, setName] = useState(device.name);
  const save = useMutation({
    mutationFn: () => patch<DeviceData>(`/api/admin/devices/${device.id}`, { name }),
    onSuccess: onDone,
  });
  return (
    <Dialog title={t("office.devices.rename")} onClose={() => onDone()}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.devices.name")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={() => onDone()}
          onDelete={onRemove}
          deleteLabel={t("office.remove")}
        />
      </form>
    </Dialog>
  );
}
