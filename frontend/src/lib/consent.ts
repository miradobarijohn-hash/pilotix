import { useSyncExternalStore } from "react";
import { SITE } from "../config/site";

const KEY = "pilotix.consent";
const MAX_AGE_MS = 183 * 24 * 3600 * 1000; // le choix est redemandé après 6 mois
export type Consent = { analytics: boolean; at: string; v: 1 };

let version = 0;
let memory: Consent | null | undefined; // repli si le stockage du navigateur est indisponible (navigation privée)
let listeners: Array<() => void> = [];
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

export function readConsent(): Consent | null {
  if (memory !== undefined) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Consent;
    return Date.now() - new Date(c.at).getTime() > MAX_AGE_MS ? null : c;
  } catch {
    return null;
  }
}

export function saveConsent(analytics: boolean) {
  const c: Consent = { analytics, at: new Date().toISOString(), v: 1 };
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
    memory = undefined;
  } catch {
    memory = c;
  }
  applyAnalytics();
  emit();
}

export function resetConsent() {
  memory = undefined;
  try {
    localStorage.removeItem(KEY);
  } catch {
    memory = null;
  }
  applyAnalytics();
  emit();
}

export function useConsent(): Consent | null {
  useSyncExternalStore(
    (cb) => {
      listeners.push(cb);
      return () => {
        listeners = listeners.filter((l) => l !== cb);
      };
    },
    () => version,
  );
  return readConsent();
}

/**
 * Mesure d'audience : le script n'est ajouté qu'après un « Accepter » explicite et seulement si une adresse est configurée
 * (VITE_ANALYTICS_SRC). Un refus, ou l'absence de choix, ne charge rien et ne dépose aucun traceur.
 */
export function applyAnalytics() {
  if (!SITE.analyticsSrc) return;
  const existing = document.getElementById("pilotix-analytics");
  if (readConsent()?.analytics) {
    if (existing) return;
    const s = document.createElement("script");
    s.id = "pilotix-analytics";
    s.defer = true;
    s.src = SITE.analyticsSrc;
    if (SITE.analyticsDomain) s.setAttribute("data-domain", SITE.analyticsDomain);
    document.head.appendChild(s);
  } else {
    existing?.remove();
  }
}
