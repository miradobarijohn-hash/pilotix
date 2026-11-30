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
