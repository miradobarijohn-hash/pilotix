import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCheck,
  Laptop,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Search,
  ShieldAlert,
  Sun,
  UserRound,
} from "lucide-react";
import { ROLE_LABELS, useAuth } from "../auth/AuthProvider";
import { useApi, invalidatePaths } from "../api/hooks";
import { api, streamEvents } from "../api/client";
import { useTheme, type ThemeChoice } from "../lib/theme";
import { cx, initials, relative } from "../lib/format";
import { setRobots } from "../lib/meta";
import { Badge, Button, Dropdown, IconButton, toast } from "../components/ui";
import { NAV, allowed } from "./nav";
import { CommandPalette } from "./CommandPalette";
import { ShortcutsHelp } from "../components/ShortcutsHelp";

type Notification = { id: string; kind: string; title: string; link?: string | null; read: boolean; createdAt: string };

export function AppLayout() {
  const { user, logout } = useAuth();
  const settings = useApi<{ organization?: { name?: string } }>("/settings", undefined, { staleTime: 600_000, retry: false });
  const orgName = settings.data?.organization?.name ?? "Votre organisation";
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setNavOpen(false), [location.pathname]);
  useEffect(() => setRobots(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      // « ? » ouvre l'aide, sauf pendant la saisie dans un champ.
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "?" && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = useMemo(
    () => NAV.map((g) => ({ ...g, items: g.items.filter((i) => allowed(i, user?.role)) })).filter((g) => g.items.length),
    [user?.role],
  );

  return (
    <div className={cx("app", navOpen && "nav-open")}>
      <aside className="sidebar" aria-label="Navigation principale">
        <div className="sidebar-brand">
          <img src="/logo-full-dark.svg" alt="Pilotix" />
        </div>
        <div className="sidebar-org">
          <b className="truncate">{orgName}</b>
          <span>Espace {user ? ROLE_LABELS[user.role] : ""}</span>
        </div>
        <nav className="sidebar-nav">
          {groups.map((g) => (
            <div key={g.title} className="nav-group">
              <div className="nav-group-title">{g.title}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === "/"} className={({ isActive }) => cx("nav-link", isActive && "active")}>
                  <i.icon />
                  <span className="truncate">{i.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          Pilotix · données de démonstration
          <br />
          Toute action IA reste soumise à validation humaine.
        </div>
      </aside>
      {navOpen && <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <IconButton className="mobile-only" label="Ouvrir le menu" icon={<MenuIcon />} onClick={() => setNavOpen(true)} />
          <div className="topbar-search">
            <Button icon={<Search />} onClick={() => setPaletteOpen(true)} aria-label="Rechercher (Ctrl+K)">
              <span className="label">Rechercher un compte, une page…</span>
              <span className="kbd">Ctrl K</span>
            </Button>
          </div>
          <div className="topbar-actions">
            {user?.role === "evaluateur" && (
              <Badge tone="warning" icon={<ShieldAlert />} title="Lecture seule, données personnelles pseudonymisées">
                Lecture seule
              </Badge>
            )}
            <ThemeMenu />
            <Notifications />
            <Dropdown
              trigger={(p) => (
                <button className="user-button" {...p} aria-label="Menu du compte">
                  <span className="avatar">{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials(user?.fullName)}</span>
                  <span className="who">
                    <b>{user?.fullName}</b>
                    <span>{user ? ROLE_LABELS[user.role] : ""}</span>
                  </span>
                </button>
              )}
            >
              {(close) => (
                <>
                  <div style={{ padding: "8px 10px" }}>
                    <div className="strong">{user?.fullName}</div>
                    <div className="muted xs">{user?.email}</div>
                  </div>
                  <div className="menu-sep" />
                  <NavLink className="menu-item" to="/profil" onClick={close}>
                    <UserRound /> Mon profil
                  </NavLink>
                  <button className="menu-item" onClick={() => logout(false)}>
                    <LogOut /> Se déconnecter
                  </button>
                  <button className="menu-item" onClick={() => logout(true).then(() => toast.success("Toutes vos sessions ont été fermées."))}>
                    <LogOut /> Se déconnecter partout
                  </button>
                </>
              )}
            </Dropdown>
          </div>
        </header>
        <main className="content" key={location.pathname.split("/")[1]}>
          <Outlet />
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

function ThemeMenu() {
  const { choice, resolved, setChoice } = useTheme();
  const opts: { v: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { v: "light", label: "Clair", icon: Sun },
    { v: "dark", label: "Sombre", icon: Moon },
    { v: "system", label: "Comme le système", icon: Laptop },
  ];
  return (
    <Dropdown trigger={(p) => <IconButton label="Thème" icon={resolved === "dark" ? <Moon /> : <Sun />} {...p} />} width={210}>
      {(close) =>
        opts.map((o) => (
          <button
            key={o.v}
            className="menu-item"
            aria-checked={choice === o.v}
            role="menuitemradio"
            onClick={() => {
              setChoice(o.v);
              close();
            }}
          >
            <o.icon />
            {o.label}
            {choice === o.v && <CheckCheck style={{ marginLeft: "auto", color: "var(--primary)" }} />}
          </button>
        ))
      }
    </Dropdown>
  );
}

function Notifications() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useApi<{ items: Notification[] }>("/notifications", undefined, { refetchInterval: 120_000 });
  const items = q.data?.items ?? [];
  const unread = items.filter((n) => !n.read).length;

  // Notifications en direct (SSE) : rafraîchit la liste et affiche un toast.
  useEffect(() => {
    let stop: (() => void) | null = null;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      stop = streamEvents("/notifications/stream", undefined, (event, data) => {
        if (event !== "notification") return;
        const n = data as Partial<Notification>;
        invalidatePaths(qc, ["/notifications"]);
        if (n?.title) toast.info(n.title);
      }, () => {
        retry = setTimeout(connect, 30_000);
      });
    };
    connect();
    return () => {
      stop?.();
      clearTimeout(retry);
    };
  }, [qc]);

  const markAll = async () => {
    await api.post("/notifications/read", { ids: null });
    invalidatePaths(qc, ["/notifications"]);
  };
  const open = async (n: Notification) => {
    if (!n.read) {
      await api.post("/notifications/read", { ids: [n.id] });
      invalidatePaths(qc, ["/notifications"]);
    }
    if (n.link) navigate(n.link);
  };

  return (
    <Dropdown
      width={360}
      trigger={(p) => (
        <div style={{ position: "relative" }}>
          <IconButton label={`Notifications${unread ? ` (${unread} non lues)` : ""}`} icon={<Bell />} {...p} />
          {unread > 0 && <span className="notif-dot">{unread > 9 ? "9+" : unread}</span>}
        </div>
      )}
    >
      {(close) => (
        <div>
          <div className="spread" style={{ padding: "6px 8px 8px" }}>
            <b>Notifications</b>
            {unread > 0 && (
              <Button size="sm" variant="ghost" onClick={markAll} icon={<CheckCheck />}>
                Tout marquer lu
              </Button>
            )}
          </div>
          <div style={{ maxHeight: 380, overflowY: "auto" }}>
            {items.length === 0 && <div className="muted small" style={{ padding: 12 }}>Aucune notification.</div>}
            {items.slice(0, 30).map((n) => (
              <button
                key={n.id}
                className="menu-item"
                style={{ alignItems: "flex-start" }}
                onClick={() => {
                  close();
                  open(n);
                }}
              >
                <span className="live-dot" style={{ marginTop: 6, background: n.read ? "var(--border)" : "var(--primary)", animation: "none" }} />
                <span className="grow">
                  <span style={{ display: "block", fontWeight: n.read ? 400 : 600 }}>{n.title}</span>
                  <span className="muted xs">{relative(n.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Dropdown>
  );
}
