import type { ReactNode } from "react";
import { Flame, Snowflake, Sun } from "lucide-react";
import { cx } from "../../lib/format";

export type Tone = "default" | "primary" | "accent" | "success" | "warning" | "danger" | "info" | "hot" | "warm" | "cold" | "outline";

export function Badge({ tone = "default", dot, icon, children, title }: { tone?: Tone; dot?: boolean; icon?: ReactNode; children: ReactNode; title?: string }) {
  return (
    <span className={cx("badge", tone !== "default" && `badge-${tone}`, dot && "badge-dot")} title={title}>
      {icon}
      {children}
    </span>
  );
}

/** Libellés français pour les statuts techniques renvoyés en anglais par l'API. */
const LABELS: Record<string, string> = {
  invited: "Invitation envoyée",
  active: "Actif",
  disabled: "Désactivé",
  pending: "En attente",
  indexing: "Indexation…",
  indexed: "Indexé",
  failed: "Échec",
  queued: "En file",
  running: "En cours",
  done: "Terminé",
  proposed: "Proposé",
  accepted: "Accepté",
  rejected: "Rejeté",
  paused: "En pause",
  completed: "Terminé",
  stopped: "Arrêté",
  valid: "Valide",
  risky: "Risqué",
  invalid: "Invalide",
  unknown: "Non vérifié",
  ok: "OK",
  error: "Erreur",
  fallback: "Repli",
  cached: "Cache",
  draft: "Brouillon",
  running_test: "Test en cours",
  ouverte: "Ouverte",
  close: "Clôturée",
  clôturée: "Clôturée",
};

const RULES: [RegExp, Tone][] = [
  [/(payée|accept|confirm|valid|gagn|actif|active|indexed|indexé|done|terminé|completed|ok|converti|qualifié|clôtur|vérifié|verified)/i, "success"],
  [/(retard|rejet|refus|failed|échec|perdu|annul|disabled|désactiv|error|erreur|invalid|stopped|arrêt|bloqu|expir|désinscri)/i, "danger"],
  [/(partiel|pause|nurturing|risqu|à valider|a valider|attente|pending|relance|fallback|repli|négociation|ouverte)/i, "warning"],
  [/(envoy|émise|sent|running|en cours|indexing|queued|invit|proposition|proposed|découverte|qualification|nouveau)/i, "info"],
];

export function toneFor(status: string | null | undefined): Tone {
  if (!status) return "default";
  for (const [re, tone] of RULES) if (re.test(status)) return tone;
  return "default";
}

export function statusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  const l = LABELS[status] ?? LABELS[status.toLowerCase()];
  if (l) return l;
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function StatusBadge({ status, tone }: { status: string | null | undefined; tone?: Tone }) {
  return (
    <Badge tone={tone ?? toneFor(status)} dot>
      {statusLabel(status)}
    </Badge>
  );
}

/** Palier de score : chaud / tiède / froid. */
export function TierBadge({ tier }: { tier?: string | null }) {
  if (!tier) return <Badge tone="outline">Non noté</Badge>;
  const t = tier.toLowerCase();
  if (t.startsWith("chaud")) return <Badge tone="hot" icon={<Flame />}>Chaud</Badge>;
  if (t.startsWith("ti")) return <Badge tone="warm" icon={<Sun />}>Tiède</Badge>;
  return <Badge tone="cold" icon={<Snowflake />}>Froid</Badge>;
}

/** Anneau de score sur 100 (SVG simple, sans d3). */
export function ScoreRing({ value, size = 34, label }: { value: number | null | undefined; size?: number; label?: string }) {
  const v = value ?? 0;
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  const color = v >= 70 ? "var(--tier-hot)" : v >= 45 ? "var(--tier-warm)" : "var(--tier-cold)";
  return (
    <span className="score" title={label ?? `Score ${value ?? "—"}/100`}>
      <span className="score-ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth="4" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${(c * v) / 100} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dasharray 600ms var(--ease)" }}
          />
        </svg>
        <span style={{ fontSize: size < 40 ? 11 : 14 }}>{value ?? "—"}</span>
      </span>
    </span>
  );
}
