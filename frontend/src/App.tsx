import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth, type Role } from "./auth/AuthProvider";
import { AppLayout } from "./layout/AppLayout";
import { ConfirmHost, EmptyState, ButtonLink, PageLoader, Toaster } from "./components/ui";
import { CookieBanner } from "./components/CookieBanner";
import { ActivationPage, ForcePasswordChangePage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from "./pages/auth/AuthPages";

// Chaque page est chargée à la demande : le premier affichage reste léger.
const DashboardPage = lazy(() => import("./pages/dashboard/DashboardPage"));
const SalesPage = lazy(() => import("./pages/sales/SalesPage"));
const QuotesPage = lazy(() => import("./pages/sales/QuotesPage"));
const InvoicesPage = lazy(() => import("./pages/sales/InvoicesPage"));
const CatalogPage = lazy(() => import("./pages/sales/CatalogPage"));
const StockPage = lazy(() => import("./pages/sales/StockPage"));
const ProspectsPage = lazy(() => import("./pages/crm/ProspectsPage"));
const ClientsPage = lazy(() => import("./pages/crm/ClientsPage"));
const ImportPage = lazy(() => import("./pages/crm/ImportPage"));
const PipelinePage = lazy(() => import("./pages/crm/PipelinePage"));
const ActivitiesPage = lazy(() => import("./pages/crm/ActivitiesPage"));
const ScoringPage = lazy(() => import("./pages/crm/ScoringPage"));
const SignalsPage = lazy(() => import("./pages/crm/SignalsPage"));
const MessagesPage = lazy(() => import("./pages/outreach/MessagesPage"));
const InboxPage = lazy(() => import("./pages/outreach/InboxPage"));
const SequencesPage = lazy(() => import("./pages/outreach/SequencesPage"));
const KnowledgePage = lazy(() => import("./pages/outreach/KnowledgePage"));
const InsightsPage = lazy(() => import("./pages/insights/InsightsPage"));
const LabPage = lazy(() => import("./pages/insights/LabPage"));
const UsersPage = lazy(() => import("./pages/admin/UsersPage"));
const CompliancePage = lazy(() => import("./pages/admin/CompliancePage"));
const AuditPage = lazy(() => import("./pages/admin/AuditPage"));
const SettingsPage = lazy(() => import("./pages/admin/SettingsPage"));
const ProfilePage = lazy(() => import("./pages/admin/ProfilePage"));
const AboutPage = lazy(() => import("./pages/help/AboutPage"));
const DemoTourPage = lazy(() => import("./pages/help/DemoTourPage"));
// Pages publiques (accueil, textes légaux, 404) : accessibles sans connexion.
const LandingPage = lazy(() => import("./pages/public/LandingPage"));
const NotFoundPage = lazy(() => import("./pages/public/NotFoundPage"));
const PrivacyPage = lazy(() => import("./pages/public/LegalPages").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("./pages/public/LegalPages").then((m) => ({ default: m.TermsPage })));

function RequireAuth({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === "loading") return <PageLoader label="Ouverture de votre session…" />;
  // Un visiteur qui arrive sur la racine voit d'abord la page d'accueil et son appel à l'action ; les autres adresses mènent à la connexion.
  if (status === "anonymous" && location.pathname === "/") return <Navigate to="/accueil" replace />;
  if (status === "anonymous") return <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />;
  if (user?.mustChangePassword) return <ForcePasswordChangePage />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === "loading") return <PageLoader />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Masque une page aux rôles non concernés (le backend refuse de toute façon l'accès : 403). */
function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { hasRole } = useAuth();
  if (!hasRole(...roles))
    return (
      <EmptyState title="Page réservée" action={<ButtonLink to="/">Retour au tableau de bord</ButtonLink>}>
        Cette page est réservée au rôle {roles.join(" ou ")}.
      </EmptyState>
    );
  return <>{children}</>;
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/accueil" element={<S><LandingPage /></S>} />
        <Route path="/confidentialite" element={<S><PrivacyPage /></S>} />
        <Route path="/conditions" element={<S><TermsPage /></S>} />
        <Route path="/connexion" element={<PublicOnly><LoginPage /></PublicOnly>} />
        <Route path="/mot-de-passe/oublie" element={<ForgotPasswordPage />} />
        <Route path="/mot-de-passe/nouveau" element={<ResetPasswordPage />} />
        <Route path="/activation" element={<ActivationPage />} />
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route index element={<S><DashboardPage /></S>} />
          <Route path="analyses" element={<S><InsightsPage /></S>} />
          <Route path="ventes/:id?" element={<S><SalesPage /></S>} />
          <Route path="devis/:id?" element={<S><QuotesPage /></S>} />
          <Route path="facturation/:id?" element={<S><InvoicesPage /></S>} />
          <Route path="catalogue/:id?" element={<S><CatalogPage /></S>} />
          <Route path="stock" element={<S><StockPage /></S>} />
          <Route path="prospects/import" element={<S><ImportPage /></S>} />
          <Route path="prospects/:id?" element={<S><ProspectsPage /></S>} />
          <Route path="clients/:id?" element={<S><ClientsPage /></S>} />
          <Route path="pipeline/:id?" element={<S><PipelinePage /></S>} />
          <Route path="activites" element={<S><ActivitiesPage /></S>} />
          <Route path="scoring" element={<S><ScoringPage /></S>} />
          <Route path="signaux" element={<S><SignalsPage /></S>} />
          <Route path="messages/:id?" element={<S><MessagesPage /></S>} />
          <Route path="inbox/:id?" element={<S><InboxPage /></S>} />
          <Route path="sequences/:id?" element={<S><SequencesPage /></S>} />
          <Route path="connaissances/:id?" element={<S><KnowledgePage /></S>} />
          <Route path="labo/*" element={<S><LabPage /></S>} />
          <Route path="conformite" element={<S><CompliancePage /></S>} />
          <Route path="audit" element={<S><RoleGate roles={["responsable", "evaluateur"]}><AuditPage /></RoleGate></S>} />
          <Route path="utilisateurs" element={<S><RoleGate roles={["responsable"]}><UsersPage /></RoleGate></S>} />
          <Route path="parametres" element={<S><RoleGate roles={["responsable"]}><SettingsPage /></RoleGate></S>} />
          <Route path="profil" element={<S><ProfilePage /></S>} />
          <Route path="a-propos" element={<S><AboutPage /></S>} />
          <Route path="demo" element={<S><DemoTourPage /></S>} />
        </Route>
        <Route path="*" element={<S><NotFoundPage /></S>} />
      </Routes>
      <CookieBanner />
      <Toaster />
      <ConfirmHost />
    </>
  );
}

function S({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}
