import React, { useEffect, useState } from "react";

type ReplyLabel =
  | "interesse"
  | "objection"
  | "pas_maintenant"
  | "mauvaise_personne"
  | "desinscription"
  | "absence"
  | "autre";

interface InboundReplyItem {
  id: string;
  contactName: string;
  companyName: string;
  receivedAt: string;
  body: string;
  predictedLabel: ReplyLabel;
  correctedLabel?: ReplyLabel | null;
  confidence: number;
  sentiment: number;
  suggestedAction: string;
  analysisMethod: "llm" | "rules_fallback";
  draftReply?: string;
}

const LABELS_FR: Record<ReplyLabel, string> = {
  interesse: "Intéressé",
  objection: "Objection",
  pas_maintenant: "Pas maintenant",
  mauvaise_personne: "Mauvaise personne",
  desinscription: "Désinscription",
  absence: "Absence (Congés)",
  autre: "Autre",
};

export const InboxRepliesPage: React.FC<{
  initialReplies: InboundReplyItem[];
  token: string;
  apiBaseUrl?: string;
}> = ({ initialReplies, token, apiBaseUrl = "/api/v1" }) => {
  const [replies, setReplies] = useState<InboundReplyItem[]>(initialReplies);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [draftResponse, setDraftResponse] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const current = replies[selectedIndex];

  useEffect(() => {
    setDraftResponse(current?.draftReply || "");
  }, [current]);

  // Raccourcis clavier INB-07 (j = suivant, k = précédent)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === "j") setSelectedIndex((prev) => Math.min(replies.length - 1, prev + 1));
      if (e.key === "k") setSelectedIndex((prev) => Math.max(0, prev - 1));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [replies.length]);

  const handleCorrectLabel = async (newLabel: ReplyLabel) => {
    if (!current) return;
    try {
      const res = await fetch(`${apiBaseUrl}/replies/${current.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ correctedLabel: newLabel }),
      });
      if (!res.ok) throw new Error("Erreur lors de la mise à jour de l'étiquette.");

      setReplies((prev) =>
        prev.map((r, idx) => (idx === selectedIndex ? { ...r, correctedLabel: newLabel } : r))
      );
      setStatusMsg(
        `Étiquette confirmée (${LABELS_FR[newLabel]}). Le taux d'accord du classifieur a été mis à jour.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Erreur de mise à jour.");
    }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "340px 1fr", gap: "1rem" }}>
      {/* Liste des réponses */}
      <aside className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3>Boîte de réception ({replies.length})</h3>
          <small style={{ color: "#6b7280" }}>Touches j / k</small>
        </div>

        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {replies.map((r, idx) => {
            const activeLabel = r.correctedLabel || r.predictedLabel;
            return (
              <li
                key={r.id}
                onClick={() => setSelectedIndex(idx)}
                style={{
                  padding: "0.75rem",
                  cursor: "pointer",
                  borderBottom: "1px solid #e5e7eb",
                  background: idx === selectedIndex ? "#eff6ff" : "transparent",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                  <span>{r.companyName}</span>
                  <span className="badge">{LABELS_FR[activeLabel]}</span>
                </div>
                <small>{r.contactName} • Confiance {Math.round(r.confidence * 100)}%</small>
                {r.analysisMethod === "rules_fallback" && (
                  <div style={{ fontSize: "0.72rem", color: "#b45309", marginTop: "0.2rem" }}>
                    ⚠ Analyse par règles (repli)
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Détail et action humaine */}
      <main className="card">
        {!current ? (
          <p>Aucune réponse sélectionnée.</p>
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <div>
                <h3 style={{ margin: 0 }}>{current.companyName} — {current.contactName}</h3>
                <small style={{ color: "#6b7280" }}>Reçu le {current.receivedAt}</small>
              </div>
              {current.analysisMethod === "rules_fallback" && (
                <span className="badge" style={{ background: "#fef3c7", color: "#92400e" }}>
                  Analyse par règles (LLM indisponible)
                </span>
              )}
            </div>

            <div style={{ padding: "1rem", background: "#f9fafb", borderRadius: "6px", marginBottom: "1rem", whiteSpace: "pre-wrap" }}>
              {current.body}
            </div>

            {/* Validation / correction humaine de la classification (INB-05) */}
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
              <strong>Classification IA :</strong>
              <select
                value={current.correctedLabel || current.predictedLabel}
                onChange={(e) => handleCorrectLabel(e.target.value as ReplyLabel)}
              >
                {Object.entries(LABELS_FR).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => handleCorrectLabel(current.correctedLabel || current.predictedLabel)}
              >
                Confirmer l'étiquette
              </button>
              <span style={{ fontSize: "0.85rem", color: "#4b5563" }}>
                Action recommandée : <strong>{current.suggestedAction}</strong>
              </span>
            </div>

            {statusMsg && (
              <div style={{ padding: "0.5rem 0.75rem", background: "#ecfdf5", color: "#065f46", marginBottom: "1rem" }}>
                {statusMsg}
              </div>
            )}

            <div>
              <label>Brouillon de réponse (relu par humain avant envoi)</label>
              <textarea
                rows={6}
                value={draftResponse}
                onChange={(e) => setDraftResponse(e.target.value)}
                placeholder="Rédigez ou ajustez la réponse..."
                style={{ width: "100%", marginBottom: "0.75rem" }}
              />
              <button type="button" className="btn-primary">
                Valider et envoyer la réponse
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
};