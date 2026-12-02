import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const EMAIL = process.env.PILOTIX_EMAIL ?? "responsable@nexatech.example";
const PASSWORD = process.env.PILOTIX_PASSWORD ?? "";

async function login(page: Page) {
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").fill(EMAIL);
  await page.getByLabel("Mot de passe").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("Tableau de bord").first()).toBeVisible();
}

test("la page de connexion n'a aucune violation d'accessibilité WCAG 2.1 AA", async ({ page }) => {
  await page.goto("/connexion");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
});

// --- Mise en ligne : pages publiques, référencement, cookies, 404, mobile -------------------------------------------
const PUBLIC_PAGES = ["/accueil", "/confidentialite", "/conditions", "/connexion", "/mot-de-passe/oublie"];

test.describe("pages publiques", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} : accessible, sans défilement horizontal, avec titre et description`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await page.title()).not.toBe("");
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{40,}/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test("l'accueil propose un appel à l'action clair", async ({ page }) => {
    await page.goto("/accueil");
    await expect(page.getByRole("link", { name: "Se connecter" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Demander une démonstration/ })).toHaveAttribute("href", /^mailto:/);
  });

  test("les liens internes des pages publiques ne sont pas cassés", async ({ page }) => {
    const seen = new Set<string>();
    const queue = ["/accueil"];
    while (queue.length) {
      const url = queue.shift()!;
      if (seen.has(url)) continue;
      seen.add(url);
      await page.goto(url);
      await expect(page.locator("#t404"), `${url} mène à une page 404`).toHaveCount(0);
      for (const href of await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") ?? ""))) {
        if (href.startsWith("/") && !href.startsWith("//")) queue.push(href.split("#")[0] || url);
      }
    }
  });

  test("bandeau de cookies : refuser le masque et il reste masqué", async ({ page }) => {
    await page.goto("/accueil");
    const banner = page.getByRole("dialog", { name: /Cookies/ });
    await expect(banner).toBeVisible();
    await page.getByRole("button", { name: "Refuser" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(banner).toHaveCount(0);
  });

  test("une adresse inconnue affiche la page 404 personnalisée", async ({ page }) => {
    await page.goto("/cette-page-n-existe-pas");
    await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Retour à l'accueil" })).toBeVisible();
  });

  test("référencement : robots.txt et sitemap.xml sont servis", async ({ request }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.ok()).toBeTruthy();
    expect(await robots.text()).toContain("User-agent");
    const sitemap = await request.get("/sitemap.xml");
    // Le sitemap n'existe que si VITE_SITE_URL est défini au build.
    if (sitemap.ok()) expect(await sitemap.text()).toContain("/accueil");
  });

  test("formulaire de connexion : e-mail invalide signalé avant l'envoi", async ({ page }) => {
    await page.goto("/connexion");
    await page.getByLabel("Adresse e-mail").fill("pas-un-email");
    await page.getByLabel("Mot de passe").first().fill("abc");
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText("semble invalide")).toBeVisible();
  });
});

const PAGES = ["/", "/prospects", "/clients", "/pipeline", "/devis", "/facturation", "/stock", "/messages", "/inbox", "/sequences",
  "/scoring", "/labo", "/conformite", "/audit", "/analyses", "/demo", "/a-propos"];

test.describe("parcours connecté", () => {
  test.skip(!PASSWORD, "PILOTIX_PASSWORD non défini : tests connectés ignorés");

  test("R14 — aucune page ne défile horizontalement (la largeur de test mobile est 390 px)", async ({ page }) => {
    await login(page);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `défilement horizontal sur ${path}`).toBeLessThanOrEqual(1);
    }
  });

  test("axe-core : pages principales sans violation sérieuse ou critique", async ({ page }) => {
    await login(page);
    for (const path of ["/", "/prospects", "/messages", "/labo", "/conformite", "/a-propos"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${path}: ${v.id}`)).toEqual([]);
    }
  });

  test("la touche ? ouvre l'aide des raccourcis et Échap la ferme", async ({ page }) => {
    await login(page);
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: /Raccourcis clavier/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("recherche en langage naturel : la phrase devient des filtres visibles", async ({ page }) => {
    await login(page);
    await page.goto("/prospects");
    await page.getByLabel("Décrivez les prospects recherchés").fill("les leads chauds dans la logistique");
    await page.getByRole("button", { name: "Traduire en filtres" }).click();
    await expect(page.getByText("Palier : chaud")).toBeVisible();
    await expect(page.getByText("Secteur : Logistique")).toBeVisible();
  });
});
