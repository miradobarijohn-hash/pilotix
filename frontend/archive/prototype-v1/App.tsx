import { useEffect, useState } from "react";
import { Layout } from "./components/Layout";
import { DetailDialog, type Detail } from "./components/Shared";
import { type Period, type Role } from "./data/demo";
import {
  defaultIdealCustomerProfiles,
  type IdealCustomerProfile,
} from "./data/relationship-demo";
import {
  initialDemoUsers,
  initialInvoices,
  initialQuotes,
  initialStock,
  initialStockMovements,
  type DemoUser,
  type InvoiceRecord,
  type QuoteRecord,
  type StockItem,
  type StockMovement,
} from "./data/operations-demo";
import DashboardPage from "./pages/DashboardPage";
import SalesPage from "./pages/SalesPage";
import QuotesPage from "./pages/QuotesPage";
import InvoicesPage from "./pages/InvoicesPage";
import StockPage from "./pages/StockPage";
import UsersPage from "./pages/UsersPage";
import PipelinePage from "./pages/PipelinePage";
import ClientsPage from "./pages/ClientsPage";
import CatalogPage from "./pages/CatalogPage";
import ActivitiesPage from "./pages/ActivitiesPage";
import InsightsPage from "./pages/InsightsPage";
import GovernancePage from "./pages/GovernancePage";
import ProspectsPage from "./pages/ProspectsPage";
import LoginPage from "./pages/LoginPage";

type PageProps = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  onNavigate: (path: string) => void;
  icpProfiles: IdealCustomerProfile[];
  setIcpProfiles: (profiles: IdealCustomerProfile[]) => void;
  quotes: QuoteRecord[];
  setQuotes: (quotes: QuoteRecord[]) => void;
  invoices: InvoiceRecord[];
  setInvoices: (invoices: InvoiceRecord[]) => void;
  inventory: StockItem[];
  setInventory: (items: StockItem[]) => void;
  stockMovements: StockMovement[];
  setStockMovements: (movements: StockMovement[]) => void;
  users: DemoUser[];
  setUsers: (users: DemoUser[]) => void;
};

const pageByPath: Record<string, (props: PageProps) => React.JSX.Element> = {
  "/": DashboardPage,
  "/ventes": SalesPage,
  "/devis": QuotesPage,
  "/facturation": InvoicesPage,
  "/pipeline": PipelinePage,
  "/clients": ClientsPage,
  "/prospects": ProspectsPage,
  "/catalogue": CatalogPage,
  "/stock": StockPage,
  "/utilisateurs": UsersPage,
  "/activites": ActivitiesPage,
  "/analyses": InsightsPage,
  "/gouvernance": GovernancePage,
};

export default function App() {
  const [pathname, setPathname] = useState(window.location.pathname);
  const [role, setRole] = useState<Role>("Responsable");
  const [activeUser, setActiveUser] = useState<DemoUser | null>(null);
  const [isDemoLoggedIn, setIsDemoLoggedIn] = useState(false);
  const [period, setPeriod] = useState<Period>("90 jours");
  const [icpProfiles, setIcpProfiles] = useState<IdealCustomerProfile[]>(
    defaultIdealCustomerProfiles,
  );
  const [quotes, setQuotes] = useState<QuoteRecord[]>(initialQuotes);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(initialInvoices);
  const [inventory, setInventory] = useState<StockItem[]>(initialStock);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(
    initialStockMovements,
  );
  const [users, setUsers] = useState<DemoUser[]>(initialDemoUsers);
  const [detail, setDetail] = useState<Detail>(null);

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", syncPath);
    return () => window.removeEventListener("popstate", syncPath);
  }, []);
  useEffect(() => {
    if (!isDemoLoggedIn && pathname !== "/connexion") {
      window.history.replaceState({}, "", "/connexion");
      setPathname("/connexion");
    } else if (isDemoLoggedIn && pathname === "/connexion") {
      window.history.replaceState({}, "", "/");
      setPathname("/");
    }
  }, [isDemoLoggedIn, pathname]);
  useEffect(() => {
    if (
      isDemoLoggedIn &&
      role !== "Responsable" &&
      pathname === "/utilisateurs"
    ) {
      window.history.replaceState({}, "", "/");
      setPathname("/");
    }
  }, [isDemoLoggedIn, role, pathname]);
  const navigate = (path: string) => {
    if (path !== window.location.pathname)
      window.history.pushState({}, "", path);
    setPathname(path);
  };
  const enterDemo = (user: DemoUser) => {
    setRole(user.role);
    setActiveUser(user);
    setIsDemoLoggedIn(true);
    navigate("/");
  };
  const leaveDemo = () => {
    setIsDemoLoggedIn(false);
    setActiveUser(null);
    navigate("/connexion");
  };
  if (!isDemoLoggedIn) return <LoginPage users={users} onLogin={enterDemo} />;
  const canOpenUsers = role === "Responsable";
  const effectivePath =
    pathname === "/utilisateurs" && !canOpenUsers ? "/" : pathname;
  const Page = pageByPath[effectivePath] ?? DashboardPage;
  return (
    <Layout
      pathname={pageByPath[effectivePath] ? effectivePath : "/"}
      onNavigate={navigate}
      role={role}
      userName={activeUser?.name ?? "Utilisateur démo"}
      period={period}
      setPeriod={setPeriod}
      onLogout={leaveDemo}
    >
      <Page
        role={role}
        period={period}
        onDetail={(title, rows) => setDetail({ title, rows })}
        onNavigate={navigate}
        icpProfiles={icpProfiles}
        setIcpProfiles={setIcpProfiles}
        quotes={quotes}
        setQuotes={setQuotes}
        invoices={invoices}
        setInvoices={setInvoices}
        inventory={inventory}
        setInventory={setInventory}
        stockMovements={stockMovements}
        setStockMovements={setStockMovements}
        users={users}
        setUsers={setUsers}
      />
      <DetailDialog detail={detail} onClose={() => setDetail(null)} />
    </Layout>
  );
}
