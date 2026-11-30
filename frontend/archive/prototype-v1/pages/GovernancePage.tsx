import { useMemo } from "react";
import {
  AlertTriangle,
  Check,
  CircleHelp,
  Database,
  FileClock,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { PageTitle, Panel, StatusBadge } from "../components/Shared";
import {
  clients,
  opportunities,
  sales,
  type Period,
  type Role,
} from "../data/demo";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
};
const datasets = [
  {
    name: "Ventes et commandes",
    source: "Jeu fictif local · échantillon",
    freshness: "10 nov. 2026 · simulé",
    completeness: 92,
    anomalies: 1,
    state: "À vérifier",
  },
  {
    name: "Clients et prospects",
    source: "Jeu fictif local · échantillon",
    freshness: "09 nov. 2026 · simulé",
    completeness: 86,
    anomalies: 2,
    state: "À vérifier",
  },
  {
    name: "Opportunités",
    source: "Jeu fictif local · échantillon",
    freshness: "11 nov. 2026 · simulé",
    completeness: 95,
    anomalies: 0,
    state: "Conforme démo",
  },
  {
    name: "Catalogue",
    source: "Jeu fictif local · échantillon",
    freshness: "01 nov. 2026 · simulé",
    completeness: 100,
    anomalies: 0,
    state: "Conforme démo",
  },
];
export default function GovernancePage({ role }: Props) {
  const sampleRows = useMemo(
    () => [
      { name: "Ventes", count: sales.length },
      { name: "Clients / prospects", count: clients.length },
      { name: "Opportunités", count: opportunities.length },
    ],
    [],
  );
  return (
    <>
      <PageTitle
        eyebrow="GOUVERNANCE & QUALITÉ"
        title="Qualité des données"
        subtitle="Comprendre la fraîcheur, la complétude et les limites des informations affichées."
        action={
          <StatusBadge tone="amber">Prototype — données simulées</StatusBadge>
        }
      />
      <div className="governance-overview">
        <div className="quality-score">
          <span className="quality-ring">
            <strong>91%</strong>
          </span>
          <span className="quality-copy">
            <b>Indice de qualité de démonstration</b>
            <p>
              Score illustratif calculé sur les métriques fictives présentées
              ci-dessous. Ce n’est pas une mesure des systèmes de l’entreprise.
            </p>
          </span>
        </div>
        <div className="governance-kpi">
          <span>
            <Database size={15} />
          </span>
          <b>{sampleRows.reduce((sum, row) => sum + row.count, 0)}</b>
          <small>enregistrements fictifs</small>
        </div>
        <div className="governance-kpi">
          <span className="amber-text">
            <AlertTriangle size={15} />
          </span>
          <b>3</b>
          <small>anomalies simulées</small>
        </div>
      </div>
      <div className="governance-grid">
        <Panel
          title="État des jeux de données"
          hint="Source, actualité et champs couverts — tout est simulé côté frontend."
        >
          <div className="table-scroll">
            <table className="data-table governance-table">
              <thead>
                <tr>
                  <th>JEU DE DONNÉES</th>
                  <th>PROVENANCE</th>
                  <th>FRAÎCHEUR</th>
                  <th>COMPLÉTUDE</th>
                  <th>ANOMALIES</th>
                  <th>ÉTAT</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((row) => (
                  <tr key={row.name}>
                    <td>
                      <b>{row.name}</b>
                    </td>
                    <td>{row.source}</td>
                    <td>{row.freshness}</td>
                    <td>
                      <div className="quality-cell">
                        <div className="progress-track">
                          <span style={{ width: `${row.completeness}%` }} />
                        </div>
                        <small>{row.completeness}%</small>
                      </div>
                    </td>
                    <td>
                      {row.anomalies ? (
                        <span className="anomaly-count">
                          <AlertTriangle size={12} />
                          {row.anomalies}
                        </span>
                      ) : (
                        <span className="no-anomaly">
                          <Check size={12} />0
                        </span>
                      )}
                    </td>
                    <td>
                      <StatusBadge tone={row.anomalies ? "amber" : "green"}>
                        {row.state}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dataset-detail">
            <span className="demo-dot" />
            Dernière actualisation affichée : date fixe de démonstration ;
            aucune synchronisation n’est active.
          </div>
        </Panel>
        <div className="governance-side">
          <Panel
            title="Règles de gouvernance à prévoir"
            hint="Principes à confirmer avec l’entreprise"
          >
            <div className="governance-rules">
              <div className="rule-card">
                <span className="governance-symbol">
                  <LockKeyhole size={14} />
                </span>
                <span>
                  <b>Accès selon le rôle</b>
                  <p>
                    Responsable : vue globale. Commercial : périmètre personnel
                    dans cette démo. Le contrôle d’accès réel nécessitera une
                    authentification serveur.
                  </p>
                </span>
              </div>
              <div className="rule-card">
                <span className="governance-symbol">
                  <FileClock size={14} />
                </span>
                <span>
                  <b>Provenance & fraîcheur</b>
                  <p>
                    Tracer la source, le propriétaire, la date d’import et la
                    dernière mise à jour de chaque donnée.
                  </p>
                </span>
              </div>
              <div className="rule-card">
                <span className="governance-symbol">
                  <ShieldCheck size={14} />
                </span>
                <span>
                  <b>Conservation & correction</b>
                  <p>
                    Définir des durées de conservation, les modalités de
                    rectification et de suppression avec l’entreprise.
                  </p>
                </span>
              </div>
            </div>
          </Panel>
          <Panel
            title="Anomalies de démonstration"
            hint="Exemples à investiguer — pas de données réelles"
          >
            <div className="anomaly-item">
              <span className="anomaly-icon">
                <AlertTriangle size={14} />
              </span>
              <span>
                <b>Contact incomplet</b>
                <small>
                  DataPlus Mada · vérifier l’adresse et le consentement avant
                  enrichissement.
                </small>
              </span>
              <StatusBadge tone="amber">À vérifier</StatusBadge>
            </div>
            <div className="anomaly-item">
              <span className="anomaly-icon">
                <CircleHelp size={14} />
              </span>
              <span>
                <b>Ancienneté du suivi</b>
                <small>
                  Certains comptes sans interaction récente dans le scénario
                  fictif.
                </small>
              </span>
              <StatusBadge tone="blue">Signal</StatusBadge>
            </div>
          </Panel>
        </div>
      </div>
      <div className="governance-disclaimer">
        <LockKeyhole size={13} />
        <span>
          Le sélecteur {role} ne sécurise pas les données : il modifie
          uniquement le contenu affiché dans ce prototype. Aucune donnée réelle
          de client n’est incluse.
        </span>
      </div>
    </>
  );
}
