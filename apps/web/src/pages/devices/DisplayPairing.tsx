import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { time } from "../../lib/format";
import { useHubFeature } from "../../lib/hub";
import { t } from "../../lib/i18n";
import { Button, Field, Select } from "../../ui/controls";
import { Dialog, ErrorNotice, Loading, Notice } from "../../ui/layout";
import { QrCode } from "../../ui/QrCode";

/** Where the hub serves the display page (ADR 0041). */
const DISPLAY_PATH = "/display";

type Pairing = { code: string; expiresAt: string; addresses: string[]; link: string };
export type Till = { id: string; name: string };

/** Whether this hub has customer displays (ADR 0041, the `customer-display` feature). */
export function useCustomerDisplays(): boolean {
  return useHubFeature("customer-display");
}

/**
 * Add a customer display: choose the till it follows, then a code (and the QR of its link) to
 * enter on the display. The binding is made here by staff, never on the display (ADR 0041).
 */
export function DisplayPairing({ tills, onClose }: { tills: Till[]; onClose: () => void }) {
  const [tillId, setTillId] = useState(tills.length === 1 ? (tills[0]?.id ?? "") : "");
  const query = useQuery({
    queryKey: ["display-pairing", tillId],
    queryFn: () => post<Pairing>("/api/admin/display/pairing", { registerId: tillId }),
    enabled: tillId !== "",
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const pairing = tillId ? query.data : undefined;
  return (
    <Dialog title={t("office.display.add")} onClose={onClose} closeButton={false}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("office.display.steps")}</p>
        {tills.length === 0 ? (
          <Notice>{t("office.display.noTills")}</Notice>
        ) : (
          <Field label={t("office.display.chooseTill")}>
            {(id) => (
              <Select id={id} value={tillId} onChange={(e) => setTillId(e.target.value)}>
                {tillId === "" && <option value="">—</option>}
                {tills.map((till) => (
                  <option key={till.id} value={till.id}>
                    {till.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <ErrorNotice error={query.error} />
        {pairing ? (
          <>
            <div className="flex justify-center">
              <QrCode value={pairing.link} label={t("office.display.add")} size={220} />
            </div>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-quiet">{t("office.devices.code")}</dt>
                <dd
                  className="font-mono text-2xl font-semibold tracking-widest"
                  data-testid="display-pairing-code"
                >
                  {pairing.code}
                </dd>
              </div>
              <div>
                <dt className="text-quiet">{t("office.display.address")}</dt>
                {pairing.addresses.map((address) => (
                  <dd key={address} className="font-mono break-all">
                    {`${address}${DISPLAY_PATH}`}
                  </dd>
                ))}
              </div>
            </dl>
            <Notice>{t("office.devices.expires", { time: time(pairing.expiresAt) })}</Notice>
          </>
        ) : (
          tillId !== "" && query.isFetching && <Loading />
        )}
        <div className="flex justify-end gap-3">
          {tillId !== "" && (
            <Button onClick={() => void query.refetch()}>{t("office.devices.newCode")}</Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t("office.close")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
