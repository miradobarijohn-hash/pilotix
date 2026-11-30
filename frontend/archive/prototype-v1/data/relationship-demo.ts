export type OfferType = "Produit" | "Service";

export type IdealCustomerProfile = {
  id: string;
  name: string;
  offerType: OfferType;
  sectors: string[];
  minEmployees: number;
  maxEmployees: number;
  minBudget: number;
  keywords: string[];
};

export const defaultIdealCustomerProfiles: IdealCustomerProfile[] = [
  {
    id: "ICP-PRODUIT",
    name: "PME structurée en équipement ou logiciels",
    offerType: "Produit",
    sectors: ["Finance", "Technologie", "Santé", "Éducation"],
    minEmployees: 20,
    maxEmployees: 600,
    minBudget: 5_000_000,
    keywords: ["matériel", "licence", "réseau", "sécurité"],
  },
  {
    id: "ICP-SERVICE",
    name: "Organisation avec besoin IT récurrent",
    offerType: "Service",
    sectors: ["Finance", "Technologie", "Santé", "Transport"],
    minEmployees: 10,
    maxEmployees: 450,
    minBudget: 8_000_000,
    keywords: ["cloud", "migration", "support", "cybersécurité"],
  },
];

export type Prospect = {
  id: string;
  company: string;
  contact: string;
  sector: string;
  city: string;
  employees: number;
  offerType: OfferType;
  expectedOffer: string;
  estimatedBudget: number;
  origin: string;
  owner: string;
  stage: "Nouveau" | "À qualifier" | "Qualifié" | "En nurturing";
  engagement: number;
  needIntensity: number;
  urgency: number;
  lastContact: string;
  needSummary: string;
  nextAction: string;
  consent: "À confirmer" | "Démo seulement";
};

export const prospects: Prospect[] = [
  {
    id: "PR-041",
    company: "DataPlus Mada",
    contact: "Mamy Rasoanaivo",
    sector: "Technologie",
    city: "Antananarivo",
    employees: 42,
    offerType: "Service",
    expectedOffer: "CRM, intégration cloud et accompagnement",
    estimatedBudget: 25_000_000,
    origin: "Recommandation",
    owner: "Miora Randria",
    stage: "Qualifié",
    engagement: 84,
    needIntensity: 92,
    urgency: 82,
    lastContact: "2026-11-10",
    needSummary:
      "Centraliser la relation client et connecter les outils commerciaux au cloud.",
    nextAction: "Préparer une séance de cadrage des processus CRM.",
    consent: "Démo seulement",
  },
  {
    id: "PR-040",
    company: "Financia Plus",
    contact: "Hery Rasoanaivo",
    sector: "Finance",
    city: "Antananarivo",
    employees: 240,
    offerType: "Produit",
    expectedOffer: "Équipements réseau et cybersécurité",
    estimatedBudget: 58_000_000,
    origin: "Salon professionnel",
    owner: "Hery Andrianina",
    stage: "À qualifier",
    engagement: 73,
    needIntensity: 85,
    urgency: 76,
    lastContact: "2026-11-08",
    needSummary:
      "Renouvellement de pare-feu et sécurisation des accès aux agences.",
    nextAction: "Confirmer le nombre de sites et le calendrier d’achat.",
    consent: "À confirmer",
  },
  {
    id: "PR-039",
    company: "Clinique Ravinala",
    contact: "Fanja Ravelomanana",
    sector: "Santé",
    city: "Antsirabe",
    employees: 125,
    offerType: "Service",
    expectedOffer: "Maintenance et sauvegarde cloud",
    estimatedBudget: 19_000_000,
    origin: "Formulaire du site",
    owner: "Tiana Rakoto",
    stage: "À qualifier",
    engagement: 67,
    needIntensity: 78,
    urgency: 58,
    lastContact: "2026-11-07",
    needSummary:
      "Besoin de continuité de service et de sauvegardes vérifiables.",
    nextAction:
      "Faire préciser les exigences de disponibilité et de conformité.",
    consent: "À confirmer",
  },
  {
    id: "PR-038",
    company: "Hôtel Anjara",
    contact: "Voahirana Rabe",
    sector: "Hôtellerie",
    city: "Nosy Be",
    employees: 65,
    offerType: "Produit",
    expectedOffer: "Réseau Wi-Fi et équipements informatiques",
    estimatedBudget: 11_000_000,
    origin: "Prospection commerciale",
    owner: "Miora Randria",
    stage: "Nouveau",
    engagement: 52,
    needIntensity: 69,
    urgency: 48,
    lastContact: "2026-11-05",
    needSummary: "Améliorer la couverture Wi-Fi et renouveler quelques postes.",
    nextAction: "Valider le besoin avec le responsable d’exploitation.",
    consent: "À confirmer",
  },
  {
    id: "PR-037",
    company: "GreenFarm Madagascar",
    contact: "Tovo Rakoto",
    sector: "Agriculture",
    city: "Mahajanga",
    employees: 78,
    offerType: "Service",
    expectedOffer: "Migration cloud et support informatique",
    estimatedBudget: 21_000_000,
    origin: "Partenaire",
    owner: "Hery Andrianina",
    stage: "En nurturing",
    engagement: 46,
    needIntensity: 57,
    urgency: 39,
    lastContact: "2026-10-29",
    needSummary:
      "Étudier l’accès aux données de stock entre le siège et les équipes terrain.",
    nextAction: "Partager une note de cadrage courte et reprendre contact.",
    consent: "À confirmer",
  },
];

export type ConversationMessage = {
  id: string;
  direction: "Entrant" | "Sortant";
  body: string;
  time: string;
};

export type ClientConversation = {
  id: string;
  clientId: string;
  company: string;
  contact: string;
  channel: "Courriel" | "WhatsApp";
  updatedAt: string;
  messages: ConversationMessage[];
};

export const demoConversations: ClientConversation[] = [
  {
    id: "TH-01",
    clientId: "CL-104",
    company: "AroTech Solutions",
    contact: "Lova Rakotomalala",
    channel: "Courriel",
    updatedAt: "Aujourd’hui · 09:42",
    messages: [
      {
        id: "TH-01-1",
        direction: "Sortant",
        body: "Bonjour Lova, je vous transmets le résumé de notre proposition de sécurisation.",
        time: "09:15",
      },
      {
        id: "TH-01-2",
        direction: "Entrant",
        body: "Votre proposition nous intéresse. Pourriez-vous nous envoyer un devis détaillé avant la fin de la semaine ? Nous souhaitons démarrer rapidement.",
        time: "09:42",
      },
    ],
  },
  {
    id: "TH-02",
    clientId: "CL-102",
    company: "MadaLogistique",
    contact: "Noro Andriamihaja",
    channel: "WhatsApp",
    updatedAt: "Hier · 16:08",
    messages: [
      {
        id: "TH-02-1",
        direction: "Sortant",
        body: "Avez-vous pu examiner la proposition de migration cloud ?",
        time: "15:31",
      },
      {
        id: "TH-02-2",
        direction: "Entrant",
        body: "L’offre dépasse un peu le budget prévu. Existe-t-il une formule progressive avec un accompagnement par étapes ?",
        time: "16:08",
      },
    ],
  },
  {
    id: "TH-03",
    clientId: "CL-103",
    company: "Groupe Vola",
    contact: "Haja Raveloson",
    channel: "Courriel",
    updatedAt: "10 nov. · 11:24",
    messages: [
      {
        id: "TH-03-1",
        direction: "Sortant",
        body: "Votre contrat de support arrive bientôt à échéance ; nous pouvons prévoir un point de revue.",
        time: "10:56",
      },
      {
        id: "TH-03-2",
        direction: "Entrant",
        body: "Nous voulons renouveler le support pour l’année prochaine. Envoyez-nous les options et les tarifs actualisés.",
        time: "11:24",
      },
    ],
  },
  {
    id: "TH-04",
    clientId: "CL-099",
    company: "Agrisud",
    contact: "Tahina Rasoa",
    channel: "WhatsApp",
    updatedAt: "08 nov. · 14:36",
    messages: [
      {
        id: "TH-04-1",
        direction: "Sortant",
        body: "Souhaitez-vous planifier la vérification trimestrielle du pare-feu ?",
        time: "14:02",
      },
      {
        id: "TH-04-2",
        direction: "Entrant",
        body: "Depuis la mise à jour, plusieurs utilisateurs n’arrivent plus à se connecter. Pouvez-vous nous aider rapidement ?",
        time: "14:36",
      },
    ],
  },
];

export type CustomerSignal = {
  id: string;
  company: string;
  sector: string;
  employees: number;
  estimatedBudget: number;
  needs: string;
  accountType: "Client" | "Prospect";
};

export const customerSignals: CustomerSignal[] = [
  {
    id: "CL-104",
    company: "AroTech Solutions",
    sector: "Technologie",
    employees: 42,
    estimatedBudget: 22_000_000,
    needs: "cloud cybersécurité support",
    accountType: "Client",
  },
  {
    id: "CL-103",
    company: "Groupe Vola",
    sector: "Finance",
    employees: 380,
    estimatedBudget: 45_000_000,
    needs: "licence réseau support",
    accountType: "Client",
  },
  {
    id: "CL-102",
    company: "MadaLogistique",
    sector: "Transport",
    employees: 160,
    estimatedBudget: 30_000_000,
    needs: "migration cloud support",
    accountType: "Client",
  },
  {
    id: "CL-101",
    company: "Clinique Soa",
    sector: "Santé",
    employees: 95,
    estimatedBudget: 19_000_000,
    needs: "sécurité réseau sauvegarde",
    accountType: "Client",
  },
  {
    id: "CL-100",
    company: "Fianatra Éducation",
    sector: "Éducation",
    employees: 210,
    estimatedBudget: 34_000_000,
    needs: "licence matériel portail",
    accountType: "Client",
  },
  {
    id: "CL-099",
    company: "Agrisud",
    sector: "Agriculture",
    employees: 130,
    estimatedBudget: 16_000_000,
    needs: "sécurité réseau support",
    accountType: "Client",
  },
  ...prospects.map((prospect) => ({
    id: prospect.id,
    company: prospect.company,
    sector: prospect.sector,
    employees: prospect.employees,
    estimatedBudget: prospect.estimatedBudget,
    needs: prospect.needSummary,
    accountType: "Prospect" as const,
  })),
];
