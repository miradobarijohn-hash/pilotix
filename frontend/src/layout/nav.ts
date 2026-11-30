import {
  BarChart3,
  Bot,
  BookOpenText,
  Boxes,
  BriefcaseBusiness,
  CalendarCheck2,
  FileSignature,
  FileText,
  FlaskConical,
  Gauge,
  Info,
  PlayCircle,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  Mail,
  Package,
  Radar,
  ScrollText,
  Settings,
  ShieldCheck,
  Target,
  UserRound,
  Users,
  UsersRound,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "../auth/AuthProvider";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Rôles autorisés (par défaut : tous). La sécurité reste appliquée par le backend. */
  roles?: Role[];
  keywords?: string;
};
export type NavGroup = { title: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    title: "Pilotage",
    items: [
      { to: "/", label: "Tableau de bord", icon: LayoutDashboard, keywords: "accueil kpi indicateurs" },
      { to: "/analyses", label: "Analyses & copilote", icon: Bot, keywords: "ia recommandations prévisions copilote questions" },
    ],
  },
  {
    title: "Ventes",
    items: [
      { to: "/ventes", label: "Ventes", icon: BarChart3, keywords: "chiffre d'affaires performance commerciaux" },
      { to: "/devis", label: "Devis", icon: FileSignature, keywords: "proposition pdf" },
      { to: "/facturation", label: "Facturation", icon: FileText, keywords: "factures paiements avoirs relances" },
      { to: "/catalogue", label: "Catalogue", icon: Package, keywords: "produits services prix" },
      { to: "/stock", label: "Stock", icon: Boxes, keywords: "inventaire mouvements réapprovisionnement" },
    ],
  },
  {
    title: "Relation client",
    items: [
      { to: "/prospects", label: "Prospects", icon: Target, keywords: "leads scoring qualification import" },
      { to: "/clients", label: "Clients", icon: UsersRound, keywords: "portefeuille comptes conversations" },
      { to: "/pipeline", label: "Pipeline", icon: KanbanSquare, keywords: "opportunités kanban étapes" },
      { to: "/activites", label: "Activités", icon: CalendarCheck2, keywords: "tâches rappels agenda" },
    ],
  },
  {
    title: "Prospection IA",
    items: [
      { to: "/messages", label: "Messages", icon: Mail, keywords: "rédaction ia validation envoi" },
      { to: "/inbox", label: "Réponses", icon: Inbox, keywords: "boîte de réception classification objections" },
      { to: "/sequences", label: "Séquences & tests A/B", icon: Workflow, keywords: "relances bandit expériences" },
      { to: "/signaux", label: "Signaux & segments", icon: Radar, keywords: "veille signaux d'achat segmentation" },
      { to: "/connaissances", label: "Base de connaissances", icon: BookOpenText, keywords: "rag documents offres questions" },
      { to: "/scoring", label: "Scoring & profil idéal", icon: Gauge, keywords: "icp barème poids simulation" },
    ],
  },
  {
    title: "IA & conformité",
    items: [
      { to: "/labo", label: "Laboratoire IA", icon: FlaskConical, keywords: "modèles auc dérive équité shap" },
      { to: "/conformite", label: "Conformité", icon: ShieldCheck, keywords: "rgpd registre consentements exclusion" },
      { to: "/audit", label: "Journal d'audit", icon: ScrollText, roles: ["responsable", "evaluateur"], keywords: "traçabilité" },
    ],
  },
  {
    title: "Administration",
    items: [
      { to: "/utilisateurs", label: "Utilisateurs", icon: Users, roles: ["responsable"], keywords: "équipe invitations commerciaux" },
      { to: "/parametres", label: "Paramètres", icon: Settings, roles: ["responsable"], keywords: "organisation intégrations brevo gemini" },
    ],
  },
  {
    title: "Aide",
    items: [
      { to: "/demo", label: "Démo guidée", icon: PlayCircle, keywords: "soutenance parcours étapes jury présentation" },
      { to: "/a-propos", label: "À propos", icon: Info, keywords: "architecture modèles limites" },
    ],
  },
];

export const EXTRA_COMMANDS: NavItem[] = [
  { to: "/profil", label: "Mon profil", icon: UserRound, keywords: "mot de passe signature" },
  { to: "/prospects/import", label: "Importer des prospects (CSV)", icon: ListChecks, keywords: "import fichier" },
  { to: "/devis?nouveau=1", label: "Nouveau devis", icon: FileSignature, roles: ["responsable", "commercial"] },
  { to: "/messages?onglet=rediger", label: "Rédiger un message avec l'IA", icon: Mail, roles: ["responsable", "commercial"] },
  { to: "/pipeline", label: "Nouvelle opportunité", icon: BriefcaseBusiness, roles: ["responsable", "commercial"] },
];

export function allowed(item: NavItem, role: Role | undefined) {
  return !item.roles || (!!role && item.roles.includes(role));
}
