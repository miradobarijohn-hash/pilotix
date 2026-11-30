import { useMemo, useState } from "react";
import { Building2, Check, CircleHelp, RefreshCw, Target } from "lucide-react";
import { Panel } from "./Shared";
import {
  customerSignals,
  defaultIdealCustomerProfiles,
  type IdealCustomerProfile,
} from "../data/relationship-demo";
import { matchCustomerToProfile } from "../lib/relationship-scoring";
import { formatMoney } from "../lib/format";

type Props = {
  profiles: IdealCustomerProfile[];
  onProfilesChange: (profiles: IdealCustomerProfile[]) => void;
  onDetail: (title: string, rows: [string, string][]) => void;
};

export default function IcpProfilesPanel({
  profiles,
  onProfilesChange,
  onDetail,
}: Props) {
  const [selectedId, setSelectedId] = useState(profiles[0]?.id ?? "");
  const selected =
    profiles.find((profile) => profile.id === selectedId) ?? profiles[0];
  const matches = useMemo(
    () =>
      selected
        ? customerSignals
            .map((customer) => ({
              customer,
              ...matchCustomerToProfile(customer, selected),
            }))
            .sort((a, b) => b.total - a.total)
        : [],
    [selected],
  );
  if (!selected)
    return <div className="empty-state">Aucun profil à afficher.</div>;

  const update = (patch: Partial<IdealCustomerProfile>) =>
    onProfilesChange(
      profiles.map((profile) =>
        profile.id === selected.id ? { ...profile, ...patch } : profile,
      ),
    );
  const parseList = (text: string) =>
    text
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const reset = () => {
    onProfilesChange(
      defaultIdealCustomerProfiles.map((profile) => ({
        ...profile,
        sectors: [...profile.sectors],
        keywords: [...profile.keywords],
      })),
    );
    setSelectedId(defaultIdealCustomerProfiles[0].id);
  };

  return (
    <>
      <div className="icp-intro">
        <span>
          <Target size={16} />
        </span>
        <div>
          <b>Définir un profil client idéal par type d’offre</b>
          <p>
            Ces critères servent à décrire les segments recherchés et à
            expliquer une adéquation indicative. Ils ne constituent ni une
            vérité métier ni une décision automatique.
          </p>
        </div>
        <button className="button" onClick={reset}>
          <RefreshCw size={13} /> Réinitialiser la démo
        </button>
      </div>
      <div
        className="icp-switcher"
        role="tablist"
        aria-label="Type de profil idéal"
      >
        {profiles.map((profile) => (
          <button
            key={profile.id}
            role="tab"
            aria-selected={selected.id === profile.id}
            className={selected.id === profile.id ? "active" : ""}
            onClick={() => setSelectedId(profile.id)}
          >
            {profile.offerType === "Produit" ? (
              <Building2 size={14} />
            ) : (
              <Target size={14} />
            )}
            {profile.offerType === "Produit"
              ? "Client idéal · Produits"
              : "Client idéal · Services"}
          </button>
        ))}
      </div>
      <div className="icp-workspace">
        <Panel
          title="Critères du profil"
          hint="Les changements sont appliqués immédiatement dans le prototype et conservés uniquement dans la session navigateur."
        >
          <div className="icp-form">
            <label>
              Nom du segment
              <input
                value={selected.name}
                onChange={(event) => update({ name: event.target.value })}
              />
            </label>
            <label>
              Secteurs cibles, séparés par des virgules
              <input
                value={selected.sectors.join(", ")}
                onChange={(event) =>
                  update({ sectors: parseList(event.target.value) })
                }
              />
            </label>
            <div className="icp-input-row">
              <label>
                Effectif min.
                <input
                  type="number"
                  min={1}
                  value={selected.minEmployees}
                  onChange={(event) =>
                    update({
                      minEmployees: Math.max(1, Number(event.target.value)),
                    })
                  }
                />
              </label>
              <label>
                Effectif max.
                <input
                  type="number"
                  min={selected.minEmployees}
                  value={selected.maxEmployees}
                  onChange={(event) =>
                    update({
                      maxEmployees: Math.max(
                        selected.minEmployees,
                        Number(event.target.value),
                      ),
                    })
                  }
                />
              </label>
              <label>
                Budget indicatif minimal (Ar)
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={selected.minBudget}
                  onChange={(event) =>
                    update({
                      minBudget: Math.max(0, Number(event.target.value)),
                    })
                  }
                />
              </label>
            </div>
            <label>
              Besoins / mots-clés, séparés par des virgules
              <input
                value={selected.keywords.join(", ")}
                onChange={(event) =>
                  update({ keywords: parseList(event.target.value) })
                }
              />
            </label>
            <div className="icp-form-footer">
              <span>
                <Check size={12} /> Critères appliqués localement
              </span>
              <small>Type d’offre : {selected.offerType}</small>
            </div>
          </div>
        </Panel>
        <Panel
          title="Adéquation des comptes et prospects"
          hint="Barème de démonstration : secteur 35 %, taille 20 %, budget 25 %, besoins 20 %."
        >
          <div className="icp-result-summary">
            <span>{matches.length} comptes fictifs comparés</span>
            <b>
              {matches.filter((item) => item.total >= 75).length} adéquation
              élevée
            </b>
          </div>
          <div className="icp-match-list">
            {matches.map(({ customer, total, sector, size, budget, needs }) => (
              <button
                className="icp-match-row"
                key={customer.id}
                onClick={() =>
                  onDetail(customer.company, [
                    ["Type de compte", customer.accountType],
                    [
                      "Secteur",
                      `${customer.sector} · ${sector}% de correspondance`,
                    ],
                    [
                      "Taille",
                      `${customer.employees} employés · score ${size}%`,
                    ],
                    [
                      "Budget estimatif fictif",
                      `${formatMoney(customer.estimatedBudget)} · score ${budget}%`,
                    ],
                    [
                      "Besoins correspondants",
                      `${customer.needs} · score ${needs}%`,
                    ],
                    ["Adéquation globale", `${total}/100`],
                    ["Profil évalué", selected.name],
                  ])
                }
              >
                <span className="icp-company-mark">
                  {customer.company.slice(0, 1)}
                </span>
                <span className="icp-match-copy">
                  <b>{customer.company}</b>
                  <small>
                    {customer.accountType} · {customer.sector}
                  </small>
                  <i>
                    <span style={{ width: `${total}%` }} />
                  </i>
                </span>
                <strong
                  className={`icp-score ${total >= 75 ? "high" : total >= 55 ? "medium" : "low"}`}
                >
                  {total}%
                </strong>
              </button>
            ))}
          </div>
          <div className="icp-explanation">
            <CircleHelp size={13} />
            <span>
              Cliquer sur un compte affiche les dimensions utilisées. Les
              critères sont éditables et les données restent fictives.
            </span>
          </div>
        </Panel>
      </div>
      <div className="governance-disclaimer">
        <CircleHelp size={13} />
        <span>
          Avant d’utiliser un ICP réel : valider les critères avec l’entreprise,
          documenter les sources, le consentement, la conservation et la
          révision humaine des scores.
        </span>
      </div>
    </>
  );
}
