import { useMemo, useState, type FormEvent } from "react";
import {
  MailPlus,
  Search,
  ShieldCheck,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { PageTitle, Panel, StatCard, StatusBadge } from "../components/Shared";
import type { DemoUser } from "../data/operations-demo";
import type { Role } from "../data/demo";

type Props = {
  role: Role;
  users: DemoUser[];
  setUsers: (users: DemoUser[]) => void;
  onDetail: (title: string, rows: [string, string][]) => void;
};

export default function UsersPage({ role, users, setUsers, onDetail }: Props) {
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const visible = useMemo(
    () =>
      users.filter((user) =>
        `${user.name} ${user.email} ${user.role}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [users, query],
  );
  const activeCount = users.filter(
    (user) => user.status === "Actif · démo",
  ).length;
  const invitationCount = users.filter(
    (user) => user.status === "Invitation simulée",
  ).length;

  const addCommercial = (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (users.some((user) => user.email.toLowerCase() === normalizedEmail)) {
      setError(
        "Cette adresse e-mail figure déjà dans le registre de démonstration.",
      );
      return;
    }
    const account: DemoUser = {
      id: `USR-DEMO-${String(Date.now()).slice(-5)}`,
      name: name.trim(),
      email: normalizedEmail,
      role: "Commercial",
      status: "Invitation simulée",
    };
    setUsers([account, ...users]);
    setFormOpen(false);
    setName("");
    setEmail("");
    setError("");
  };

  if (role !== "Responsable") {
    return (
      <div className="governance-disclaimer">
        <ShieldCheck size={15} />
        <span>
          Cette vue est réservée au rôle Responsable dans la maquette. Le
          contrôle affiché ici n’est pas une autorisation de sécurité réelle.
        </span>
      </div>
    );
  }

  return (
    <>
      <PageTitle
        eyebrow="ADMINISTRATION · COMPTES"
        title="Comptes utilisateurs"
        subtitle="Le Responsable prépare les comptes commerciaux qui seront créés et activés par le futur backend."
        action={
          <button
            className="button primary"
            onClick={() => {
              setError("");
              setFormOpen(true);
            }}
          >
            <UserRoundPlus size={14} /> Ajouter un commercial
          </button>
        }
      />
      <div className="document-notice warning">
        <ShieldCheck size={14} />
        <span>
          Mode frontend : l’invitation ne part pas, aucun mot de passe n’est
          créé et ce rôle Responsable est un profil de test. Le backend devra
          appliquer les vraies permissions.
        </span>
      </div>
      <div className="stat-grid three-stats">
        <StatCard
          label="Comptes visibles"
          value={String(users.length)}
          change="liste de démonstration"
          trend="neutral"
          icon={<UsersRound size={16} />}
          detail="responsables et commerciaux"
        />
        <StatCard
          label="Profils actifs démo"
          value={String(activeCount)}
          change="connexion locale uniquement"
          trend="neutral"
          icon={<ShieldCheck size={16} />}
          detail="ne sont pas des comptes réels"
        />
        <StatCard
          label="Invitations simulées"
          value={String(invitationCount)}
          change="à créer par le backend"
          trend="neutral"
          icon={<MailPlus size={16} />}
          detail="aucun e-mail n’a été envoyé"
        />
      </div>
      <div className="toolbar">
        <label className="input-wrap">
          <Search size={14} />
          <input
            placeholder="Rechercher par nom ou e-mail…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <span className="toolbar-spacer" />
        <span className="table-count">
          {visible.length} compte{visible.length === 1 ? "" : "s"}
        </span>
      </div>
      <Panel
        title="Équipe commerciale"
        hint="Les invitations ajoutées ici ne sont visibles que dans la session frontend actuelle."
      >
        <div className="table-scroll">
          <table className="data-table operations-table">
            <thead>
              <tr>
                <th>NOM</th>
                <th>ADRESSE E-MAIL</th>
                <th>RÔLE</th>
                <th>ÉTAT</th>
                <th>ACTION FUTURE</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((user) => (
                <tr key={user.id}>
                  <td>
                    <span className="table-entity">
                      <i className="entity-mark">
                        {user.name
                          .split(" ")
                          .map((part) => part[0])
                          .join("")
                          .slice(0, 2)}
                      </i>
                      <span>
                        <b>{user.name}</b>
                        <small>{user.id}</small>
                      </span>
                    </span>
                  </td>
                  <td>{user.email}</td>
                  <td>{user.role}</td>
                  <td>
                    <StatusBadge
                      tone={
                        user.status === "Invitation simulée" ? "amber" : "green"
                      }
                    >
                      {user.status}
                    </StatusBadge>
                  </td>
                  <td>
                    {user.status === "Invitation simulée" ? (
                      <button
                        className="text-button"
                        onClick={() =>
                          onDetail("Invitation à brancher au backend", [
                            ["Destinataire", user.email],
                            ["Rôle prévu", "Commercial"],
                            [
                              "Étape future",
                              "Créer le compte côté serveur et envoyer une invitation sécurisée",
                            ],
                            [
                              "État actuel",
                              "Aucun message envoyé ; données locales de démo",
                            ],
                          ])
                        }
                      >
                        Détail
                      </button>
                    ) : (
                      <span className="muted-inline">
                        Profil de démonstration
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && (
            <div className="empty-state">
              Aucun compte ne correspond à la recherche.
            </div>
          )}
        </div>
      </Panel>
      <div className="page-footnote">
        Pour la prochaine phase, l’administrateur initial devra être créé de
        façon sécurisée côté serveur. Ne jamais embarquer son mot de passe, ni
        celui des commerciaux, dans les fichiers frontend.
      </div>
      {formOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFormOpen(false);
          }}
        >
          <section
            className="detail-dialog operation-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-form-title"
          >
            <div className="dialog-head">
              <div>
                <p className="eyebrow">INVITATION · DÉMO</p>
                <h2 id="user-form-title">Préparer un compte Commercial</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
            <form className="operation-form" onSubmit={addCommercial}>
              <label>
                Nom complet
                <input
                  required
                  minLength={2}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Nom du commercial"
                />
              </label>
              <label>
                Adresse e-mail
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nom@entreprise.mg"
                />
              </label>
              <label>
                Rôle
                <input value="Commercial" disabled />
              </label>
              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}
              <div className="operation-form-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => setFormOpen(false)}
                >
                  Annuler
                </button>
                <button type="submit" className="button primary">
                  Créer l’invitation démo
                </button>
              </div>
            </form>
            <div className="operation-modal-note">
              Aucun mot de passe n’est demandé ou stocké. Le backend devra gérer
              la vérification de l’e-mail, l’activation et le mot de passe
              sécurisé.
            </div>
          </section>
        </div>
      )}
    </>
  );
}
