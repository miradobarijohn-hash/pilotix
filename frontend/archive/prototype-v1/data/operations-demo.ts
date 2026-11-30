export type DocumentLine = {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
};

export type QuoteStatus = "Brouillon" | "Envoyé" | "Accepté" | "Refusé";
export type InvoiceStatus = "Brouillon" | "Impayée" | "Payée" | "En retard";

export type QuoteRecord = {
  id: string;
  customer: string;
  owner: string;
  createdAt: string;
  validUntil: string;
  status: QuoteStatus;
  taxRate: number;
  lines: DocumentLine[];
};

export type InvoiceRecord = {
  id: string;
  quoteId?: string;
  customer: string;
  owner: string;
  issuedAt: string;
  dueAt: string;
  status: InvoiceStatus;
  taxRate: number;
  lines: DocumentLine[];
};

export function calculateDocumentAmounts(
  lines: DocumentLine[],
  taxRate: number,
) {
  const subtotal = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitPrice,
    0,
  );
  const tax = Math.round((subtotal * taxRate) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

export const initialQuotes: QuoteRecord[] = [
  {
    id: "DV-DEMO-021",
    customer: "AroTech Solutions",
    owner: "Miora Randria",
    createdAt: "2026-11-10",
    validUntil: "2026-11-30",
    status: "Accepté",
    taxRate: 0,
    lines: [
      {
        id: "L-DV-021-1",
        description: "Audit cybersécurité",
        quantity: 1,
        unitPrice: 12_800_000,
      },
      {
        id: "L-DV-021-2",
        description: "Formation sécurité informatique",
        quantity: 1,
        unitPrice: 5_600_000,
      },
    ],
  },
  {
    id: "DV-DEMO-020",
    customer: "MadaLogistique",
    owner: "Miora Randria",
    createdAt: "2026-11-08",
    validUntil: "2026-11-22",
    status: "Envoyé",
    taxRate: 0,
    lines: [
      {
        id: "L-DV-020-1",
        description: "Migration cloud",
        quantity: 1,
        unitPrice: 14_800_000,
      },
    ],
  },
  {
    id: "DV-DEMO-019",
    customer: "Fianatra Éducation",
    owner: "Hery Andrianina",
    createdAt: "2026-11-06",
    validUntil: "2026-11-20",
    status: "Brouillon",
    taxRate: 0,
    lines: [
      {
        id: "L-DV-019-1",
        description: "Lenovo ThinkPad E14",
        quantity: 4,
        unitPrice: 5_700_000,
      },
    ],
  },
  {
    id: "DV-DEMO-018",
    customer: "Agrisud",
    owner: "Hery Andrianina",
    createdAt: "2026-10-29",
    validUntil: "2026-11-12",
    status: "Refusé",
    taxRate: 0,
    lines: [
      {
        id: "L-DV-018-1",
        description: "Firewall FortiGate 60F",
        quantity: 1,
        unitPrice: 8_750_000,
      },
    ],
  },
];

export const initialInvoices: InvoiceRecord[] = [
  {
    id: "FC-DEMO-014",
    quoteId: "DV-DEMO-021",
    customer: "AroTech Solutions",
    owner: "Miora Randria",
    issuedAt: "2026-11-11",
    dueAt: "2026-11-25",
    status: "Impayée",
    taxRate: 0,
    lines: [
      {
        id: "L-FC-014-1",
        description: "Audit cybersécurité",
        quantity: 1,
        unitPrice: 12_800_000,
      },
    ],
  },
  {
    id: "FC-DEMO-013",
    customer: "Groupe Vola",
    owner: "Hery Andrianina",
    issuedAt: "2026-11-04",
    dueAt: "2026-11-18",
    status: "Payée",
    taxRate: 0,
    lines: [
      {
        id: "L-FC-013-1",
        description: "Serveur ProLiant ML30",
        quantity: 1,
        unitPrice: 18_400_000,
      },
    ],
  },
  {
    id: "FC-DEMO-012",
    customer: "Agrisud",
    owner: "Hery Andrianina",
    issuedAt: "2026-10-15",
    dueAt: "2026-10-30",
    status: "En retard",
    taxRate: 0,
    lines: [
      {
        id: "L-FC-012-1",
        description: "Firewall FortiGate 60F",
        quantity: 1,
        unitPrice: 8_750_000,
      },
    ],
  },
];

export type StockItem = {
  id: string;
  name: string;
  category: string;
  onHand: number;
  reserved: number;
  minimum: number;
  incoming: number;
  unitCost: number;
  location: string;
  supplier: string;
};

export type StockMovement = {
  id: string;
  itemId: string;
  itemName: string;
  kind: "Entrée" | "Sortie" | "Ajustement";
  quantity: number;
  date: string;
  reason: string;
  owner: string;
};

export const initialStock: StockItem[] = [
  {
    id: "SKU-014",
    name: "Lenovo ThinkPad E14",
    category: "Ordinateurs",
    onHand: 8,
    reserved: 1,
    minimum: 3,
    incoming: 5,
    unitCost: 4_200_000,
    location: "Entrepôt A · A-02",
    supplier: "Tech Distribution",
  },
  {
    id: "SKU-013",
    name: "Firewall FortiGate 60F",
    category: "Cybersécurité",
    onHand: 2,
    reserved: 1,
    minimum: 3,
    incoming: 0,
    unitCost: 6_900_000,
    location: "Entrepôt A · B-01",
    supplier: "Réseaux Pro",
  },
  {
    id: "SKU-012",
    name: "Microsoft 365 Business · licence",
    category: "Logiciels",
    onHand: 17,
    reserved: 4,
    minimum: 6,
    incoming: 10,
    unitCost: 820_000,
    location: "Stock numérique",
    supplier: "Partenaire éditeur",
  },
  {
    id: "SKU-011",
    name: "Switch Aruba 1930 24 ports",
    category: "Réseaux",
    onHand: 1,
    reserved: 0,
    minimum: 2,
    incoming: 4,
    unitCost: 4_900_000,
    location: "Entrepôt B · C-03",
    supplier: "Réseaux Pro",
  },
  {
    id: "SKU-010",
    name: "Serveur ProLiant ML30",
    category: "Serveurs",
    onHand: 0,
    reserved: 0,
    minimum: 1,
    incoming: 2,
    unitCost: 14_600_000,
    location: "Entrepôt A · D-01",
    supplier: "Tech Distribution",
  },
];

export const initialStockMovements: StockMovement[] = [
  {
    id: "MV-DEMO-031",
    itemId: "SKU-014",
    itemName: "Lenovo ThinkPad E14",
    kind: "Entrée",
    quantity: 5,
    date: "2026-11-12T08:45:00",
    reason: "Réception fournisseur · démonstration",
    owner: "Hery Andrianina",
  },
  {
    id: "MV-DEMO-030",
    itemId: "SKU-013",
    itemName: "Firewall FortiGate 60F",
    kind: "Sortie",
    quantity: 1,
    date: "2026-11-11T14:20:00",
    reason: "Réservation de commande · démo",
    owner: "Miora Randria",
  },
  {
    id: "MV-DEMO-029",
    itemId: "SKU-011",
    itemName: "Switch Aruba 1930 24 ports",
    kind: "Ajustement",
    quantity: -1,
    date: "2026-11-10T10:15:00",
    reason: "Inventaire tournant · écart fictif",
    owner: "Tiana Rakoto",
  },
];

export type DemoUser = {
  id: string;
  name: string;
  email: string;
  role: "Responsable" | "Commercial";
  status: "Actif · démo" | "Invitation simulée";
};

export const initialDemoUsers: DemoUser[] = [
  {
    id: "USR-DEMO-001",
    name: "Aina Raveloson",
    email: "responsable@pilotix.demo",
    role: "Responsable",
    status: "Actif · démo",
  },
  {
    id: "USR-DEMO-002",
    name: "Miora Randria",
    email: "miora@pilotix.demo",
    role: "Commercial",
    status: "Actif · démo",
  },
];
