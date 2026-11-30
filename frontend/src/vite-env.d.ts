/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL du backend si le frontend n'est pas servi derrière le même domaine (laisser vide avec le proxy). */
  readonly VITE_API_URL?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
