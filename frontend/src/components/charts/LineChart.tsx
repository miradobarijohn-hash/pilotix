import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { DURATION, esc, tooltip, usePalette, useWidth } from "./core";
import { Legend } from "./Legend";

export type LinePoint = { x: number | Date | string; y: number | null };
export type LineSeries = { key: string; label: string; values: LinePoint[]; color?: string; dashed?: boolean; area?: boolean };

/**
 * Courbes multi-séries. Axe X : dates (Date ou "AAAA-MM[-JJ]"), nombres ou catégories (chaînes non datées).
 * `reference` trace une diagonale y = x (courbes ROC / calibration).
 */
export function LineChart({
  series,
  height = 260,
  yFormat = (v) => d3.format("~s")(v),
  xFormat,
  yDomain,
  xDomain,
  reference,
  showLegend = true,
  curve = "monotone",
  xLabel,
  yLabel,
  ariaLabel,
}: {
  series: LineSeries[];
  height?: number;
  yFormat?: (v: number) => string;
  xFormat?: (v: number | Date | string) => string;
  yDomain?: [number, number];
  xDomain?: [number, number];
  reference?: boolean;
  showLegend?: boolean;
  curve?: "monotone" | "linear" | "step";
  xLabel?: string;
  yLabel?: string;
  ariaLabel?: string;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const pal = usePalette();

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();
    if (!width || !series.length) return;
    const m = { top: 12, right: 16, bottom: xLabel ? 40 : 28, left: yLabel ? 58 : 48 };
    const w = width - m.left - m.right;
    const h = height - m.top - m.bottom;
    const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);

    const sample = series.flatMap((s) => s.values).find((p) => p.x !== null)?.x;
    const isDateString = typeof sample === "string" && /^\d{4}-\d{2}(-\d{2})?/.test(sample);
    const kind: "time" | "linear" | "band" = sample instanceof Date || isDateString ? "time" : typeof sample === "number" ? "linear" : "band";
    const toX = (x: LinePoint["x"]) => (kind === "time" ? (x instanceof Date ? x : new Date(String(x).length === 7 ? `${x}-01` : String(x))) : x);

    const all = series.flatMap((s) => s.values.filter((v) => v.y !== null));
    let x: d3.ScaleTime<number, number> | d3.ScaleLinear<number, number> | d3.ScalePoint<string>;
    if (kind === "time") x = d3.scaleTime().domain(d3.extent(all, (d) => toX(d.x) as Date) as [Date, Date]).range([0, w]);
    else if (kind === "linear") x = d3.scaleLinear().domain(xDomain ?? (d3.extent(all, (d) => d.x as number) as [number, number])).range([0, w]);
    else x = d3.scalePoint<string>().domain(Array.from(new Set(all.map((d) => String(d.x))))).range([0, w]).padding(0.3);
    const xPos = (v: LinePoint["x"]) => (kind === "band" ? (x as d3.ScalePoint<string>)(String(v)) ?? 0 : (x as d3.ScaleLinear<number, number>)(toX(v) as number));

    const ymax = d3.max(all, (d) => d.y as number) ?? 1;
    const ymin = Math.min(0, d3.min(all, (d) => d.y as number) ?? 0);
    const y = d3.scaleLinear().domain(yDomain ?? [ymin, ymax * 1.08 || 1]).nice().range([h, 0]);

    g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(5).tickSize(-w).tickFormat(() => ""));
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickSizeOuter(0).tickFormat((v) => yFormat(Number(v))));
    const xAxis = d3.axisBottom(x as d3.AxisScale<d3.AxisDomain>).tickSizeOuter(0);
    if (kind === "time") xAxis.ticks(Math.max(2, Math.floor(w / 90)));
    if (kind === "linear") xAxis.ticks(Math.max(2, Math.floor(w / 70)));
    if (xFormat) xAxis.tickFormat((v) => xFormat(v as number | Date | string));
    g.append("g").attr("class", "axis").attr("transform", `translate(0,${h})`).call(xAxis);
    if (xLabel) g.append("text").attr("x", w / 2).attr("y", h + 34).attr("text-anchor", "middle").text(xLabel);
    if (yLabel) g.append("text").attr("transform", "rotate(-90)").attr("x", -h / 2).attr("y", -m.left + 12).attr("text-anchor", "middle").text(yLabel);

    if (reference) {
      const [d0, d1] = y.domain();
      g.append("line")
        .attr("x1", xPos(d0!)).attr("y1", y(d0!)).attr("x2", xPos(d1!)).attr("y2", y(d1!))
        .attr("stroke", pal.axis).attr("stroke-dasharray", "4 4");
    }

    const curveFn = curve === "linear" ? d3.curveLinear : curve === "step" ? d3.curveStepAfter : d3.curveMonotoneX;
    series.forEach((s, i) => {
      const color = s.color ?? pal.series[i % pal.series.length]!;
      const pts = s.values.filter((v) => v.y !== null);
      const line = d3.line<LinePoint>().x((d) => xPos(d.x)).y((d) => y(d.y as number)).curve(curveFn);
      if (s.area) {
        const gid = `ga-${s.key.replace(/\W/g, "")}-${i}`;
        const grad = svg.append("defs").append("linearGradient").attr("id", gid).attr("x1", 0).attr("x2", 0).attr("y1", 0).attr("y2", 1);
        grad.append("stop").attr("offset", 0).attr("stop-color", color).attr("stop-opacity", 0.28);
        grad.append("stop").attr("offset", 1).attr("stop-color", color).attr("stop-opacity", 0);
        const area = d3.area<LinePoint>().x((d) => xPos(d.x)).y0(y(Math.max(0, y.domain()[0]!))).y1((d) => y(d.y as number)).curve(curveFn);
        g.append("path").datum(pts).attr("fill", `url(#${gid})`).attr("d", area).attr("opacity", 0).transition().duration(DURATION()).attr("opacity", 1);
      }
      const path = g.append("path").datum(pts).attr("fill", "none").attr("stroke", color).attr("stroke-width", 2.2).attr("d", line);
      if (s.dashed) path.attr("stroke-dasharray", "5 4");
      else {
        const len = (path.node() as SVGPathElement).getTotalLength();
        path.attr("stroke-dasharray", `${len} ${len}`).attr("stroke-dashoffset", len).transition().duration(DURATION() * 1.3).ease(d3.easeCubicOut).attr("stroke-dashoffset", 0)
          .on("end", () => path.attr("stroke-dasharray", null));
      }
    });

    // Survol : ligne verticale + valeurs de toutes les séries au point le plus proche.
    const xsAll = Array.from(new Set(all.map((d) => xPos(d.x)))).sort((a, b) => a - b);
    const focus = g.append("line").attr("y1", 0).attr("y2", h).attr("stroke", pal.axis).attr("stroke-dasharray", "3 3").style("opacity", 0);
    const dots = g.append("g");
    g.append("rect").attr("width", w).attr("height", h).attr("fill", "transparent")
      .on("mousemove", (e: MouseEvent) => {
        const [mx] = d3.pointer(e);
        const px = xsAll.reduce((a, b) => (Math.abs(b - mx) < Math.abs(a - mx) ? b : a), xsAll[0]!);
        focus.attr("x1", px).attr("x2", px).style("opacity", 1);
        dots.selectAll("*").remove();
        const rows: string[] = [];
        let title = "";
        series.forEach((s, i) => {
          const p = s.values.find((v) => v.y !== null && Math.abs(xPos(v.x) - px) < 0.5);
          if (!p) return;
          const color = s.color ?? pal.series[i % pal.series.length]!;
          title = xFormat ? xFormat(p.x) : p.x instanceof Date ? p.x.toLocaleDateString("fr-FR") : String(p.x);
          dots.append("circle").attr("cx", px).attr("cy", y(p.y as number)).attr("r", 4).attr("fill", color).attr("stroke", pal.surface).attr("stroke-width", 2);
          rows.push(`<div class="row" style="gap:6px"><span class="legend-swatch" style="background:${color}"></span>${esc(s.label)} <b style="margin-left:auto">${esc(yFormat(p.y as number))}</b></div>`);
        });
        tooltip.show(`<div class="strong" style="margin-bottom:4px">${esc(title)}</div>${rows.join("")}`, e);
      })
      .on("mouseleave", () => {
        focus.style("opacity", 0);
        dots.selectAll("*").remove();
        tooltip.hide();
      });
  }, [series, width, height, pal, yFormat, xFormat, yDomain, xDomain, reference, curve, xLabel, yLabel]);

  return (
    <div className="chart" ref={wrap}>
      {showLegend && series.length > 1 && <Legend items={series.map((s, i) => ({ label: s.label, color: s.color ?? pal.series[i % pal.series.length]! }))} />}
      <svg ref={svgRef} width={width} height={height} role="img" aria-label={ariaLabel ?? "Graphique en courbes"} />
    </div>
  );
}
