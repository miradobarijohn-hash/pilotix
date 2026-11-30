import React, { useState } from "react";

interface ModelMetrics {
  aucRoc: number;
  precision: number;
  recall: number;
  f1: number;
  precisionAt20: number;
  brierScore: number;
}

interface ModelItem {
  id: string;
  name: string;
  modelType: string;
  isActive: boolean;
  trainedAt: string;
  metrics: ModelMetrics;
  datasetNotice: string;
}

export const AILaboratoryPage: React.FC<{
  models: ModelItem[];
  userRole: "responsable" | "commercial" | "evaluateur";
  token: string;
  apiBaseUrl?: string;
}> = ({ models: initialModels, userRole, token, apiBaseUrl = "/api/v1" }) => {
  const [models, setModels] = useState<ModelItem[]>(initialModels);
  const [selectedModelId, setSelectedModelId] = useState<string>(
    initialModels.find((m) => m.isActive)?.id || initialModels[0]?.id || ""
  );
  const [threshold, setThreshold] = useState<number>(0.5);
  const [confusion, setConfusion] = useState<{
    tp: number;
    fp: number;
    tn: number;
    fn: number;
    precision: number;
    recall: number;
    f1: number;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const selectedModel = models.find((m) => m.id === selectedModelId);

  const handleThresholdChange = async (newThreshold: number) => {
    setThreshold(newThreshold);
    if (!selectedModelId) return;
    try {
      const res = await fetch(`${apiBaseUrl}/lab/threshold-preview`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ modelId: selectedModelId, threshold: newThreshold }),
      });
      if (res.ok) {
        setConfusion(await res.json());
      }
    } catch {
      // Ignorer en mode hors-ligne
    }
  };

  const handleActivateModel = async (modelId: string) => {
    if (userRole !== "responsable") return;
    try {
      const res = await fetch(`${apiBaseUrl}/lab/models/${modelId}/activate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Impossible d'activer ce modèle.");
      setModels((prev) => prev.map((m) => ({ ...m, isActive: m.id === modelId })));
      setMessage("Le modèle actif a été mis à jour et consigné au journal d'audit.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Erreur d'activation.");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {/* Bandeau obligatoire TRV-04 / LAB-07 */}
      <div
        style={{
          padding: "0.85rem 1rem",
          background: "#fffbeb",
          border: "1px solid #f59e0b",
          borderRadius: "6px",
          color: "#92400e",
        }}
      >
        <strong>Transparence scientifique (Données d'exemple fictives) :</strong> Les métriques ML
        ci-dessous sont évaluées sur un jeu synthétique à graine fixe avec séparation temporelle.
        {userRole === "evaluateur" && (
          <span> Mode <strong>Évaluateur (jury)</strong> : lecture seule, données personnelles pseudonymisées.</span>
        )}
      </div>

      {message && (
        <div style={{ padding: "0.75rem", background: "#ecfdf5", color: "#065f46" }}>{message}</div>
      )}

      {/* LAB-02 & LAB-05 : Tableau comparatif modèles IA vs Baselines sans IA */}
      <section className="card">
        <h3>Comparaison des modèles et références sans IA</h3>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th>Modèle / Référence</th>
              <th>Type</th>
              <th>AUC ROC</th>
              <th>Précision @20</th>
              <th>F1-Score</th>
              <th>Score de Brier</th>
              <th>Statut</th>
              {userRole === "responsable" && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {/* Ligne de référence sans IA (LAB-05) */}
            <tr style={{ background: "#f9fafb", color: "#4b5563" }}>
              <td>Tri aléatoire (Baseline)</td>
              <td>Sans IA</td>
              <td>0,500</td>
              <td>0,150</td>
              <td>0,220</td>
              <td>0,250</td>
              <td>Référence</td>
              {userRole === "responsable" && <td>—</td>}
            </tr>
            {models.map((m) => (
              <tr
                key={m.id}
                onClick={() => setSelectedModelId(m.id)}
                style={{
                  cursor: "pointer",
                  background: m.id === selectedModelId ? "#eff6ff" : "transparent",
                }}
              >
                <td><strong>{m.name}</strong></td>
                <td>{m.modelType}</td>
                <td>{m.metrics.aucRoc.toFixed(3)}</td>
                <td>{m.metrics.precisionAt20.toFixed(3)}</td>
                <td>{m.metrics.f1.toFixed(3)}</td>
                <td>{m.metrics.brierScore.toFixed(3)}</td>
                <td>
                  {m.isActive ? (
                    <span className="badge" style={{ background: "#dcfce7", color: "#166534" }}>
                      Actif en production
                    </span>
                  ) : (
                    <span>Inactif</span>
                  )}
                </td>
                {userRole === "responsable" && (
                  <td>
                    {!m.isActive && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleActivateModel(m.id);
                        }}
                      >
                        Promouvoir actif
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* LAB-04 & LAB-15 : Simulateur de seuil de décision + Aide à la lecture */}
      <section className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem" }}>
        <div>
          <h3>Seuil de décision interactif ({selectedModel?.name || "Modèle"})</h3>
          <label>
            Seuil de classification « Lead Chaud » : <strong>{Math.round(threshold * 100)} %</strong>
          </label>
          <input
            type="range"
            min={0.1}
            max={0.9}
            step={0.05}
            value={threshold}
            onChange={(e) => handleThresholdChange(parseFloat(e.target.value))}
            style={{ width: "100%", margin: "0.75rem 0" }}
          />

          {confusion && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <div style={{ padding: "0.5rem", background: "#dcfce7" }}>Vrais Positifs (TP) : {confusion.tp}</div>
              <div style={{ padding: "0.5rem", background: "#fee2e2" }}>Faux Positifs (FP) : {confusion.fp}</div>
              <div style={{ padding: "0.5rem", background: "#fef3c7" }}>Faux Négatifs (FN) : {confusion.fn}</div>
              <div style={{ padding: "0.5rem", background: "#f3f4f6" }}>Vrais Négatifs (TN) : {confusion.tn}</div>
            </div>
          )}
        </div>

        {/* Encart obligatoire LAB-15 */}
        <div style={{ background: "#f8fafc", padding: "1rem", borderRadius: "6px" }}>
          <h4>Comment lire ces indicateurs ?</h4>
          <ul style={{ fontSize: "0.875rem", lineHeight: 1.5 }}>
            <li>
              <strong>AUC ROC (&gt; 0,70 attendu) :</strong> mesure la capacité du modèle à classer un
              prospect qui va répondre devant un prospect qui ne répondra pas.
            </li>
            <li>
              <strong>Précision @20 :</strong> part de vrais prospects intéressés parmi les 20 premiers
              de la liste triée (indicateur clé pour une petite équipe commerciale).
            </li>
            <li>
              <strong>Score de Brier (plus il est bas, mieux c'est) :</strong> vérifie que la probabilité
              affichée est bien calibrée (un score à 30 % correspond réellement à ~30 % de réponses).
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
};