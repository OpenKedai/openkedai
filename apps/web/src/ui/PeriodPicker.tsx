import { isoDate } from "../lib/format";
import { t } from "../lib/i18n";
import { Button, Field, TextInput } from "./controls";

export type Period = { from: string; to: string };

/** Today, yesterday, the last 7 days and this month, as local dates. */
export function presets(): { label: string; period: Period }[] {
  const today = new Date();
  const day = (offset: number) => {
    const date = new Date(today);
    date.setDate(date.getDate() + offset);
    return isoDate(date);
  };
  const monthStart = isoDate(new Date(today.getFullYear(), today.getMonth(), 1));
  return [
    { label: t("office.reports.today"), period: { from: day(0), to: day(0) } },
    { label: t("office.reports.yesterday"), period: { from: day(-1), to: day(-1) } },
    { label: t("office.reports.week"), period: { from: day(-6), to: day(0) } },
    { label: t("office.reports.month"), period: { from: monthStart, to: day(0) } },
  ];
}

/** The quick periods as buttons, and the dates to pick any other. */
export function PeriodPicker({
  period,
  onChange,
}: {
  period: Period;
  onChange: (period: Period) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-wrap gap-2">
        {presets().map((choice) => {
          const active = choice.period.from === period.from && choice.period.to === period.to;
          return (
            <Button
              key={choice.label}
              variant={active ? "primary" : "secondary"}
              onClick={() => onChange(choice.period)}
            >
              {choice.label}
            </Button>
          );
        })}
      </div>
      <div className="flex flex-1 flex-wrap gap-3 sm:justify-end">
        <Field label={t("office.reports.from")}>
          {(id) => (
            <TextInput
              id={id}
              type="date"
              value={period.from}
              max={period.to}
              onChange={(e) => e.target.value && onChange({ ...period, from: e.target.value })}
            />
          )}
        </Field>
        <Field label={t("office.reports.to")}>
          {(id) => (
            <TextInput
              id={id}
              type="date"
              value={period.to}
              min={period.from}
              onChange={(e) => e.target.value && onChange({ ...period, to: e.target.value })}
            />
          )}
        </Field>
      </div>
    </div>
  );
}
