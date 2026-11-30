import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { DURATION, esc, tooltip, usePalette } from "./core";
import { Legend } from "./Legend";

export type Slice = { label: string; value: number; color?: string };

export function DonutChart({
  data,
  size = 200,
  centerLabel,
  centerValue,
  valueFormat = (v) => d3.format(",")(v).replace(/,/g, " "),
  showLegend = true,
}: {
  data: Slice[];
  size?: number;
  centerLabel?: string;
  centerValue?: string;
  valueFormat?: (v: number) => string;
  showLegend?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const pal = usePalette();
  const color = (i: number) => data[i]?.color ?? pal.series[i % pal.series.length]!;
  const total = d3.sum(data, (d) => d.value);

  useEffect(() => {
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    if (!total) return;
    const r = size / 2;
    const g = svg.append("g").attr("transform", `translate(${r},${r})`);
    const pie = d3.pie<Slice>().value((d) => d.value).sort(null).padAngle(0.012);
    const arc = d3.arc<d3.PieArcDatum<Slice>>().innerRadius(r * 0.64).outerRadius(r - 2).cornerRadius(3);
    g.selectAll("path").data(pie(data)).join("path")
      .attr("fill", (_, i) => color(i))
      .on("mousemove", (e, d) => tooltip.show(`<b>${esc(d.data.label)}</b><br/>${esc(valueFormat(d.data.value))} · ${Math.round((d.data.value / total) * 100)} %`, e))
      .on("mouseleave", () => tooltip.hide())
      .transition().duration(DURATION())
      .attrTween("d", (d) => {
        const i = d3.interpolate({ ...d, endAngle: d.startAngle }, d);
        return (t) => arc(i(t)) ?? "";
      });
    if (centerValue) g.append("text").attr("text-anchor", "middle").attr("dy", centerLabel ? "-0.1em" : "0.35em").style("font-size", `${Math.max(12, Math.round(size / 10))}px`).style("font-weight", 600).style("fill", pal.text).text(centerValue);
    if (centerLabel) g.append("text").attr("text-anchor", "middle").attr("dy", "1.4em").style("font-size", "11px").text(centerLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, size, pal, centerLabel, centerValue, total]);

  return (
    <div className="row-wrap" style={{ gap: 20, alignItems: "center" }}>
      <svg ref={ref} width={size} height={size} role="img" aria-label={centerLabel ?? "Répartition"} className="chart" />
      {showLegend && (
        <div className="stack-sm" style={{ minWidth: 140 }}>
          <Legend
            items={data.map((d, i) => ({ label: d.label, color: color(i), value: total ? `${Math.round((d.value / total) * 100)} %` : "" }))}
          />
        </div>
      )}
    </div>
  );
}
