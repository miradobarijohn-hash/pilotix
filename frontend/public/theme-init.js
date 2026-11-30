// Applique le thème avant le premier rendu (évite un flash clair/sombre). Fichier séparé : compatible CSP sans « unsafe-inline ».
(function () {
  try {
    var t = localStorage.getItem("pilotix.theme") || "system";
    var dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch (e) {
    /* stockage indisponible */
  }
})();
