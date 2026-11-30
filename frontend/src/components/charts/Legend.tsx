export function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <div className="legend" style={{ marginBottom: 8 }}>
      {items.map((it) => (
        <span key={it.label} className="legend-item">
          <span className="legend-swatch" style={{ background: it.color }} />
          {it.label}
          {it.value && <b style={{ color: "var(--text)" }}>{it.value}</b>}
        </span>
      ))}
    </div>
  );
}
