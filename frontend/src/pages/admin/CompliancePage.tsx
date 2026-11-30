import { BookOpenCheck, Bot, ClipboardCheck, FileLock2, Hourglass, ListX, Minimize2, UserCheck } from "lucide-react";
import { useAuth } from "../../auth/AuthProvider";
import { Callout, PageHeader, Tabs, useTabParam } from "../../components/ui";
import { RegisterTab } from "./compliance/Register";
import { ConsentsTab, RequestsTab, SuppressionTab } from "./compliance/People";
import { AiUsageTab, MinimizationTab, RetentionTab } from "./compliance/Data";
import { ImpactTab } from "./compliance/Impact";
import "../insights/insights.css";
import "./admin.css";

export default function CompliancePage() {
  const { isManager, user } = useAuth();
  const [tab, setTab] = useTabParam("registre");
  const tabs = [
    { key: "registre", label: "Registre", icon: <BookOpenCheck size={15} /> },
    { key: "consentements", label: "Consentements", icon: <UserCheck size={15} /> },
    { key: "demandes", label: "Demandes des personnes", icon: <FileLock2 size={15} />, hidden: !isManager },
    { key: "exclusions", label: "Liste d'exclusion", icon: <ListX size={15} />, hidden: !isManager },
    { key: "conservation", label: "Conservation", icon: <Hourglass size={15} />, hidden: !isManager },
    { key: "minimisation", label: "Minimisation", icon: <Minimize2 size={15} /> },
    { key: "ia", label: "Transparence IA", icon: <Bot size={15} /> },
    { key: "impact", label: "Analyse d'impact", icon: <ClipboardCheck size={15} /> },
  ];
  const active = tabs.find((t) => t.key === tab && !t.hidden)?.key ?? "registre";

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Conformité"
        subtitle="Protection des données personnelles (loi malgache n° 2014-038 et bonnes pratiques RGPD) : registre, droits des personnes, conservation et transparence sur l'IA."
      />
      {user?.role === "evaluateur" && (
        <Callout tone="info">Lecture seule : les noms des contacts sont pseudonymisés ; les demandes, exclusions et purges sont réservées au Responsable.</Callout>
      )}
      <Tabs items={tabs} value={active} onChange={setTab} className="no-shrink" />
      {active === "registre" && <RegisterTab />}
      {active === "consentements" && <ConsentsTab />}
      {active === "demandes" && <RequestsTab />}
      {active === "exclusions" && <SuppressionTab />}
      {active === "conservation" && <RetentionTab />}
      {active === "minimisation" && <MinimizationTab />}
      {active === "ia" && <AiUsageTab />}
      {active === "impact" && <ImpactTab />}
    </div>
  );
}
