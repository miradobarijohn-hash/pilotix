import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Activity, BarChart3, Boxes, Cpu, LayoutDashboard, MailCheck, Microscope, Scale, Tags } from "lucide-react";
import { PageHeader, Tabs } from "../../components/ui";
import { useAuth } from "../../auth/AuthProvider";
import { LabOverview } from "./lab/Overview";
import { ModelsList } from "./lab/Models";
import { ModelDetailView } from "./lab/ModelDetail";
import { DriftTab } from "./lab/Drift";
import { FairnessTab } from "./lab/Fairness";
import { ExplainTab } from "./lab/Explain";
import { ClassifierTab, MessageQualityTab } from "./lab/Quality";
import { LlmUsageTab } from "./lab/LlmUsage";

/** Sous-pages du laboratoire : chaque onglet a son URL (/labo/modeles, /labo/derive…), partageable. */
const SECTIONS = [
  { key: "", label: "Vue d'ensemble", icon: <LayoutDashboard size={15} /> },
  { key: "modeles", label: "Modèles", icon: <Boxes size={15} /> },
  { key: "derive", label: "Dérive", icon: <Activity size={15} /> },
  { key: "equite", label: "Équité", icon: <Scale size={15} /> },
  { key: "explications", label: "Explications", icon: <Microscope size={15} /> },
  { key: "reponses", label: "Classifieur de réponses", icon: <Tags size={15} /> },
  { key: "messages", label: "Qualité des messages", icon: <MailCheck size={15} /> },
  { key: "llm", label: "Usage du LLM", icon: <Cpu size={15} /> },
];

export default function LabPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const seg = location.pathname.replace(/^\/labo\/?/, "").split("/")[0] ?? "";
  const current = SECTIONS.some((s) => s.key === seg) ? seg : "";

  return (
    <div className="stack" style={{ gap: 18 }}>
      <PageHeader
        title="Laboratoire IA"
        icon={<BarChart3 size={22} color="var(--primary)" />}
        subtitle={
          user?.role === "evaluateur"
            ? "Évaluation des modèles de scoring, de leur équité, de leur dérive et des autres usages de l'IA, en lecture seule."
            : "Évaluation des modèles de scoring, de leur équité, de leur dérive et des autres usages de l'IA."
        }
      />
      <Tabs items={SECTIONS} value={current} onChange={(k) => navigate(k ? `/labo/${k}` : "/labo")} className="sub-nav no-shrink" />
      <Routes>
        <Route index element={<LabOverview />} />
        <Route path="modeles" element={<ModelsList />} />
        <Route path="modeles/:id" element={<ModelDetailView />} />
        <Route path="derive" element={<DriftTab />} />
        <Route path="equite" element={<FairnessTab />} />
        <Route path="explications" element={<ExplainTab />} />
        <Route path="reponses" element={<ClassifierTab />} />
        <Route path="messages" element={<MessageQualityTab />} />
        <Route path="llm" element={<LlmUsageTab />} />
        <Route path="*" element={<Navigate to="/labo" replace />} />
      </Routes>
    </div>
  );
}
