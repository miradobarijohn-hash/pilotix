import { useState, type FormEvent } from "react";
import { Sparkles, X } from "lucide-react";
import { api, type ApiError } from "../../api/client";
import { Badge, Button, toast } from "../../components/ui";

type NlResult = { filters: Record<string, string | number | boolean>; explanations: string[]; freeText: string | null };

const LABELS: Record<string, string> = {
  tier: "Palier", stage: "Étape", sector: "Secteur", city: "Ville", hasSignal: "Signal d'achat", consent: "Consentement",
  minQuality: "Qualité ≥", minEmployees: "Effectif ≥", maxEmployees: "Effectif ≤", q: "Texte",
};
/** Filtres que la recherche en langage naturel peut poser (tous restent visibles ici et supprimables). */
export const NL_KEYS = Object.keys(LABELS);

/**
 * PRO-05 — Recherche en langage naturel : la phrase est traduite par le serveur en filtres visibles et modifiables.
 * Rien n'est caché : chaque filtre posé apparaît en pastille et se retire d'un clic.
 */
export function NlSearch({ params, setParams }: { params: URLSearchParams; setParams: (p: URLSearchParams) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [explain, setExplain] = useState<string[]>([]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await api.post<NlResult>("/accounts/nl-search", { query: text.trim() });
      const next = new URLSearchParams();
      for (const [k, v] of Object.entries(r.filters)) next.set(k, String(v));
      if (r.freeText) next.set("q", r.freeText);
      setParams(next);
      setExplain(r.explanations);
      if (!Object.keys(r.filters).length && !r.freeText) toast.info("Aucun critère reconnu : reformulez votre demande.");
    } catch (err) {
      toast.error((err as ApiError).userMessage);
    } finally {
      setBusy(false);
    }
  };

  const active = NL_KEYS.filter((k) => params.get(k));
  const remove = (k: string) => {
    const next = new URLSearchParams(params);
    next.delete(k);
    setParams(next);
  };

  return (
    <div className="stack-sm">
      <form className="toolbar" onSubmit={submit} role="search" aria-label="Recherche en langage naturel">
        <input
          className="input grow"
          aria-label="Décrivez les prospects recherchés"
          placeholder="Ex. : les leads chauds de Toamasina dans la logistique"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" size="sm" icon={<Sparkles />} loading={busy}>
          Traduire en filtres
        </Button>
      </form>
      {(active.length > 0 || explain.length > 0) && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }} aria-live="polite">
          {active.map((k) => (
            <Badge key={k} tone="info">
              {LABELS[k]} : {params.get(k) === "true" ? "oui" : params.get(k)}
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={`Retirer le filtre ${LABELS[k]}`} onClick={() => remove(k)}>
                <X size={12} />
              </button>
            </Badge>
          ))}
          {explain.length > 0 && <span className="muted xs">Compris : {explain.join(" · ")}</span>}
        </div>
      )}
    </div>
  );
}
