/**
 * Informations publiques du site (pages légales, métadonnées, contact).
 * Aucune valeur secrète ici : tout ce qui est préfixé VITE_ est visible par n'importe quel visiteur.
 * Les clés (Gemini, Brevo, Cloudinary, base de données…) restent exclusivement dans le backend.
 */
const env = import.meta.env as Record<string, string | undefined>;
const TODO = "à renseigner";

export const SITE = {
  name: "Pilotix",
  tagline: "Pilotage commercial et prospection assistée par l'IA",
  description:
    "Pilotix réunit gestion commerciale et prospection assistée par l'IA : scoring expliqué, messages sourcés relus par un humain, séquences, devis, factures et conformité.",
  /** Adresse publique du site, sans « / » final (sert au sitemap, aux liens partagés et à la page canonique). */
  url: (env.VITE_SITE_URL ?? "").replace(/\/$/, ""),
  company: env.VITE_COMPANY_NAME ?? "NexaTech Solutions",
  address: env.VITE_COMPANY_ADDRESS ?? "Antananarivo, Madagascar",
  contactEmail: env.VITE_CONTACT_EMAIL ?? "contact@nexatech.example",
  dataEmail: env.VITE_DATA_EMAIL ?? env.VITE_CONTACT_EMAIL ?? "contact@nexatech.example",
  nif: env.VITE_COMPANY_NIF ?? TODO,
  stat: env.VITE_COMPANY_STAT ?? TODO,
  rcs: env.VITE_COMPANY_RCS ?? TODO,
  host: env.VITE_HOST_NAME ?? TODO,
  /** Mesure d'audience facultative (Plausible, Umami…) : chargée seulement après consentement. */
  analyticsSrc: env.VITE_ANALYTICS_SRC ?? "",
  analyticsDomain: env.VITE_ANALYTICS_DOMAIN ?? "",
  updated: "1er décembre 2026",
} as const;

export const demoMailto = () =>
  `mailto:${SITE.contactEmail}?subject=${encodeURIComponent("Demande de démonstration Pilotix")}&body=${encodeURIComponent(
    "Bonjour,\n\nJe souhaite une démonstration de Pilotix.\n\nNom :\nEntreprise :\nTéléphone :\n",
  )}`;
