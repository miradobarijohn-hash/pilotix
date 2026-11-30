import React, { useEffect, useState } from "react";

interface CommandAction {
  id: string;
  label: string;
  category: string;
  path: string;
}

const DEFAULT_COMMANDS: CommandAction[] = [
  { id: "dash", label: "Aller au Tableau de bord", category: "Vue d'ensemble", path: "/" },
  { id: "sales", label: "Registre des ventes", category: "Ventes", path: "/ventes" },
  { id: "quotes", label: "Créer ou consulter un devis", category: "Ventes", path: "/devis" },
  { id: "invoices", label: "Facturation et paiements", category: "Ventes", path: "/factures" },
  { id: "pipeline", label: "Pipeline des opportunités", category: "Commercial", path: "/pipeline" },
  { id: "prospects", label: "Liste des prospects & Scoring", category: "Commercial", path: "/prospects" },
  { id: "import", label: "Importer des prospects (CSV 4 étapes)", category: "Prospection IA", path: "/prospects/import" },
  { id: "messages", label: "Atelier de messages IA (RAG)", category: "Prospection IA", path: "/messages" },
  { id: "sequences", label: "Séquences multi-étapes", category: "Prospection IA", path: "/sequences" },
  { id: "inbox", label: "Boîte de réception & Classification", category: "Prospection IA", path: "/inbox" },
  { id: "kb", label: "Base de connaissances (RAG)", category: "Prospection IA", path: "/connaissances" },
  { id: "stock", label: "Gestion des stocks", category: "Opérations", path: "/stock" },
  { id: "lab", label: "Laboratoire IA (Métriques & SHAP)", category: "Pilotage IA", path: "/laboratoire" },
  { id: "rgpd", label: "Conformité RGPD / Loi 2014-038", category: "Conformité", path: "/conformite" },
  { id: "audit", label: "Journal d'audit chaîné (SHA-256)", category: "Conformité", path: "/audit" },
];

export const CommandPalette: React.FC<{
  onNavigate: (path: string) => void;
}> = ({ onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
        setQuery("");
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (!open) return null;

  const filtered = DEFAULT_COMMANDS.filter(
    (cmd) =>
      cmd.label.toLowerCase().includes(query.toLowerCase()) ||
      cmd.category.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      onClick={() => setOpen(false)}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "12vh",
        zIndex: 9999,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "560px",
          background: "#ffffff",
          borderRadius: "8px",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "0.75rem 1rem", borderBottom: "1px solid #e5e7eb" }}>
          <input
            autoFocus
            type="text"
            placeholder="Rechercher une page ou une action... (Échap pour fermer)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: "100%", border: "none", outline: "none", fontSize: "1rem" }}
          />
        </div>
        <ul style={{ listStyle: "none", margin: 0, padding: "0.5rem 0", maxHeight: "340px", overflowY: "auto" }}>
          {filtered.length === 0 ? (
            <li style={{ padding: "1rem", color: "#6b7280", textAlign: "center" }}>
              Aucun résultat pour « {query} »
            </li>
          ) : (
            filtered.map((cmd) => (
              <li
                key={cmd.id}
                onClick={() => {
                  onNavigate(cmd.path);
                  setOpen(false);
                }}
                style={{
                  padding: "0.65rem 1rem",
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>{cmd.label}</span>
                <small style={{ color: "#6b7280" }}>{cmd.category}</small>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
};