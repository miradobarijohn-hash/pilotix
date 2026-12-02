import { useEffect } from "react";
import { SITE } from "../config/site";

type Meta = { title: string; description?: string; path?: string; noindex?: boolean };

function setTag(selector: string, attr: "content" | "href", value: string, create?: () => HTMLElement) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el && create) {
    el = create();
    document.head.appendChild(el);
  }
  el?.setAttribute(attr, value);
}
const meta = (name: string, key: "name" | "property" = "name") => () => {
  const m = document.createElement("meta");
  m.setAttribute(key, name);
  return m;
};

/** Titre, description, page canonique, aperçu de partage et consigne aux moteurs de recherche, par page. */
export function applyMeta({ title, description = SITE.description, path, noindex }: Meta) {
  const full = title.includes(SITE.name) ? title : `${title} · ${SITE.name}`;
  document.title = full;
  setTag('meta[name="description"]', "content", description, meta("description"));
  setTag('meta[property="og:title"]', "content", full, meta("og:title", "property"));
  setTag('meta[property="og:description"]', "content", description, meta("og:description", "property"));
  setTag('meta[name="twitter:title"]', "content", full, meta("twitter:title"));
  setTag('meta[name="twitter:description"]', "content", description, meta("twitter:description"));
  setTag('meta[name="robots"]', "content", noindex ? "noindex, nofollow" : "index, follow", meta("robots"));
  if (path !== undefined && SITE.url) {
    const url = `${SITE.url}${path}`;
    setTag('link[rel="canonical"]', "href", url, () => {
      const l = document.createElement("link");
      l.rel = "canonical";
      return l;
    });
    setTag('meta[property="og:url"]', "content", url, meta("og:url", "property"));
  }
}

export function usePageMeta(m: Meta) {
  useEffect(() => {
    applyMeta(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.title, m.description, m.path, m.noindex]);
}

/** Les pages de l'application (derrière la connexion) ne doivent pas être indexées. */
export function setRobots(noindex: boolean) {
  setTag('meta[name="robots"]', "content", noindex ? "noindex, nofollow" : "index, follow", meta("robots"));
}
