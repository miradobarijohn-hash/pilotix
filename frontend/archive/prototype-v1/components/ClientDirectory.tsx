import { useMemo, useState } from "react";
import { Building2, Mail, MapPin, Plus, Search, UserRound } from "lucide-react";
import { Panel, StatCard, StatusBadge } from "./Shared";
import { clients, currentRep, type Role } from "../data/demo";
import {
  customerSignals,
  type IdealCustomerProfile,
} from "../data/relationship-demo";
import { matchCustomerToProfile } from "../lib/relationship-scoring";
import { formatDate, formatMoney } from "../lib/format";

type Props = {
  role: Role;
  icpProfiles: IdealCustomerProfile[];
  onDetail: (title: string, rows: [string, string][]) => void;
};

export default function ClientDirectory({
  role,
  icpProfiles,
  onDetail,
}: Props) {
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("Tous les secteurs");
  const onlyClients = clients.filter((client) => client.kind === "Client");
  const sectors = Array.from(
    new Set(onlyClients.map((client) => client.sector)),
  );
  const data = useMemo(
    () =>
      onlyClients.filter(
        (client) =>
          (role === "Responsable" || client.owner === currentRep) &&
          `${client.company} ${client.contact} ${client.city}`
            .toLowerCase()
            .includes(query.toLowerCase()) &&
          (sector === "Tous les secteurs" || client.sector === sector),
      ),
    [role, query, sector],
  );
  const totalRevenue = data.reduce((sum, client) => sum + client.revenue, 0);
  const relaunch = data.filter(
    (client) => client.status === "À relancer",
  ).length;
  const details = (client: (typeof clients)[number]) => {
    const signal = customerSignals.find((item) => item.id === client.id);
    const matches = signal
      ? icpProfiles.map((profile) => ({
          profile,
          ...matchCustomerToProfile(signal, profile),
        }))
      : [];
    const best = [...matches].sort((a, b) => b.total - a.total)[0];
    onDetail(client.company, [
      ["Référence", client.id],
      ["Contact fictif", client.contact],
      ["Secteur", client.sector],
      ["Ville", client.city],
      ["Courriel de démonstration", client.email],
      ["Commercial référent", client.owner],
      ["Dernier contact fictif", formatDate(client.lastContact)],
      ["CA enregistré · démo", formatMoney(client.revenue)],
      ...(best
        ? [
            [
              "Meilleure adéquation ICP",
              `${best.profile.name} · ${best.total}/100`,
            ] as [string, string],
          ]
        : []),
    ]);
  };
  return (
    <>
      <div className="stat-grid three-stats">
        <StatCard
          label="Clients visibles"
          value={String(data.length).padStart(2, "0")}
          change="Portefeuille uniquement"
          trend="neutral"
          icon={<Building2 size={16} />}
          detail="les prospects sont dans leur propre menu"
        />
        <StatCard
          label="CA associé · démo"
          value={formatMoney(totalRevenue, true)}
          change="historique fictif"
          trend="neutral"
          icon={<span>Ar</span>}
          detail="non relié à la comptabilité"
        />
        <StatCard
          label="À relancer"
          value={String(relaunch).padStart(2, "0")}
          change="signal de suivi"
          trend="neutral"
          icon={<span>↗</span>}
          detail="à confirmer par le commercial"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Entreprise, contact ou ville…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select
          className="select-control"
          value={sector}
          onChange={(event) => setSector(event.target.value)}
        >
          <option>Tous les secteurs</option>
          {sectors.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <span className="toolbar-spacer" />
        <span className="table-count">{data.length} clients</span>
        <button
          className="button primary"
          onClick={() =>
            onDetail("Nouveau client — démonstration", [
              ["Parcours", "Clients uniquement"],
              ["Mode", "Prototype local, non persistant"],
              [
                "Étape suivante",
                "Valider les champs et règles d’accès avec l’entreprise",
              ],
            ])
          }
        >
          <Plus size={14} /> Nouveau client
        </button>
      </div>
      <Panel
        title="Portefeuille clients"
        hint="Les prospects ont été déplacés dans le parcours Prospects. Les indicateurs ICP sont indicatifs."
      >
        <div className="client-grid">
          {data.map((client) => {
            const signal = customerSignals.find(
              (item) => item.id === client.id,
            );
            const matches = signal
              ? icpProfiles.map((profile) => ({
                  profile,
                  ...matchCustomerToProfile(signal, profile),
                }))
              : [];
            const best = [...matches].sort((a, b) => b.total - a.total)[0];
            return (
              <article
                role="button"
                tabIndex={0}
                className="client-card"
                key={client.id}
                onClick={() => details(client)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") details(client);
                }}
              >
                <div className="client-card-top">
                  <div className="client-identity">
                    <span className="client-logo">
                      {client.company.slice(0, 1)}
                    </span>
                    <span>
                      <b>{client.company}</b>
                      <small>
                        {client.id} · {client.sector}
                      </small>
                    </span>
                  </div>
                  <StatusBadge
                    tone={client.status === "Actif" ? "green" : "amber"}
                  >
                    {client.status}
                  </StatusBadge>
                </div>
                <div className="client-contact-line">
                  <span>
                    <UserRound size={12} />
                    {client.contact}
                  </span>
                  <span>
                    <MapPin size={12} />
                    {client.city}
                  </span>
                </div>
                <div className="client-card-body">
                  <div className="client-metric">
                    <small>CA associé · démo</small>
                    <b>
                      {client.revenue ? formatMoney(client.revenue, true) : "—"}
                    </b>
                  </div>
                  <div className="client-metric">
                    <small>Dernier échange</small>
                    <b>{formatDate(client.lastContact)}</b>
                  </div>
                </div>
                <div className="client-card-foot">
                  <span>
                    <Mail size={12} />
                    {client.email}
                  </span>
                  <span>Client</span>
                </div>
                {best && (
                  <div className="client-icp-fit">
                    <span>
                      <TargetMark /> Adéquation ICP
                    </span>
                    <b>{best.total}%</b>
                    <small>
                      {best.profile.offerType === "Produit"
                        ? "Produit"
                        : "Service"}
                    </small>
                  </div>
                )}
              </article>
            );
          })}
        </div>
        {data.length === 0 && (
          <div className="empty-state">
            Aucun client ne correspond à la recherche.
          </div>
        )}
      </Panel>
      <div className="page-footnote">
        Noms, coordonnées et indicateurs fictifs. La vue Commercial n’est qu’une
        simulation de rôle.
      </div>
    </>
  );
}

function TargetMark() {
  return <span className="target-mark">◎</span>;
}
