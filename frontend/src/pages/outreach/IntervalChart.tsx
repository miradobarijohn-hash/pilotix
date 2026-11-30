import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { tooltip, usePalette, useWidth } from "../../components/charts";

export type IntervalRow = { label: string; value: number; low: number; high: number };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const duration = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 520);

/**
 * Intervalles de confiance horizontaux (un par variante) : point = taux observé, segment = intervalle de Wilson à 95 %.
 * Deux intervalles qui se chevauchent largement signalent un écart non encore démontré.
 */
export function IntervalChart({ rows, format, ariaLabel }: { rows: IntervalRow[]; format: (v: number) => string; ariaLabel?: string }) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const ref = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const height = rows.length * 46 + 34;

  useEffect(() => {
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    if (!width || !rows.length) return;
    const m = { top: 8, right: 20, bottom: 26, left: 84 };
    const w = width - m.left - m.right;
    const h = height - m.top - m.bottom;
    const max = d3.max(rows, (r) => r.high) ?? 0.1;
    const x = d3.scaleLinear().domain([0, Math.max(0.05, max * 1.1)]).nice().range([0, w]);
    const y = d3.scaleBand<string>().domain(rows.map((r) => r.label)).range([0, h]).padding(0.35);
    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);
    g.append("g").attr("class", "grid").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(5).tickSize(-h).tickFormat(() => ""));
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(w / 80))).tickFormat((v) => format(Number(v))));
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).tickSize(0).tickPadding(10).tickFormat((l) => `Variante ${l}`));

    rows.forEach((r, i) => {
      const cy = (y(r.label) ?? 0) + y.bandwidth() / 2;
      const color = pal.series[i % pal.series.length]!;
      const row = g
        .append("g")
        .style("cursor", "default")
        .on("mousemove", (e: MouseEvent) =>
          tooltip.show(
            `<b>Variante ${esc(r.label)}</b><br/>Taux observé : ${esc(format(r.value))}<br/>Intervalle à 95 % : ${esc(format(r.low))} – ${esc(format(r.high))}`,
            e,
          ),
        )
        .on("mouseleave", () => tooltip.hide());
      row.append("rect").attr("x", 0).attr("y", cy - y.bandwidth() / 2).attr("width", w).attr("height", y.bandwidth()).attr("fill", "transparent");
      row
        .append("line")
        .attr("x1", x(r.value))
        .attr("x2", x(r.value))
        .attr("y1", cy)
        .attr("y2", cy)
        .attr("stroke", color)
        .attr("stroke-width", 6)
        .attr("stroke-linecap", "round")
        .attr("opacity", 0.35)
        .transition()
        .duration(duration())
        .attr("x1", x(r.low))
        .attr("x2", x(r.high));
      for (const v of [r.low, r.high]) {
        row.append("line").attr("x1", x(v)).attr("x2", x(v)).attr("y1", cy - 8).attr("y2", cy + 8).attr("stroke", color).attr("stroke-width", 2).attr("opacity", 0).transition().delay(duration()).attr("opacity", 1);
      }
      row.append("circle").attr("cx", x(r.value)).attr("cy", cy).attr("r", 0).attr("fill", color).attr("stroke", pal.surface).attr("stroke-width", 2).transition().duration(duration()).attr("r", 7);
      row
        .append("text")
        .attr("x", x(r.high) + 10)
        .attr("y", cy + 4)
        .style("fill", pal.text)
        .style("font-family", "var(--font-mono)")
        .text(format(r.value));
    });
  }, [rows, width, height, pal, format]);

  return (
    <div ref={wrap} className="chart">
      <svg ref={ref} width={width} height={height} role="img" aria-label={ariaLabel ?? "Intervalles de confiance par variante"} />
    </div>
  );
}
