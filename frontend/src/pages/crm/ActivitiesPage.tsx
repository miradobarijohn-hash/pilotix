import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, CalendarDays, Check, Download, Linkedin, Mail, MoreHorizontal, Pencil, Phone, Plus, Send, Trash2, Users, FileText, ListTodo } from "lucide-react";
import { useApi, useApiMutation } from "../../api/hooks";
import { download, type ApiError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Chips,
  Dropdown,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Pagination,
  Select,
  SkeletonRows,
  confirm,
  toast,
} from "../../components/ui";
import { addDays, cx, isoDay, num } from "../../lib/format";
import { TaskForm } from "./TaskForm";
import { PRIORITIES, TASK_TYPES, useTeam, type Task } from "./shared";
import "./crm.css";

const VIEWS = [
  { value: "open", label: "À faire" },
  { value: "today", label: "Aujourd'hui" },
  { value: "overdue", label: "En retard" },
  { value: "upcoming", label: "À venir" },
  { value: "done", label: "Terminées" },
  { value: "all", label: "Toutes" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const TYPE_ICON: Record<string, React.ReactNode> = {
  Appel: <Phone size={14} />,
  "Rendez-vous": <Users size={14} />,
  Relance: <Send size={14} />,
  Proposition: <FileText size={14} />,
  LinkedIn: <Linkedin size={14} />,
  "E-mail": <Mail size={14} />,
  Autre: <ListTodo size={14} />,
};

const PAGE_SIZE = 50;
const dayLabel = (d: Date) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export default function ActivitiesPage() {
  const { canWrite, user, isManager } = useAuth();
  const team = useTeam();
  const [view, setView] = useState<View>("open");
  const [mine, setMine] = useState(false);
  const [type, setType] = useState("");
  const [priority, setPriority] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ task: Task | null } | null>(null);
  const [exporting, setExporting] = useState(false);

  const common = { ownerId: mine ? user?.id : undefined, type: type || undefined, priority: priority || undefined };
  const list = useApi<Page<Task>>("/tasks", { ...common, view: view === "all" ? undefined : view, page, pageSize: PAGE_SIZE });
  const countToday = useApi<Page<Task>>("/tasks", { ...common, view: "today", pageSize: 1 });
  const countOverdue = useApi<Page<Task>>("/tasks", { ...common, view: "overdue", pageSize: 1 });
  const countOpen = useApi<Page<Task>>("/tasks", { ...common, view: "open", pageSize: 1 });
  // Semaine à venir : tâches ouvertes (y compris en retard), pour la frise des 7 jours.
  const week = useApi<Page<Task>>("/tasks", { ...common, view: "open", pageSize: 200 });

  const inv = ["/tasks", "/dashboard", "/accounts"];
  const toggleDone = useApiMutation<Task, { id: string; body: { done: boolean } }>("patch", (v) => `/tasks/${v.id}`, {
    invalidate: inv,
    success: (t) => (t.done ? `« ${t.title} » terminée.` : `« ${t.title} » rouverte.`),
  });
  const del = useApiMutation<{ message: string }, { id: string }>("del", (v) => `/tasks/${v.id}`, { invalidate: inv, success: (r) => r.message });

  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
    setDay(null);
  };

  const today = isoDay();
  const strip = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of week.data?.items ?? []) if (t.dueAt) counts.set(isoDay(new Date(t.dueAt)), (counts.get(isoDay(new Date(t.dueAt))) ?? 0) + 1);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(new Date(), i);
      const k = isoDay(d);
      return { key: k, d, n: counts.get(k) ?? 0 };
    });
  }, [week.data]);

  const items = useMemo(() => {
    const all = list.data?.items ?? [];
    return day ? (week.data?.items ?? []).filter((t) => t.dueAt && isoDay(new Date(t.dueAt)) === day) : all;
  }, [list.data, week.data, day]);

  // Regroupement par jour : en retard, aujourd'hui, demain, puis date par date.
  const groups = useMemo(() => {
    const tomorrow = isoDay(addDays(new Date(), 1));
    const map = new Map<string, { key: string; title: string; tone?: "danger" | "primary"; items: Task[] }>();
    for (const t of items) {
      let key: string;
      let title: string;
      let tone: "danger" | "primary" | undefined;
      if (!t.dueAt) {
        key = "zzz";
        title = "Sans échéance";
      } else {
        const k = isoDay(new Date(t.dueAt));
        // « En retard » suit le calcul du serveur (même règle que le compteur).
        if (!t.done && t.overdue) {
          key = "000";
          title = "En retard";
          tone = "danger";
        } else if (k === today) {
          key = k;
          title = "Aujourd'hui";
          tone = "primary";
        } else if (k === tomorrow) {
          key = k;
          title = "Demain";
        } else {
          key = k;
          const label = dayLabel(new Date(t.dueAt));
          title = label.charAt(0).toUpperCase() + label.slice(1);
        }
      }
      if (!map.has(key)) map.set(key, { key, title, tone, items: [] });
      map.get(key)!.items.push(t);
    }
    const arr = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
    return view === "done" ? arr.reverse() : arr;
  }, [items, today, view]);

  const exportIcs = async () => {
    setExporting(true);
    try {
      await download("/tasks/calendar.ics", "pilotix-agenda.ics");
      toast.success("Agenda exporté", "Importez le fichier .ics dans Google Agenda, Outlook ou Calendrier.");
    } catch (e) {
      toast.error((e as ApiError).userMessage ?? "Export impossible.");
    } finally {
      setExporting(false);
    }
  };

  const count = (q: { data?: Page<Task> }) => (q.data ? num(q.data.total) : "…");

  return (
    <div className="stack" style={{ gap: 16 }}>
      <PageHeader
        title="Activités"
        subtitle="Appels, rendez-vous et relances à mener, regroupés par jour."
        actions={
          <>
            <Button icon={<Download />} onClick={exportIcs} loading={exporting}>
              Exporter vers l'agenda
            </Button>
            {canWrite && (
              <Button variant="primary" icon={<Plus />} onClick={() => setForm({ task: null })}>
                Nouvelle tâche
              </Button>
            )}
          </>
        }
      />

      <div className="grid-3 crm-counters">
        <button type="button" className="card stat card-interactive" style={{ textAlign: "left", font: "inherit", color: "inherit" }} onClick={() => resetPage(setView)("today")}>
          <div className="stat-label"><CalendarCheck /> Aujourd'hui</div>
          <div className="stat-value">{count(countToday)}</div>
        </button>
        <button type="button" className="card stat card-interactive" style={{ textAlign: "left", font: "inherit", color: "inherit" }} onClick={() => resetPage(setView)("overdue")}>
          <div className="stat-label"><CalendarDays /> En retard</div>
          <div className={cx("stat-value", (countOverdue.data?.total ?? 0) > 0 && "text-danger")}>{count(countOverdue)}</div>
        </button>
        <button type="button" className="card stat card-interactive" style={{ textAlign: "left", font: "inherit", color: "inherit" }} onClick={() => resetPage(setView)("open")}>
          <div className="stat-label"><ListTodo /> À faire au total</div>
          <div className="stat-value">{count(countOpen)}</div>
        </button>
      </div>

      <Card title="Les 7 prochains jours" subtitle="Cliquez sur un jour pour n'afficher que ses tâches.">
        <div className="crm-week">
          {strip.map((s) => (
            <button
              key={s.key}
              type="button"
              className={cx("crm-week-day", s.key === today && "today")}
              aria-pressed={day === s.key}
              onClick={() => setDay(day === s.key ? null : s.key)}
            >
              <div className="xs muted">{s.d.toLocaleDateString("fr-FR", { weekday: "short" })}</div>
              <div className="small">{s.d.getDate()}</div>
              <div className={cx("n", s.n === 0 && "faint")}>{s.n}</div>
            </button>
          ))}
        </div>
      </Card>

      <div className="toolbar">
        <Chips value={view} onChange={resetPage(setView)} options={[...VIEWS]} />
        <div className="grow" />
        <Select aria-label="Type" value={type} onChange={(e) => resetPage(setType)(e.target.value)} placeholder="Tous les types" options={[...TASK_TYPES]} style={{ width: "auto" }} />
        <Select aria-label="Priorité" value={priority} onChange={(e) => resetPage(setPriority)(e.target.value)} placeholder="Toutes priorités" options={[...PRIORITIES]} style={{ width: "auto" }} />
        {isManager && <Checkbox label="Mes tâches seulement" checked={mine} onChange={(e) => resetPage(setMine)(e.target.checked)} />}
      </div>

      {day && (
        <div className="row-wrap">
          <Badge tone="primary">{dayLabel(new Date(`${day}T12:00:00`))}</Badge>
          <Button size="sm" variant="ghost" onClick={() => setDay(null)}>Revenir à la liste</Button>
        </div>
      )}

      {list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <SkeletonRows rows={8} cols={4} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck />}
          title={view === "overdue" ? "Rien en retard" : day ? "Journée libre" : "Aucune tâche"}
          action={canWrite && <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setForm({ task: null })}>Planifier une tâche</Button>}
        >
          {view === "overdue" ? "Toutes les échéances passées ont été traitées." : "Modifiez les filtres ou planifiez la prochaine action."}
        </EmptyState>
      ) : (
        <div className="stack">
          {groups.map((g) => (
            <section key={g.key} className="crm-day animate-in">
              <div className="crm-day-head">
                <h3 className={g.tone === "danger" ? "text-danger" : undefined} style={g.tone === "primary" ? { color: "var(--primary)" } : undefined}>
                  {g.title}
                </h3>
                <span className="muted xs">{g.items.length}</span>
              </div>
              {g.items.map((t) => (
                <div key={t.id} className={cx("card crm-task", t.done && "done", t.overdue && "overdue")}>
                  <button
                    type="button"
                    className={cx("crm-task-check", t.done && "checked")}
                    aria-label={t.done ? `Rouvrir « ${t.title} »` : `Marquer « ${t.title} » comme faite`}
                    aria-pressed={t.done}
                    disabled={!canWrite || toggleDone.isPending}
                    onClick={() => toggleDone.mutate({ id: t.id, body: { done: !t.done } })}
                  >
                    <Check />
                  </button>
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <span className="crm-task-title strong small">{t.title}</span>
                      {t.priority === "Haute" && <Badge tone="danger">Priorité haute</Badge>}
                      {t.priority === "Basse" && <Badge tone="outline">Basse</Badge>}
                      {t.origin !== "manuelle" && <Badge tone="accent">{t.origin}</Badge>}
                    </div>
                    <div className="row-wrap xs muted" style={{ gap: 8, marginTop: 2 }}>
                      <span className="row" style={{ gap: 4 }}>{TYPE_ICON[t.type] ?? <ListTodo size={14} />} {t.type}</span>
                      {t.dueAt && <span className={cx("num", t.overdue && "text-danger")}>{g.key === "000" || g.key === "zzz" ? new Date(t.dueAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " · " : ""}{timeLabel(t.dueAt)}</span>}
                      {t.accountId && (
                        <Link to={`/prospects/${t.accountId}`} onClick={(e) => e.stopPropagation()}>
                          {t.accountName ?? "Compte"}
                        </Link>
                      )}
                      {isManager && <span>· {team.name(t.ownerId)}</span>}
                    </div>
                    {t.notes && <div className="xs muted truncate" style={{ marginTop: 2 }}>{t.notes}</div>}
                  </div>
                  {canWrite && (
                    <Dropdown trigger={(p) => <IconButton size="sm" label={`Actions pour « ${t.title} »`} icon={<MoreHorizontal />} {...p} />} width={200}>
                      {(close) => (
                        <>
                          <button className="menu-item" onClick={() => { close(); setForm({ task: t }); }}>
                            <Pencil /> Modifier
                          </button>
                          <button
                            className="menu-item"
                            style={{ color: "var(--danger)" }}
                            onClick={async () => {
                              close();
                              if (await confirm({ title: `Supprimer « ${t.title} » ?`, message: "La tâche est définitivement supprimée.", confirmLabel: "Supprimer", danger: true })) del.mutate({ id: t.id });
                            }}
                          >
                            <Trash2 /> Supprimer
                          </button>
                        </>
                      )}
                    </Dropdown>
                  )}
                </div>
              ))}
            </section>
          ))}
          {!day && list.data && <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />}
        </div>
      )}

      {form && <TaskForm task={form.task} onClose={() => setForm(null)} />}
    </div>
  );
}
