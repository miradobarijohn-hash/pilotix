// Vérifie qu'aucune clé secrète n'a été embarquée dans le site construit (dossier dist).
// Tout ce qui se trouve dans dist est lisible par n'importe quel visiteur : les clés restent dans le backend.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const DIST = new URL("../dist", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
if (!existsSync(DIST)) {
  console.log("check-secrets : pas de dossier dist, rien à vérifier.");
  process.exit(0);
}
const PATTERNS = [
  ["clé Google/Gemini", /AIza[0-9A-Za-z_-]{30,}/],
  ["clé Brevo", /xkeysib-[0-9a-f-]{20,}/i],
  ["clé API (sk-…)", /\bsk-[A-Za-z0-9_-]{20,}/],
  ["jeton GitHub", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["clé privée", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["adresse de base de données", /postgres(?:ql)?(?:\+\w+)?:\/\/[^\s"']+:[^\s"']+@/],
  ["variable secrète nommée", /\b(?:JWT_SECRET|CRON_SECRET|BREVO_API_KEY|GEMINI_API_KEY|DATABASE_URL|REDIS_URL)\s*[:=]\s*["'][^"']{8,}/],
];
const TEXT = /\.(js|mjs|css|html|json|txt|xml|webmanifest|map|svg)$/i;
const hits = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (TEXT.test(name)) {
      const text = readFileSync(p, "utf8");
      for (const [label, re] of PATTERNS) if (re.test(text)) hits.push(`${label} dans ${p.replace(DIST, "dist")}`);
    }
  }
};
walk(DIST);
if (hits.length) {
  console.error("SECRETS TROUVÉS dans le site construit :\n- " + hits.join("\n- "));
  process.exit(1);
}
console.log("check-secrets : aucune clé secrète dans dist (OK).");
