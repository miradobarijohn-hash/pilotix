import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// En développement, /api est relayé vers le backend : même origine, donc le cookie de session
// (httpOnly, SameSite=Lax, chemin /api/v1/auth) fonctionne sans CORS.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.API_PROXY_TARGET || "http://localhost:8000";
  return {
    plugins: [react()],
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
