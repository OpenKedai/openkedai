import type { AttendanceSession } from "@openkedai/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { Field, FormButtons, Select, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice } from "../../ui/layout";

/** A clock time as shown: `HH:MM` in the time it was written with (the device's). */
export function clockTime(iso: string): string {
  return iso.slice(11, 16);
}

/** Minutes as hours to two places, e.g. 510 → `8.50`, the way the CSV gives them. */
export function decimalHours(minutes: number): string {
  const hundredths = Math.round((minutes * 100) / 60);
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
}

/** A local date and time typed in the browser, as an ISO time with the browser's UTC offset. */
export function localIso(date: string, time: string): string {
  const offset = -new Date(`${date}T${time}:00`).getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
  const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
  return `${date}T${time}:00${sign}${hours}:${minutes}`;
}

type Kind = "in" | "out";

/**
 * Fixes a clock-in or clock-out (ADR 0034): type the right time to add or move it, or remove a
 * wrong one. Each fix is kept as a new event with who made it and why; nothing is edited.
 */
export function FixDialog({
  session,
  date,
  names,
  onClose,
}: {
  /** The session being fixed; absent to add a missed time for anyone. */
  session?: AttendanceSession | undefined;
  /** The date offered for a new time. */
  date: string;
  names: Record<string, string>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Kind>(session && !session.out ? "out" : "in");
  const [memberId, setMemberId] = useState(session?.staffId ?? "");
  const current = session?.[kind];
  const [day, setDay] = useState(current?.at.slice(0, 10) ?? session?.date ?? date);
  const [time, setTime] = useState(current ? clockTime(current.at) : "");
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: (remove: boolean) =>
      post("/api/admin/attendance/corrections", {
        staffMemberId: session?.staffId ?? memberId,
        reason,
        ...(current && { remove: current.eventId }),
        ...(!remove && { add: { kind, at: localIso(day, time) } }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reports", "attendance"] });
      onClose();
    },
  });
  const choose = (next: Kind) => {
    const punch = session?.[next];
    setKind(next);
    setDay(punch?.at.slice(0, 10) ?? session?.date ?? date);
    setTime(punch ? clockTime(punch.at) : "");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(false);
  };
  const title = session
    ? t("office.attendance.fixTitle", {
        name: names[session.staffId] ?? session.staffId,
        date: session.date,
      })
    : t("office.attendance.newTime");

  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!session && (
          <Field label={t("office.attendance.member")}>
            {(id) => (
              <Select
                id={id}
                required
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
              >
                <option value="" />
                {Object.entries(names).map(([staffId, name]) => (
                  <option key={staffId} value={staffId}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t("office.attendance.kind")}>
          {(id) => (
            <Select id={id} value={kind} onChange={(e) => choose(e.target.value as Kind)}>
              <option value="in">{t("office.attendance.addIn")}</option>
              <option value="out">{t("office.attendance.addOut")}</option>
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("office.attendance.date")}>
            {(id) => (
              <TextInput
                id={id}
                type="date"
                required
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.attendance.time")}>
            {(id) => (
              <TextInput
                id={id}
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t("office.attendance.reason")}>
          {(id) => (
            <TextInput
              id={id}
              required
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          onDelete={current && reason.trim() ? () => save.mutate(true) : undefined}
          {...(current && {
            deleteLabel: t("office.attendance.remove", { time: clockTime(current.at) }),
          })}
        />
      </form>
    </Dialog>
  );
}
