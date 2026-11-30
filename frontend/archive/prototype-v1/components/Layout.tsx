import { useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Database,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  Search,
  Sparkles,
  Target,
  UsersRound,
  X,
} from "lucide-react";
import {
  catalog,
  clients,
  opportunities,
  sales,
  type Period,
  type Role,
} from "../data/demo";
import { prospects } from "../data/relationship-demo";

const navigation = [
  {
    label: "VUE D’ENSEMBLE",
    links: [{ title: "Tableau de bord", path: "/", icon: LayoutDashboard }],
  },
  {
    label: "VENTES",
    links: [
      { title: "Ventes", path: "/ventes", icon: BarChart3 },
      { title: "Devis", path: "/devis", icon: FileText },
      { title: "Facturation", path: "/facturation", icon: ReceiptText },
    ],
  },
  {
    label: "COMMERCIAL",
    links: [
      { title: "Pipeline", path: "/pipeline", icon: Activity },
      { title: "Clients", path: "/clients", icon: Building2 },
      { title: "Prospects", path: "/prospects", icon: Target },
      { title: "Produits & services", path: "/catalogue", icon: Boxes },
      { title: "Activités", path: "/activites", icon: ClipboardList },
    ],
  },
  {
    label: "OPÉRATIONS",
    links: [{ title: "Gestion de stock", path: "/stock", icon: Boxes }],
  },
  {
    label: "ADMINISTRATION",
    links: [
      {
        title: "Comptes utilisateurs",
        path: "/utilisateurs",
        icon: UsersRound,
      },
    ],
  },
  {
    label: "PILOTAGE INTELLIGENT",
    links: [
      { title: "Analyses & IA", path: "/analyses", icon: Sparkles },
      { title: "Gouvernance", path: "/gouvernance", icon: Database },
    ],
  },
];

const allRoutes = navigation.flatMap((group) => group.links);

export function Layout({
  children,
  pathname,
  onNavigate,
  role,
  userName,
  period,
  setPeriod,
  onLogout,
}: {
  children: ReactNode;
  pathname: string;
  onNavigate: (path: string) => void;
  role: Role;
  userName: string;
  period: Period;
  setPeriod: (period: Period) => void;
  onLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const matches = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (value.length < 2) return [];
    return [
      ...clients
        .filter((client) => client.kind === "Client")
        .filter((client) =>
          `${client.company} ${client.contact}`.toLowerCase().includes(value),
        )
        .slice(0, 3)
        .map((item) => ({
          label: item.company,
          meta: `Client · ${item.contact}`,
          path: "/clients",
        })),
      ...prospects
        .filter((prospect) =>
          `${prospect.company} ${prospect.contact} ${prospect.expectedOffer}`
            .toLowerCase()
            .includes(value),
        )
        .slice(0, 3)
        .map((item) => ({
          label: item.company,
          meta: `Prospect · ${item.expectedOffer}`,
          path: "/prospects",
        })),
      ...sales
        .filter((sale) =>
          `${sale.id} ${sale.customer} ${sale.item}`
            .toLowerCase()
            .includes(value),
        )
        .slice(0, 3)
        .map((item) => ({
          label: `${item.id} · ${item.customer}`,
          meta: `Vente · ${item.item}`,
          path: "/ventes",
        })),
      ...opportunities
        .filter((opportunity) =>
          `${opportunity.name} ${opportunity.customer}`
            .toLowerCase()
            .includes(value),
        )
        .slice(0, 2)
        .map((item) => ({
          label: item.name,
          meta: `Opportunité · ${item.customer}`,
          path: "/pipeline",
        })),
      ...catalog
        .filter((item) =>
          `${item.name} ${item.category}`.toLowerCase().includes(value),
        )
        .slice(0, 2)
        .map((item) => ({
          label: item.name,
          meta: `Catalogue · ${item.category}`,
          path: "/catalogue",
        })),
    ].slice(0, 6);
  }, [query]);
  const title =
    allRoutes.find((link) => link.path === pathname)?.title ??
    "Tableau de bord";
  const navigate = (path: string) => {
    onNavigate(path);
    setMenuOpen(false);
    setQuery("");
    setSearchFocused(false);
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <BriefcaseBusiness size={20} />
          </span>
          <span>
            <b>PILOTIX</b>
            <small>INTELLIGENCE COMMERCIALE</small>
          </span>
          <button
            className="mobile-close icon-button"
            onClick={() => setMenuOpen(false)}
            aria-label="Fermer le menu"
          >
            <X size={18} />
          </button>
        </div>
        <div className="workspace-switch">
          <div className="workspace-avatar">N</div>
          <div className="workspace-copy">
            <b>NexaTech Solutions</b>
            <small>Équipe commerciale</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <nav className="side-nav" aria-label="Navigation principale">
          {navigation.map((group) => {
            const links = group.links.filter(
              (link) => link.path !== "/utilisateurs" || role === "Responsable",
            );
            if (!links.length) return null;
            return (
              <div className="nav-group" key={group.label}>
                <span className="nav-label">{group.label}</span>
                {links.map(({ title: label, path, icon: Icon }) => (
                  <button
                    key={path}
                    className={`nav-link ${pathname === path ? "active" : ""}`}
                    onClick={() => navigate(path)}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{label}</span>
                    {path === "/analyses" && (
                      <span className="nav-pill">IA</span>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-icon">
              <CircleHelp size={17} />
            </span>
            <div>
              <b>Besoin d’aide ?</b>
              <small>Guide de démonstration</small>
            </div>
            <ChevronDown size={14} />
          </div>
          <div className="profile">
            <div className="avatar avatar-indigo">
              {userName
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)}
            </div>
            <div className="profile-copy">
              <b>{userName}</b>
              <small>{role} · accès de démo</small>
            </div>
            <button
              className="icon-button"
              aria-label="Quitter la démonstration"
              title="Se déconnecter de la démo"
              onClick={onLogout}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      {menuOpen && (
        <button
          className="mobile-scrim"
          onClick={() => setMenuOpen(false)}
          aria-label="Fermer le menu"
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu icon-button"
              onClick={() => setMenuOpen(true)}
              aria-label="Ouvrir le menu"
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumbs">
              <span>Commercial</span>
              <b>/</b>
              <strong>{title}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="global-search">
              <Search size={16} />
              <input
                value={query}
                onFocus={() => setSearchFocused(true)}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSearchFocused(false);
                    setQuery("");
                  }
                }}
                placeholder="Rechercher…"
                aria-label="Recherche globale"
              />
              <kbd>⌘ K</kbd>
              {searchFocused && query.trim().length >= 2 && (
                <div className="search-results">
                  {matches.length ? (
                    matches.map((result) => (
                      <button
                        key={`${result.path}-${result.label}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => navigate(result.path)}
                      >
                        <span className="search-result-icon">
                          <Search size={14} />
                        </span>
                        <span>
                          <b>{result.label}</b>
                          <small>{result.meta}</small>
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="search-empty">
                      Aucun résultat dans la démo
                    </div>
                  )}
                </div>
              )}
            </div>
            <label className="period-select">
              <span className="sr-only">Période</span>
              <select
                value={period}
                onChange={(event) => setPeriod(event.target.value as Period)}
              >
                <option>30 jours</option>
                <option>90 jours</option>
                <option>Année en cours</option>
              </select>
              <ChevronDown size={14} />
            </label>
            <div className="notice-wrap">
              <button
                className="icon-button notification-button"
                aria-label="Notifications de démonstration"
                onClick={() => setNoticeOpen(!noticeOpen)}
              >
                <Bell size={18} />
                <i />
              </button>
              {noticeOpen && (
                <div className="notice-popover">
                  <b>À surveiller aujourd’hui</b>
                  <p>2 opportunités approchent de leur échéance.</p>
                  <small>Notifications de démonstration</small>
                </div>
              )}
            </div>
          </div>
        </header>
        <div className="demo-banner">
          <span className="demo-dot" />
          <strong>Données de démonstration</strong>
          <span>Jeu fictif — les analyses et prévisions sont indicatives.</span>
          <span className="role-demo-note">
            Mode {role.toLowerCase()} simulé · sans authentification
          </span>
        </div>
        <div className="page-container">{children}</div>
        <footer className="app-footer">
          <span>© 2026 Pilotix · Prototype académique</span>
          <span>
            <Sparkles size={13} /> IA indicative, décision humaine
          </span>
        </footer>
      </main>
    </div>
  );
}
