import type { AttendanceSession } from "@openkedai/core";
import { listStaff, type StaffMember } from "@openkedai/db";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { clockInRequired, openSession } from "../pos/attendance";
import { scopeOf } from "../pos/context";
import { useReadyPos } from "./pos-provider";
import { useAsync } from "./use-async";

export type ClockState = {
  /** The signed-in staff member's open session, if clocked in. */
  session?: AttendanceSession;
  /** Whether this device needs them clocked in to sell. */
  required: boolean;
};

/** The signed-in staff member's clock, reloaded on focus and when other devices sync. */
export function useClock(): ClockState & { reload: () => Promise<void> } {
  const { ctx, staff, dataVersion } = useReadyPos();
  const [state, setState] = useState<ClockState>({ required: false });
  const reload = useCallback(async () => {
    const [session, required] = await Promise.all([
      openSession(ctx, staff.id),
      clockInRequired(ctx),
    ]);
    setState(session ? { session, required } : { required });
  }, [ctx, staff.id]);
  useFocusEffect(
    // biome-ignore lint/correctness/useExhaustiveDependencies: dataVersion is the reload signal
    useCallback(() => {
      void reload();
    }, [reload, dataVersion]),
  );
  return { ...state, reload };
}

/** The shop's staff (not removed ones), and their names by id, for "sold by" and hours. */
export function useStaff(): { members: StaffMember[]; names: Record<string, string> } {
  const { ctx, dataVersion } = useReadyPos();
  const { value } = useAsync(() => listStaff(ctx.db, scopeOf(ctx)), [ctx, dataVersion]);
  const members = value ?? [];
  return {
    members,
    names: Object.fromEntries(members.map((member) => [member.id, member.name])),
  };
}
