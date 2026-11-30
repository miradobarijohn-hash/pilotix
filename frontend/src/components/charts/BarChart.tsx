import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { DURATION, esc, tooltip, usePalette, useWidth } from "./core";
import { Legend } from "./Legend";

export type BarDatum = { label: string; values: Record<string, number>; onClickId?: string };
export type BarSeries = { key: string; label: string; color?: string };

/**
 * Barres groupées ou empilées, verticales ou horizontales (`horizontal` pour les classements à libellés longs).
 */
export function BarChart({
  data,
  series,
  height = 260,
  stacked,
  horizontal,
  valueFormat = (v) => d3.format("~s")(v),
  onBarClick,
  showLegend = true,
  ariaLabel,
  showValues,
}: {
  data: BarDatum[];
  series: BarSeries[];
  height?: number;
  stacked?: boolean;
  horizontal?: boolean;
  valueFormat?: (v: number) => string;
  onBarClick?: (d: BarDatum) => void;
  showLegend?: boolean;
  ariaLabel?: string;
  showValues?: boolean;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const color = (i: number) => series[i]?.color ?? pal.series[i % pal.series.length]!;
  const h0 = horizontal ? Math.max(height, data.length * 30 + 30) : height;

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width || !data.length) return;
    const longest = d3.max(data, (d) => d.label.length) ?? 6;
    const m = horizontal
      ? { top: 6, right: showValues ? 70 : 20, bottom: 24, left: Math.min(180, 12 + longest * 6.6) }
      : { top: 12, right: 12, bottom: 30, left: 48 };
    const w = width - m.left - m.right;
    const h = h0 - m.top - m.bottom;
    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
    const keys = series.map((s) => s.key);
    const totals = data.map((d) => (stacked ? d3.sum(keys, (k) => d.values[k] ?? 0) : d3.max(keys, (k) => d.values[k] ?? 0) ?? 0));
    const vmax = (d3.max(totals) ?? 1) * 1.05 || 1;
    const band = d3.scaleBand<string>().domain(data.map((d) => d.label)).range(horizontal ? [0, h] : [0, w]).padding(0.28);
    const val = d3.scaleLinear().domain([0, vmax]).nice().range(horizontal ? [0, w] : [h, 0]);
    const inner = d3.scaleBand<string>().domain(keys).range([0, band.bandwidth()]).padding(0.12);

    if (horizontal) {
      g.append("g").attr("class", "grid").attr("transform", `translate(0,${h})`).call(d3.axisBottom(val).ticks(4).tickSize(-h).tickFormat(() => ""));
      g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(val).ticks(4).tickFormat((v) => valueFormat(Number(v))));
      g.append("g").attr("class", "axis").call(d3.axisLeft(band).tickSize(0).tickPadding(8)).selectAll("text")
        .text((t) => { const s = String(t); return s.length > 26 ? `${s.slice(0, 25)}…` : s; });
    } else {
      g.append("g").attr("class", "grid").call(d3.axisLeft(val).ticks(5).tickSize(-w).tickFormat(() => ""));
      g.append("g").attr("class", "axis").call(d3.axisLeft(val).ticks(5).tickFormat((v) => valueFormat(Number(v))));
      const ax = g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(band).tickSizeOuter(0));
      if (band.bandwidth() < 42) ax.selectAll("text").attr("transform", "rotate(-30)").attr("text-anchor", "end").attr("dx", "-0.4em");
    }

    type Rect = { d: BarDatum; k: string; i: number; v0: number; v1: number };
    const rects: Rect[] = [];
    data.forEach((d) => {
      let acc = 0;
      keys.forEach((k, i) => {
        const v = d.values[k] ?? 0;
        rects.push({ d, k, i, v0: stacked ? acc : 0, v1: stacked ? acc + v : v });
        acc += v;
      });
    });
    const pos = (r: Rect) => (band(r.d.label) ?? 0) + (stacked ? 0 : inner(r.k) ?? 0);
    const thick = stacked ? band.bandwidth() : inner.bandwidth();
    const sel = g.append("g").selectAll("rect").data(rects).join("rect")
      .attr("fill", (r) => color(r.i))
      .attr("rx", 3)
      .style("cursor", onBarClick ? "pointer" : "default")
      .on("mousemove", (e, r) => {
        const s = series[r.i]!;
        tooltip.show(`<div class="strong">${esc(r.d.label)}</div><div>${esc(s.label)} : <b>${esc(valueFormat(r.v1 - r.v0))}</b></div>`, e);
      })
      .on("mouseleave", () => tooltip.hide())
      .on("click", (_, r) => onBarClick?.(r.d));
    if (horizontal) {
      sel.attr("y", pos).attr("height", thick).attr("x", (r) => val(r.v0)).attr("width", 0)
        .transition().duration(DURATION()).delay((_, i) => i * 18).attr("width", (r) => Math.max(0, val(r.v1) - val(r.v0)));
    } else {
      sel.attr("x", pos).attr("width", thick).attr("y", h).attr("height", 0)
        .transition().duration(DURATION()).delay((_, i) => i * 18).attr("y", (r) => val(r.v1)).attr("height", (r) => Math.max(0, val(r.v0) - val(r.v1)));
    }
    if (showValues) {
      g.append("g").selectAll("text").data(data).join("text")
        .attr("class", "num")
        .attr(horizontal ? "x" : "y", (_, i) => (horizontal ? val(totals[i]!) + 6 : val(totals[i]!) - 6))
        .attr(horizontal ? "y" : "x", (d) => (band(d.label) ?? 0) + band.bandwidth() / 2)
        .attr("dy", horizontal ? "0.35em" : 0)
        .attr("text-anchor", horizontal ? "start" : "middle")
        .style("fill", pal.text)
        .style("font-weight", 600)
        .text((_, i) => valueFormat(totals[i]!));
    }
  }, [data, series, width, h0, stacked, horizontal, pal, valueFormat, onBarClick, showValues]);

  return (
    <div className="chart" ref={wrap}>
      {showLegend && series.length > 1 && <Legend items={series.map((s, i) => ({ label: s.label, color: color(i) }))} />}
      <svg ref={svgRef} width={width} height={h0} role="img" aria-label={ariaLabel ?? "Graphique en barres"} />
    </div>
  );
}
