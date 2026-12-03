import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { del, get, patch, post, put } from "../lib/api";
import { t } from "../lib/i18n";
import { useSession } from "../lib/session";
import { Button, Field, FormButtons, RowButton, Select, TextInput } from "../ui/controls";
import { Card, Cell, Dialog, ErrorNotice, Loading, Page, Table } from "../ui/layout";

type Role = "owner" | "manager" | "cashier";
type Member = { id: string; name: string; role: Role; email: string | null };
type StaffData = { staff: Member[]; me: string };

const staffQuery = { queryKey: ["staff"], queryFn: () => get<StaffData>("/api/admin/staff") };

/** Staff and their POS PINs, and who may sign in to the back office. */
export function Staff() {
  const session = useSession();
  const query = useQuery(staffQuery);
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [access, setAccess] = useState<Member | null>(null);
  const queryClient = useQueryClient();
  const set = (data: StaffData) => queryClient.setQueryData(staffQuery.queryKey, data);
  const takeAccess = useMutation({
    mutationFn: (member: Member) => del<StaffData>(`/api/admin/staff/${member.id}/access`),
    onSuccess: set,
  });
  const archive = useMutation({
    mutationFn: (member: Member) =>
      patch<StaffData>(`/api/admin/staff/${member.id}`, { archived: true }),
    onSuccess: set,
  });
  const isOwner = session.staff.role === "owner";
  const data = query.data;

  return (
    <Page
      title={t("office.staff.title")}
      actions={
        <Button variant="primary" onClick={() => setEditing("new")}>
          {t("office.staff.add")}
        </Button>
      }
    >
      <p className="text-sm text-quiet">{t("office.staff.accessHint")}</p>
      <ErrorNotice error={query.error ?? takeAccess.error ?? archive.error} />
      {!data ? (
        query.isLoading && <Loading />
      ) : (
        <Card>
          <Table
            head={[
              t("office.staff.name"),
              t("office.staff.role"),
              { label: t("office.staff.signIn"), wide: true },
              { label: "", wide: true },
            ]}
          >
            {data.staff.map((member) => {
              const mayEdit = isOwner || member.role !== "owner";
              return (
                <tr key={member.id}>
                  <Cell>
                    {mayEdit ? (
                      <RowButton onClick={() => setEditing(member)}>{member.name}</RowButton>
                    ) : (
                      <span className="font-medium">{member.name}</span>
                    )}
                    {member.id === data.me && (
                      <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-xs text-muted">
                        {t("office.staff.you")}
                      </span>
                    )}
                  </Cell>
                  <Cell>{t(`office.staff.role.${member.role}`)}</Cell>
                  <Cell wide className="text-muted">
                    {member.email ?? (member.role === "cashier" ? "" : t("office.staff.noSignIn"))}
                  </Cell>
                  <Cell wide className="whitespace-nowrap text-right">
                    {mayEdit && (
                      <Button variant="ghost" onClick={() => setEditing(member)}>
                        {t("office.edit")}
                      </Button>
                    )}
                    {isOwner && member.role !== "cashier" && (
                      <Button variant="ghost" onClick={() => setAccess(member)}>
                        {t("office.staff.giveAccess")}
                      </Button>
                    )}
                    {isOwner && member.email && member.id !== data.me && (
                      <Button variant="ghost" onClick={() => takeAccess.mutate(member)}>
                        {t("office.staff.takeAccess")}
                      </Button>
                    )}
                    {mayEdit && member.id !== data.me && (
                      <Button
                        variant="dangerGhost"
                        onClick={() =>
                          window.confirm(t("office.staff.confirmArchive", { name: member.name })) &&
                          archive.mutate(member)
                        }
                      >
                        {t("office.staff.archive")}
                      </Button>
                    )}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        </Card>
      )}
      {editing && (
        <StaffForm
          member={editing === "new" ? undefined : editing}
          isOwner={isOwner}
          isMe={editing !== "new" && editing.id === data?.me}
          onDone={(next) => {
            if (next) set(next);
            setEditing(null);
          }}
          onAccess={
            editing !== "new" && isOwner && editing.role !== "cashier"
              ? () => {
                  setAccess(editing);
                  setEditing(null);
                }
              : undefined
          }
          onArchive={
            editing !== "new" && editing.id !== data?.me
              ? () => {
                  if (!window.confirm(t("office.staff.confirmArchive", { name: editing.name })))
                    return;
                  archive.mutate(editing);
                  setEditing(null);
                }
              : undefined
          }
        />
      )}
      {access && (
        <AccessForm
          member={access}
          onDone={(next) => {
            if (next) set(next);
            setAccess(null);
          }}
        />
      )}
    </Page>
  );
}

function StaffForm({
  member,
  isOwner,
  isMe,
  onDone,
  onAccess,
  onArchive,
}: {
  member: Member | undefined;
  isOwner: boolean;
  isMe: boolean;
  onDone: (data?: StaffData) => void;
  onAccess?: (() => void) | undefined;
  onArchive?: (() => void) | undefined;
}) {
  const [name, setName] = useState(member?.name ?? "");
  const [role, setRole] = useState<Role>(member?.role ?? "cashier");
  const [pin, setPin] = useState("");
  const save = useMutation({
    mutationFn: () =>
      member
        ? patch<StaffData>(`/api/admin/staff/${member.id}`, {
            name,
            ...(!isMe && { role }),
            ...(pin && { pin }),
          })
        : post<StaffData>("/api/admin/staff", { name, role, pin }),
    onSuccess: onDone,
  });
  return (
    <Dialog title={member ? member.name : t("office.staff.add")} onClose={() => onDone()}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.staff.name")}>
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
        <Field label={t("office.staff.role")}>
          {(id) => (
            <Select
              id={id}
              value={role}
              disabled={isMe}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {isOwner && <option value="owner">{t("office.staff.role.owner")}</option>}
              <option value="manager">{t("office.staff.role.manager")}</option>
              <option value="cashier">{t("office.staff.role.cashier")}</option>
            </Select>
          )}
        </Field>
        <Field
          label={member ? t("office.staff.newPin") : t("office.staff.pin")}
          hint={t("office.setup.error.pin")}
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              type="password"
              autoComplete="off"
              required={!member}
              pattern="\d{4,8}"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
          )}
        </Field>
        {onAccess && (
          <Button variant="ghost" onClick={onAccess}>
            {t("office.staff.giveAccess")}
          </Button>
        )}
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={() => onDone()}
          onDelete={onArchive}
          deleteLabel={t("office.staff.archive")}
        />
      </form>
    </Dialog>
  );
}

function AccessForm({ member, onDone }: { member: Member; onDone: (data?: StaffData) => void }) {
  const [email, setEmail] = useState(member.email ?? "");
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () => put<StaffData>(`/api/admin/staff/${member.id}/access`, { email, password }),
    onSuccess: onDone,
  });
  return (
    <Dialog title={`${t("office.staff.signIn")}: ${member.name}`} onClose={() => onDone()}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.signIn.email")}>
          {(id) => (
            <TextInput
              id={id}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.redeem.password")}>
          {(id) => (
            <TextInput
              id={id}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <ErrorNotice error={save.error} />
        <FormButtons pending={save.isPending} onCancel={() => onDone()} />
      </form>
    </Dialog>
  );
}
