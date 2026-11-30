import { FileText, ReceiptText, ShoppingCart } from "lucide-react";

type Props = {
  active: "ventes" | "devis" | "facturation";
  onNavigate: (path: string) => void;
};

const tabs = [
  { id: "ventes", label: "Ventes", path: "/ventes", icon: ShoppingCart },
  { id: "devis", label: "Devis", path: "/devis", icon: FileText },
  {
    id: "facturation",
    label: "Facturation",
    path: "/facturation",
    icon: ReceiptText,
  },
] as const;

export default function SalesSectionTabs({ active, onNavigate }: Props) {
  return (
    <div
      className="relationship-tabs sales-section-tabs"
      role="tablist"
      aria-label="Sous-parcours des ventes"
    >
      {tabs.map(({ id, label, path, icon: Icon }) => (
        <button
          key={id}
          role="tab"
          aria-selected={active === id}
          className={active === id ? "active" : ""}
          onClick={() => onNavigate(path)}
        >
          <Icon size={14} /> {label}
        </button>
      ))}
    </div>
  );
}
