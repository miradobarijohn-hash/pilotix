import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

/** Pages publiques à référencer. Les pages de l'application (derrière la connexion) restent hors du plan du site. */
const PUBLIC_PATHS = ["/accueil", "/confidentialite", "/conditions"];

/**
 * Injecte l'adresse publique (VITE_SITE_URL) dans index.html (page canonique, aperçu de partage) et génère
 * robots.txt et sitemap.xml au moment du build. Sans VITE_SITE_URL, le sitemap est omis (il exige des adresses absolues).
 */
function siteFiles(siteUrl: string): Plugin {
  const base = siteUrl.replace(/\/$/, "");
  return {
    name: "pilotix-site-files",
    transformIndexHtml: (html) => html.replaceAll("__SITE_URL__", base),
    generateBundle() {
      const robots = [
        "User-agent: *",
        "Allow: /accueil",
        "Allow: /confidentialite",
        "Allow: /conditions",
        "Disallow: /api/",
        "Disallow: /connexion",
        "Disallow: /mot-de-passe/",
        "Disallow: /activation",
        "Disallow: /",
        ...(base ? ["", `Sitemap: ${base}/sitemap.xml`] : []),
        "",
      ].join("\n");
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robots });
      if (!base) {
        this.warn("VITE_SITE_URL n'est pas défini : sitemap.xml n'est pas généré.");
        return;
      }
      const day = new Date().toISOString().slice(0, 10);
      const urls = PUBLIC_PATHS.map((p) => `  <url><loc>${base}${p}</loc><lastmod>${day}</lastmod></url>`).join("\n");
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
    },
  };
}

// En développement, /api est relayé vers le backend : même origine, donc le cookie de session
// (httpOnly, SameSite=Lax, chemin /api/v1/auth) fonctionne sans CORS.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.API_PROXY_TARGET || "http://localhost:8000";
  return {
    plugins: [react(), siteFiles(env.VITE_SITE_URL ?? process.env.VITE_SITE_URL ?? "")],
    server: {
      host: "0.0.0.0",
      port: 3000,
      proxy: { "/api": { target, changeOrigin: true }, "/health": { target, changeOrigin: true } },
    },
    preview: { host: "0.0.0.0", port: 3000, proxy: { "/api": { target, changeOrigin: true } } },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            d3: ["d3", "d3-transition"],
            query: ["@tanstack/react-query"],
          },
        },
      },
    },
  };
});
