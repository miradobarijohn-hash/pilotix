import { useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  CheckCheck,
  Clock3,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { PageTitle, Panel, StatusBadge } from "../components/Shared";
import { currentRep, tasks, type Period, type Role } from "../data/demo";
import { formatDate } from "../lib/format";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
};
export default function ActivitiesPage({ role, onDetail }: Props) {
  const [doneIds, setDoneIds] = useState(
    () => new Set(tasks.filter((task) => task.done).map((task) => task.id)),
  );
  const [filter, setFilter] = useState("Toutes");
  const [priority, setPriority] = useState("Toutes les priorités");
  const base = tasks.filter(
    (task) => role === "Responsable" || task.owner === currentRep,
  );
  const rows = useMemo(
    () =>
      base.filter(
        (task) =>
          (filter === "Toutes" ||
            (filter === "À faire"
              ? !doneIds.has(task.id)
              : doneIds.has(task.id))) &&
          (priority === "Toutes les priorités" || task.priority === priority),
      ),
    [base, filter, doneIds, priority],
  );
  const toggle = (id: string) =>
    setDoneIds((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const due = rows.filter((task) => !doneIds.has(task.id)).length;
  return (
    <>
      <PageTitle
        eyebrow="ORGANISATION COMMERCIALE"
        title="Activités & tâches"
        subtitle="Planifiez les prochaines étapes et gardez le suivi commercial à jour."
        action={
          <button
            className="button primary"
            onClick={() =>
              onDetail("Nouvelle tâche — démonstration", [
                ["Mode", "Prototype frontend"],
                ["Comportement", "La tâche n’est pas sauvegardée"],
                ["Suggestion IA", "Ajouter une date et un client lié"],
              ])
            }
          >
            <Plus size={14} /> Nouvelle tâche
          </button>
        }
      />
      <div className="stat-grid three-stats">
        <div className="stat-card">
          <div className="stat-top">
            <span>À faire</span>
            <span className="stat-icon">
              <CalendarDays size={16} />
            </span>
          </div>
          <div className="stat-value">{due.toString().padStart(2, "0")}</div>
          <div className="stat-bottom">
            <span>Reste à traiter</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Priorité haute</span>
            <span className="stat-icon amber-icon">
              <Clock3 size={16} />
            </span>
          </div>
          <div className="stat-value">
            {rows
              .filter(
                (task) => task.priority === "Haute" && !doneIds.has(task.id),
              )
              .length.toString()
              .padStart(2, "0")}
          </div>
          <div className="stat-bottom">
            <span>Dans la sélection visible</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>Terminées</span>
            <span className="stat-icon">
              <CheckCheck size={16} />
            </span>
          </div>
          <div className="stat-value">
            {rows
              .filter((task) => doneIds.has(task.id))
              .length.toString()
              .padStart(2, "0")}
          </div>
          <div className="stat-bottom">
            <span>État mémorisé dans cette session</span>
          </div>
        </div>
      </div>
      <div className="toolbar">
        <div className="segment-tabs">
          {["Toutes", "À faire", "Terminées"].map((item) => (
            <button
              key={item}
              className={filter === item ? "selected" : ""}
              onClick={() => setFilter(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <select
          className="select-control"
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
        >
          <option>Toutes les priorités</option>
          <option>Haute</option>
          <option>Moyenne</option>
          <option>Basse</option>
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">
          <SlidersHorizontal size={12} /> {rows.length} tâches
        </span>
      </div>
      <Panel
        title="Suivi des actions"
        hint="Cochez une tâche pour illustrer son changement de statut. Le changement reste local à cette session."
      >
        <div className="task-list">
          {rows.map((task) => {
            const done = doneIds.has(task.id);
            const tone =
              task.priority === "Haute"
                ? "red"
                : task.priority === "Moyenne"
                  ? "blue"
                  : "neutral";
            return (
              <div className="task-row" key={task.id}>
                <button
                  className={`task-check ${done ? "checked" : ""}`}
                  aria-label={
                    done ? "Marquer comme à faire" : "Marquer comme terminée"
                  }
                  onClick={() => toggle(task.id)}
                >
                  {done && <Check size={12} />}
                </button>
                <div className="task-copy">
                  <b className={done ? "done" : ""}>{task.title}</b>
                  <small>
                    {task.related} · {task.type} · {task.owner}
                  </small>
                </div>
                <StatusBadge tone={tone}>{task.priority}</StatusBadge>
                <div className="task-date">
                  {formatDate(task.date)}
                  <small>{task.time}</small>
                </div>
                <button
                  className="icon-button"
                  aria-label={`Voir la tâche ${task.title}`}
                  onClick={() =>
                    onDetail(task.title, [
                      ["Client lié", task.related],
                      ["Type d’activité", task.type],
                      ["Responsable", task.owner],
                      ["Priorité", task.priority],
                      [
                        "Date et heure",
                        `${formatDate(task.date)} à ${task.time}`,
                      ],
                      ["Statut local", done ? "Terminée" : "À faire"],
                    ])
                  }
                >
                  <Clock3 size={15} />
                </button>
              </div>
            );
          })}
          {rows.length === 0 && (
            <div className="empty-state">
              Aucune tâche ne correspond aux filtres.
            </div>
          )}
        </div>
        <div className="task-footer">
          <span>
            Le rôle Commercial voit ses propres activités dans cette
            démonstration.
          </span>
          <span>{role} · données fictives</span>
        </div>
      </Panel>
    </>
  );
}
