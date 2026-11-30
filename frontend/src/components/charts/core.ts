import { useEffect, useRef, useState } from "react";
// Effet de bord : ajoute selection.transition() à d3-selection. Sans cet import explicite, le tree-shaking
// du build de production le supprime (le paquet d3 se déclare sans effets de bord).
import "d3-transition";
import { CHART_COLORS, cssVar, useTheme } from "../../lib/theme";

/** Largeur réelle du conteneur (ResizeObserver) : les graphiques se redessinent à chaque changement. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Couleurs du thème courant ; change quand l'utilisateur passe en sombre. */
export function usePalette() {
  const { resolved } = useTheme();
  const [p, setP] = useState(() => readPalette());
  useEffect(() => {
    // Les variables CSS sont appliquées au prochain rendu : on relit après.
    const id = requestAnimationFrame(() => setP(readPalette()));
    return () => cancelAnimationFrame(id);
  }, [resolved]);
  return p;
}

function readPalette() {
  return {
    series: CHART_COLORS.map((v) => cssVar(v) || "#7c3aed"),
    grid: cssVar("--chart-grid"),
    axis: cssVar("--chart-axis"),
    text: cssVar("--text"),
    muted: cssVar("--muted"),
    surface: cssVar("--surface"),
    primary: cssVar("--primary"),
    accent: cssVar("--accent"),
    success: cssVar("--success"),
    danger: cssVar("--danger"),
    warning: cssVar("--warning"),
    hot: cssVar("--tier-hot"),
    warm: cssVar("--tier-warm"),
    cold: cssVar("--tier-cold"),
  };
}

export type Palette = ReturnType<typeof readPalette>;

/** Infobulle partagée par tous les graphiques (un seul élément dans le document). */
let tip: HTMLDivElement | null = null;
export const tooltip = {
  show(html: string, e: { clientX: number; clientY: number }) {
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "tooltip-d3";
      document.body.appendChild(tip);
    }
    tip.innerHTML = html;
    tip.style.display = "block";
    const r = tip.getBoundingClientRect();
    const x = Math.min(window.innerWidth - r.width - 8, e.clientX + 14);
    const y = e.clientY + r.height + 20 > window.innerHeight ? e.clientY - r.height - 12 : e.clientY + 14;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${y}px`;
  },
  hide() {
    if (tip) tip.style.display = "none";
  },
};

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const DURATION = () => (prefersReducedMotion() ? 0 : 600);
