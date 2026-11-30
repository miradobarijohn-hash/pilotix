import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock3,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Panel, StatusBadge } from "./Shared";
import { demoConversations } from "../data/relationship-demo";
import { analyzeDemoIntent } from "../lib/intent-analysis";

type Props = {
  onDetail: (title: string, rows: [string, string][]) => void;
};

type ChannelFilter = "Tous" | "Courriel" | "WhatsApp";

export default function ClientConversations({ onDetail }: Props) {
  const [activeId, setActiveId] = useState(demoConversations[0]?.id ?? "");
  const [channel, setChannel] = useState<ChannelFilter>("Tous");
  const [syncMessage, setSyncMessage] = useState(
    "Aucune synchronisation réelle",
  );
  const [reviewed, setReviewed] = useState<string[]>([]);
  const active =
    demoConversations.find((thread) => thread.id === activeId) ??
    demoConversations[0];
  const lastIncoming = [...(active?.messages ?? [])]
    .reverse()
    .find((message) => message.direction === "Entrant");
  const [analysisText, setAnalysisText] = useState(lastIncoming?.body ?? "");
  useEffect(() => {
    setAnalysisText(lastIncoming?.body ?? "");
  }, [activeId]);
  const analysis = useMemo(
    () => analyzeDemoIntent(analysisText),
    [analysisText],
  );
  const visibleThreads = demoConversations.filter(
    (thread) => channel === "Tous" || thread.channel === channel,
  );
  const isReviewed = reviewed.includes(activeId);

  return (
    <>
      <div className="conversation-sync-banner">
        <div className="sync-banner-icon">
          <RefreshCw size={15} />
        </div>
        <div>
          <b>Boîte de réception unifiée · mode démonstration</b>
          <small>
            {syncMessage} · les canaux réels seront connectés après validation
            du consentement et du backend.
          </small>
        </div>
        <div className="sync-channel-chips">
          <span>
            <Mail size={12} /> Courriel démo
          </span>
          <span>
            <MessageCircle size={12} /> WhatsApp démo
          </span>
        </div>
        <button
          className="button"
          onClick={() => setSyncMessage("Synchronisation simulée à l’instant")}
        >
          <RefreshCw size={13} /> Simuler la synchronisation
        </button>
      </div>
      <div className="conversation-layout">
        <Panel
          className="inbox-panel"
          title="Conversations"
          hint={`${visibleThreads.length} fils fictifs`}
        >
          <div className="conversation-filter">
            {(["Tous", "Courriel", "WhatsApp"] as const).map((item) => (
              <button
                key={item}
                className={channel === item ? "active" : ""}
                onClick={() => {
                  setChannel(item);
                  const firstVisible = demoConversations.find(
                    (thread) => item === "Tous" || thread.channel === item,
                  );
                  if (firstVisible) setActiveId(firstVisible.id);
                }}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="thread-list">
            {visibleThreads.map((thread) => {
              const message = [...thread.messages]
                .reverse()
                .find((item) => item.direction === "Entrant");
              return (
                <button
                  key={thread.id}
                  className={`thread-item ${thread.id === activeId ? "active" : ""}`}
                  onClick={() => setActiveId(thread.id)}
                >
                  <span className="thread-avatar">
                    {thread.company.slice(0, 1)}
                  </span>
                  <span className="thread-content">
                    <span className="thread-company">
                      <b>{thread.company}</b>
                      <small>{thread.updatedAt}</small>
                    </span>
                    <span className="thread-excerpt">{message?.body}</span>
                    <span className="thread-meta">
                      {thread.channel} · {thread.contact}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="inbox-demo-note">
            <ShieldCheck size={13} /> Extraits fictifs, sans connexion à une
            messagerie.
          </div>
        </Panel>

        <Panel
          className="conversation-panel"
          title={active?.company ?? "Conversation"}
          hint={`${active?.contact ?? ""} · ${active?.channel ?? ""} · fil de démonstration`}
          action={
            active && (
              <button
                className="text-button"
                onClick={() =>
                  onDetail(active.company, [
                    ["Contact", active.contact],
                    ["Canal simulé", active.channel],
                    ["Identifiant de compte", active.clientId],
                    ["État de connexion", "Aucune synchronisation réelle"],
                  ])
                }
              >
                Fiche client
              </button>
            )
          }
        >
          <div className="conversation-thread-head">
            <span className="thread-channel-mark">
              {active?.channel === "WhatsApp" ? (
                <MessageCircle size={13} />
              ) : (
                <Mail size={13} />
              )}
            </span>
            <span>
              <b>{active?.company}</b>
              <small>
                Contact de démonstration · aucune synchronisation active
              </small>
            </span>
            <StatusBadge tone="blue">{active?.channel}</StatusBadge>
          </div>
          <div className="message-stream">
            {(active?.messages ?? []).map((message) => (
              <div
                className={`chat-message ${message.direction === "Entrant" ? "incoming" : "outgoing"}`}
                key={message.id}
              >
                <small>
                  {message.direction === "Entrant"
                    ? active?.contact
                    : "Équipe commerciale"}{" "}
                  · {message.time}
                </small>
                <p>{message.body}</p>
              </div>
            ))}
          </div>
          <div className="conversation-test-input">
            <label htmlFor="intent-test-text">
              Texte observé pour l’analyse automatique (démo)
            </label>
            <textarea
              id="intent-test-text"
              value={analysisText}
              onChange={(event) => setAnalysisText(event.target.value)}
              rows={3}
              placeholder="Extrait fictif ou anonymisé uniquement…"
            />
            <small>
              L’analyse locale se met à jour pendant la saisie. N’y collez pas
              d’informations client réelles.
            </small>
          </div>
        </Panel>

        <Panel
          className="intent-panel"
          title="Intention détectée"
          hint="Analyse par règles illustratives, pas par un vrai modèle IA."
          action={<Sparkles size={15} className="teal-icon" />}
        >
          <div className="intent-status">
            <span
              className={`intent-signal ${analysis.sentiment === "À surveiller" ? "warning" : analysis.sentiment === "Positif" ? "positive" : "neutral"}`}
            >
              <Sparkles size={14} />
            </span>
            <StatusBadge
              tone={
                analysis.sentiment === "À surveiller"
                  ? "amber"
                  : analysis.sentiment === "Positif"
                    ? "green"
                    : "blue"
              }
            >
              {analysis.intent}
            </StatusBadge>
          </div>
          <div className="intent-metric-grid">
            <div>
              <small>Sentiment simulé</small>
              <b>{analysis.sentiment}</b>
            </div>
            <div>
              <small>Urgence détectée</small>
              <b>{analysis.urgency}</b>
            </div>
            <div>
              <small>Confiance indicative</small>
              <b>{analysis.confidence}%</b>
            </div>
          </div>
          <div className="intent-evidence">
            <b>
              <AlertTriangle size={12} /> Indice dans le texte
            </b>
            <p>{analysis.evidence}</p>
            <small>
              Le commercial doit vérifier le contexte avant toute action.
            </small>
          </div>
          <div className="intent-action">
            <small>Prochaine action suggérée</small>
            <p>{analysis.nextAction}</p>
          </div>
          <button
            className={`button ${isReviewed ? "" : "primary"} review-button`}
            onClick={() =>
              setReviewed((items) =>
                isReviewed
                  ? items.filter((id) => id !== activeId)
                  : [...items, activeId],
              )
            }
          >
            {isReviewed ? (
              <>
                <Check size={13} /> Vérifié par le commercial
              </>
            ) : (
              "Marquer comme vérifié"
            )}
          </button>
          <div className="governance-disclaimer">
            <ShieldCheck size={13} />
            <span>
              Vérifier le consentement, la provenance, l’accès et la durée de
              conservation avant de connecter de vraies conversations.
            </span>
          </div>
        </Panel>
      </div>
      <div className="page-footnote">
        <Clock3 size={13} /> Les messages, détections, canaux et horodatages de
        cette maquette sont fictifs et restent dans le navigateur.
      </div>
    </>
  );
}
