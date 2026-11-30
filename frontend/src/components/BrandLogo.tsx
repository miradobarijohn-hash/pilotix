import { useTheme } from "../lib/theme";

/** Logo complet adapté au thème (texte violet sur fond clair, texte lavande sur fond sombre). */
export function BrandLogo({ height = 36, forceDark }: { height?: number; forceDark?: boolean }) {
  const { resolved } = useTheme();
  const dark = forceDark || resolved === "dark";
  return <img src={dark ? "/logo-full-dark.svg" : "/logo-full.svg"} alt="Pilotix" style={{ height, width: "auto" }} />;
}
