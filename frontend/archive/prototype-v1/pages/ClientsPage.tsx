import { useState } from "react";
import { Building2, MessageCircle, Target } from "lucide-react";
import { PageTitle } from "../components/Shared";
import type { Period, Role } from "../data/demo";
import type { IdealCustomerProfile } from "../data/relationship-demo";
import ClientDirectory from "../components/ClientDirectory";
import ClientConversations from "../components/ClientConversations";
import IcpProfilesPanel from "../components/IcpProfilesPanel";

type Props = {
  role: Role;
  period: Period;
  onDetail: (title: string, rows: [string, string][]) => void;
  icpProfiles: IdealCustomerProfile[];
  setIcpProfiles: (profiles: IdealCustomerProfile[]) => void;
};

type Section = "Portefeuille" | "Conversations" | "Profil idéal";

export default function ClientsPage({
  role,
  onDetail,
  icpProfiles,
  setIcpProfiles,
}: Props) {
  const [section, setSection] = useState<Section>("Portefeuille");
  const tabs: { label: Section; icon: typeof Building2 }[] = [
    { label: "Portefeuille", icon: Building2 },
    { label: "Conversations", icon: MessageCircle },
    { label: "Profil idéal", icon: Target },
  ];
  return (
    <>
      <PageTitle
        eyebrow="RELATION CLIENT"
        title="Clients"
        subtitle="Gérez le portefeuille, comprenez les échanges et formalisez les critères de vos clients idéaux."
      />
      <div
        className="relationship-tabs"
        role="tablist"
        aria-label="Sous-parcours clients"
      >
        {tabs.map(({ label, icon: Icon }) => (
          <button
            key={label}
            role="tab"
            aria-selected={section === label}
            className={section === label ? "active" : ""}
            onClick={() => setSection(label)}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      {section === "Portefeuille" && (
        <ClientDirectory
          role={role}
          icpProfiles={icpProfiles}
          onDetail={onDetail}
        />
      )}
      {section === "Conversations" && (
        <ClientConversations onDetail={onDetail} />
      )}
      {section === "Profil idéal" && (
        <IcpProfilesPanel
          profiles={icpProfiles}
          onProfilesChange={setIcpProfiles}
          onDetail={onDetail}
        />
      )}
    </>
  );
}
