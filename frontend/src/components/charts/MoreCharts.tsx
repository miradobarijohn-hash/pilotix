import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { DURATION, esc, tooltip, usePalette, useWidth } from "./core";
import { Legend } from "./Legend";

/* ---------- Mini-courbe pour les tuiles d'indicateurs ---------- */
export function Sparkline({ values, width = 90, height = 28, color }: { values: number[]; width?: number; height?: number; color?: string }) {
  const pal = usePalette();
  if (values.length < 2) return null;
  const x = d3.scaleLinear().domain([0, values.length - 1]).range([2, width - 2]);
  const [lo, hi] = d3.extent(values) as [number, number];
  const y = d3.scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([height - 3, 3]);
  const c = color ?? pal.primary;
  const line = d3.line<number>().x((_, i) => x(i)).y((v) => y(v)).curve(d3.curveMonotoneX)(values) ?? "";
  const area = d3.area<number>().x((_, i) => x(i)).y0(height).y1((v) => y(v)).curve(d3.curveMonotoneX)(values) ?? "";
  return (
    <svg width={width} height={height} aria-hidden>
      <path d={area} fill={c} opacity={0.12} />
      <path d={line} fill="none" stroke={c} strokeWidth={1.8} />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1]!)} r={2.5} fill={c} />
    </svg>
  );
}

/* ---------- Jauge en demi-cercle (objectif, score) ---------- */
export function Gauge({ value, max = 100, label, valueLabel, size = 180 }: { value: number; max?: number; label?: string; valueLabel?: string; size?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  useEffect(() => {
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    const r = size / 2;
    const g = svg.append("g").attr("transform", `translate(${r},${r})`);
    const scale = d3.scaleLinear().domain([0, max]).range([-Math.PI / 2, Math.PI / 2]).clamp(true);
    const arc = d3.arc().innerRadius(r * 0.72).outerRadius(r - 4).cornerRadius(6);
    const id = `gg${Math.round(Math.random() * 1e6)}`;
    const grad = svg.append("defs").append("linearGradient").attr("id", id);
    grad.append("stop").attr("offset", 0).attr("stop-color", "#7c3aed");
    grad.append("stop").attr("offset", 1).attr("stop-color", "#22d3ee");
    g.append("path").attr("d", arc({ startAngle: -Math.PI / 2, endAngle: Math.PI / 2 } as d3.DefaultArcObject) ?? "").attr("fill", pal.grid);
    g.append("path").attr("fill", `url(#${id})`)
      .transition().duration(DURATION() * 1.4).ease(d3.easeCubicOut)
      .attrTween("d", () => {
        const i = d3.interpolate(-Math.PI / 2, scale(value));
        return (t) => arc({ startAngle: -Math.PI / 2, endAngle: i(t) } as d3.DefaultArcObject) ?? "";
      });
    g.append("text").attr("text-anchor", "middle").attr("dy", "-0.2em").style("font-size", `${Math.round(size / 7.5)}px`).style("font-weight", 600).style("fill", pal.text)
      .text(valueLabel ?? `${Math.round(value)}`);
    if (label) g.append("text").attr("text-anchor", "middle").attr("dy", "1.3em").style("font-size", "11px").text(label);
  }, [value, max, label, valueLabel, size, pal]);
  return <svg ref={ref} width={size} height={size / 2 + 26} className="chart" role="img" aria-label={label} />;
}

/* ---------- Entonnoir (conversion par étape) ---------- */
export function FunnelChart({ stages, valueFormat = (v) => String(v), height }: { stages: { label: string; value: number; sub?: string }[]; valueFormat?: (v: number) => string; height?: number }) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const rowH = 40;
  const H = height ?? stages.length * (rowH + 6);
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width || !stages.length) return;
    const max = d3.max(stages, (s) => s.value) || 1;
    const labelW = Math.min(170, width * 0.32);
    const w = width - labelW - 70;
    const x = d3.scaleLinear().domain([0, max]).range([0, w]);
    const color = d3.scaleLinear<string>().domain([0, stages.length - 1 || 1]).range(["#7c3aed", "#22d3ee"]);
    const g = svg.append("g");
    stages.forEach((s, i) => {
      const y = i * (rowH + 6);
      const bw = Math.max(4, x(s.value));
      g.append("text").attr("x", 0).attr("y", y + rowH / 2).attr("dy", "0.35em").style("fill", pal.text).style("font-size", "12px").text(s.label);
      g.append("rect").attr("x", labelW + (w - bw) / 2).attr("y", y).attr("height", rowH).attr("rx", 6).attr("fill", color(i)).attr("width", 0)
        .attr("x", labelW + w / 2)
        .on("mousemove", (e) => tooltip.show(`<b>${esc(s.label)}</b><br/>${esc(valueFormat(s.value))}${s.sub ? `<br/>${esc(s.sub)}` : ""}`, e))
        .on("mouseleave", () => tooltip.hide())
        .transition().duration(DURATION()).delay(i * 80).attr("x", labelW + (w - bw) / 2).attr("width", bw);
      const ratio = i > 0 && stages[i - 1]!.value ? Math.round((s.value / stages[i - 1]!.value) * 100) : null;
      // Étapes non emboîtées (comptées séparément) : un « taux » > 100 % n'aurait pas de sens.
      const conv = ratio !== null && ratio <= 100 ? ratio : null;
      g.append("text").attr("x", labelW + w + 10).attr("y", y + rowH / 2).attr("dy", "0.35em").style("fill", pal.text).style("font-weight", 600).style("font-size", "12px")
        .text(valueFormat(s.value));
      if (conv !== null) g.append("text").attr("x", labelW + w + 10).attr("y", y + rowH / 2 + 14).attr("dy", "0.35em").style("font-size", "10px").text(`${conv} %`);
    });
  }, [stages, width, pal, valueFormat]);
  return (
    <div className="chart" ref={wrap}>
      <svg ref={svgRef} width={width} height={H} role="img" aria-label="Entonnoir de conversion" />
    </div>
  );
}

/* ---------- Nuage de points (segments, prospects) ---------- */
export type ScatterPoint = { x: number; y: number; group?: string | number; label?: string; id?: string; size?: number };
export function ScatterPlot({
  points,
  height = 300,
  xLabel,
  yLabel,
  onPointClick,
  groupLabel = (g) => `Segment ${g}`,
}: {
  points: ScatterPoint[];
  height?: number;
  xLabel?: string;
  yLabel?: string;
  onPointClick?: (p: ScatterPoint) => void;
  groupLabel?: (g: string | number) => string;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const groups = Array.from(new Set(points.map((p) => p.group ?? 0)));
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width || !points.length) return;
    const m = { top: 10, right: 12, bottom: xLabel ? 38 : 24, left: yLabel ? 46 : 36 };
    const w = width - m.left - m.right;
    const h = height - m.top - m.bottom;
    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
    const x = d3.scaleLinear().domain(d3.extent(points, (p) => p.x) as [number, number]).nice().range([0, w]);
    const y = d3.scaleLinear().domain(d3.extent(points, (p) => p.y) as [number, number]).nice().range([h, 0]);
    g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(5).tickSize(-w).tickFormat(() => ""));
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5));
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(6));
    if (xLabel) g.append("text").attr("x", w / 2).attr("y", h + 32).attr("text-anchor", "middle").text(xLabel);
    if (yLabel) g.append("text").attr("transform", "rotate(-90)").attr("x", -h / 2).attr("y", -m.left + 12).attr("text-anchor", "middle").text(yLabel);
    g.append("g").selectAll("circle").data(points).join("circle")
      .attr("cx", (p) => x(p.x)).attr("cy", (p) => y(p.y)).attr("r", 0)
      .attr("fill", (p) => pal.series[groups.indexOf(p.group ?? 0) % pal.series.length]!)
      .attr("fill-opacity", 0.72).attr("stroke", pal.surface).attr("stroke-width", 1)
      .style("cursor", onPointClick ? "pointer" : "default")
      .on("mousemove", (e, p) => tooltip.show(`${p.label ? `<b>${esc(p.label)}</b><br/>` : ""}${esc(groupLabel(p.group ?? 0))}`, e))
      .on("mouseleave", () => tooltip.hide())
      .on("click", (_, p) => onPointClick?.(p))
      .transition().duration(DURATION()).delay((_, i) => Math.min(i * 2, 400)).attr("r", (p) => p.size ?? 4.5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, width, height, pal, xLabel, yLabel, onPointClick]);
  return (
    <div className="chart" ref={wrap}>
      {groups.length > 1 && <Legend items={groups.map((gr, i) => ({ label: groupLabel(gr), color: pal.series[i % pal.series.length]! }))} />}
      <svg ref={svgRef} width={width} height={height} role="img" aria-label="Nuage de points" />
    </div>
  );
}

/* ---------- Contributions (explication d'un score : base → valeur finale) ---------- */
export type Contribution = { label: string; impact: number; detail?: string };
export function ContributionChart({ base, contributions, total, unit = "pts", baseLabel = "Score de base", totalLabel = "Score final" }: {
  base: number;
  contributions: Contribution[];
  total?: number;
  unit?: string;
  baseLabel?: string;
  totalLabel?: string;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const rows = [
    { label: baseLabel, start: 0, end: base, kind: "base" as const, detail: undefined as string | undefined },
    ...(() => {
      let acc = base;
      return contributions.map((c) => {
        const r = { label: c.label, start: acc, end: acc + c.impact, kind: c.impact >= 0 ? ("pos" as const) : ("neg" as const), detail: c.detail };
        acc += c.impact;
        return r;
      });
    })(),
  ];
  const finalValue = total ?? rows[rows.length - 1]!.end;
  rows.push({ label: totalLabel, start: 0, end: finalValue, kind: "base", detail: undefined });
  const rowH = 26;
  const H = rows.length * (rowH + 4) + 24;
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width) return;
    const labelW = Math.min(190, width * 0.38);
    const w = width - labelW - 56;
    const lo = Math.min(0, d3.min(rows, (r) => Math.min(r.start, r.end)) ?? 0);
    const hi = Math.max(1, d3.max(rows, (r) => Math.max(r.start, r.end)) ?? 1);
    const x = d3.scaleLinear().domain([lo, hi]).nice().range([labelW, labelW + w]);
    const g = svg.append("g");
    g.append("g").attr("class", "grid").attr("transform", `translate(0,${H - 22})`).call(d3.axisBottom(x).ticks(5).tickSize(-(H - 22)).tickFormat(() => ""));
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${H - 22})`).call(d3.axisBottom(x).ticks(5));
    rows.forEach((r, i) => {
      const y = i * (rowH + 4);
      const fill = r.kind === "base" ? pal.primary : r.kind === "pos" ? pal.success : pal.danger;
      const label = r.label.length > 30 ? `${r.label.slice(0, 29)}…` : r.label;
      g.append("text").attr("x", labelW - 8).attr("y", y + rowH / 2).attr("dy", "0.35em").attr("text-anchor", "end")
        .style("fill", r.kind === "base" ? pal.text : pal.muted).style("font-weight", r.kind === "base" ? 600 : 400).text(label);
      const x0 = x(Math.min(r.start, r.end));
      const bw = Math.max(2, Math.abs(x(r.end) - x(r.start)));
      g.append("rect").attr("y", y + 3).attr("height", rowH - 6).attr("rx", 4).attr("fill", fill).attr("opacity", r.kind === "base" ? 0.9 : 0.85)
        .attr("x", x(r.start)).attr("width", 0)
        .on("mousemove", (e) => tooltip.show(`<b>${esc(r.label)}</b><br/>${r.kind === "base" ? esc(r.end.toFixed(1)) : `${r.end - r.start > 0 ? "+" : ""}${esc((r.end - r.start).toFixed(1))} ${unit}`}${r.detail ? `<br/><span class="muted">${esc(r.detail)}</span>` : ""}`, e))
        .on("mouseleave", () => tooltip.hide())
        .transition().duration(DURATION()).delay(i * 50).attr("x", x0).attr("width", bw);
      const delta = r.end - r.start;
      g.append("text").attr("x", x(Math.max(r.start, r.end)) + 6).attr("y", y + rowH / 2).attr("dy", "0.35em").attr("class", "num")
        .style("font-weight", 600).style("fill", r.kind === "base" ? pal.text : r.kind === "pos" ? pal.success : pal.danger)
        .text(r.kind === "base" ? r.end.toFixed(0) : `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, pal, base, contributions, finalValue]);
  return (
    <div className="chart" ref={wrap}>
      <svg ref={svgRef} width={width} height={H} role="img" aria-label="Contributions au score" />
    </div>
  );
}

/* ---------- Carte de chaleur (meilleur moment d'envoi : jour × heure) ---------- */
export function Heatmap({
  rows,
  cols,
  value,
  format = (v) => `${Math.round(v * 100)} %`,
  height,
}: {
  rows: string[];
  cols: string[];
  value: (r: number, c: number) => number | null;
  format?: (v: number) => string;
  height?: number;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const H = height ?? rows.length * 30 + 30;
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width) return;
    const m = { top: 4, right: 4, bottom: 24, left: 44 };
    const w = width - m.left - m.right;
    const h = H - m.top - m.bottom;
    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
    const x = d3.scaleBand<string>().domain(cols).range([0, w]).padding(0.08);
    const y = d3.scaleBand<string>().domain(rows).range([0, h]).padding(0.08);
    const vals: number[] = [];
    rows.forEach((_, r) => cols.forEach((__, c) => { const v = value(r, c); if (v !== null) vals.push(v); }));
    const color = d3.scaleSequential(d3.interpolateRgb(pal.grid, pal.primary)).domain([d3.min(vals) ?? 0, d3.max(vals) ?? 1]);
    rows.forEach((rl, r) =>
      cols.forEach((cl, c) => {
        const v = value(r, c);
        g.append("rect").attr("x", x(cl)!).attr("y", y(rl)!).attr("width", x.bandwidth()).attr("height", y.bandwidth()).attr("rx", 4)
          .attr("fill", v === null ? "transparent" : color(v)).attr("stroke", v === null ? pal.grid : "none")
          .on("mousemove", (e) => tooltip.show(`<b>${esc(rl)} · ${esc(cl)}</b><br/>${v === null ? "pas de données" : esc(format(v))}`, e))
          .on("mouseleave", () => tooltip.hide());
      }),
    );
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).tickSize(0).tickPadding(6));
    const step = Math.ceil(cols.length / Math.max(1, Math.floor(w / 34)));
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).tickSize(0).tickPadding(6).tickValues(cols.filter((_, i) => i % step === 0)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cols, width, H, pal]);
  return (
    <div className="chart" ref={wrap}>
      <svg ref={svgRef} width={width} height={H} role="img" aria-label="Carte de chaleur" />
    </div>
  );
}
