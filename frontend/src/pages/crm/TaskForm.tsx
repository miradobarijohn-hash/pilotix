import { useState, type FormEvent } from "react";
import { useApiMutation } from "../../api/hooks";
import type { ApiError } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import { Button, FormError, Input, Modal, Select, Textarea } from "../../components/ui";
import { AccountPicker, PRIORITIES, TASK_TYPES, useTeam, type Task } from "./shared";

/** Convertit une date ISO en valeur pour <input type="datetime-local"> (heure locale). */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 16);
}

function defaultDue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toLocalInput(d.toISOString());
}

/** Création ou modification d'une tâche / d'un rendez-vous. */
export function TaskForm({
  task,
  account,
  onClose,
}: {
  task?: Task | null;
  account?: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const editing = !!task;
  const { isManager, user } = useAuth();
  const team = useTeam();
  const [acc, setAcc] = useState<{ id: string; name: string } | null>(
    task?.accountId ? { id: task.accountId, name: task.accountName ?? "Compte" } : account ?? null,
  );
  const inv = ["/tasks", "/dashboard", "/accounts"];
  const create = useApiMutation<Task, Record<string, unknown>>("post", "/tasks", { invalidate: inv, success: "Tâche planifiée.", silentError: true, onSuccess: onClose });
  const update = useApiMutation<Task, Record<string, unknown>>("patch", `/tasks/${task?.id}`, { invalidate: inv, success: "Tâche mise à jour.", silentError: true, onSuccess: onClose });
  const m = editing ? update : create;
  const err = m.error as ApiError | null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => {
      const v = String(f.get(k) ?? "").trim();
      return v === "" ? null : v;
    };
    const due = s("dueAt");
    const body: Record<string, unknown> = {
      title: s("title"),
      type: s("type"),
      priority: s("priority"),
      notes: s("notes"),
      dueAt: due ? new Date(due).toISOString() : null,
    };
    if (isManager && s("ownerId")) body.ownerId = s("ownerId");
    if (editing) update.mutate(body);
    else create.mutate({ ...body, accountId: acc?.id ?? null });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? "Modifier la tâche" : "Nouvelle tâche"}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" type="submit" form="crm-task-form" loading={m.isPending}>
            {editing ? "Enregistrer" : "Planifier"}
          </Button>
        </>
      }
    >
      <form id="crm-task-form" className="stack" onSubmit={submit} noValidate>
        <FormError error={err} />
        <Input name="title" label="Intitulé" required minLength={2} defaultValue={task?.title ?? ""} placeholder="Ex. Rappeler pour le devis" error={err?.fieldError("title")} autoFocus />
        <div className="form-grid">
          <Select name="type" label="Type" options={[...TASK_TYPES]} defaultValue={task?.type ?? "Relance"} />
          <Select name="priority" label="Priorité" options={[...PRIORITIES]} defaultValue={task?.priority ?? "Normale"} />
          <Input name="dueAt" label="Échéance" type="datetime-local" defaultValue={task ? toLocalInput(task.dueAt) : defaultDue()} error={err?.fieldError("dueAt")} />
          {isManager && (
            <Select
              name="ownerId"
              label="Attribuée à"
              options={team.sellers.map((u) => ({ value: u.id, label: u.fullName }))}
              defaultValue={task?.ownerId ?? user?.id ?? ""}
            />
          )}
        </div>
        {editing ? (
          acc && <div className="small muted">Compte : <b>{acc.name}</b></div>
        ) : (
          <AccountPicker value={acc} onChange={setAcc} label="Compte concerné (facultatif)" />
        )}
        <Textarea name="notes" label="Notes" rows={3} defaultValue={task?.notes ?? ""} />
      </form>
    </Modal>
  );
}
