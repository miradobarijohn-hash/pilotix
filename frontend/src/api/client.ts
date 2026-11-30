/**
 * Client HTTP de l'API Pilotix.
 *
 * - Jeton d'accès (15 min) gardé en mémoire uniquement, jamais dans le stockage du navigateur.
 * - Session longue : cookie httpOnly « pilotix_refresh » (chemin /api/v1/auth), renouvelé par POST /auth/refresh
 *   avec l'en-tête X-Requested-With: pilotix (protection CSRF exigée par le backend).
 * - Sur 401, une seule tentative de renouvellement partagée entre toutes les requêtes en vol, puis rejeu.
 * - Les erreurs suivent la RFC 9457 (application/problem+json) : title, detail, code, errors[].
 */

const ORIGIN = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
export const API_BASE = `${ORIGIN}/api/v1`;

export type FieldError = { field: string; message: string };

export class ApiError extends Error {
  status: number;
  title: string;
  detail?: string;
  code?: string;
  errors: FieldError[];
  body: unknown;
  constructor(status: number, body: Record<string, unknown> | null) {
    const title = (body?.title as string) || (status === 0 ? "Serveur injoignable" : "Erreur");
    const detail = (body?.detail as string) || undefined;
    super(detail || title);
    this.status = status;
    this.title = title;
    this.detail = detail;
    this.code = body?.code as string | undefined;
    const raw = (body?.errors as unknown[]) || [];
    this.errors = raw.map((e) => {
      const item = e as Record<string, unknown>;
      const loc = item.loc as unknown[] | undefined;
      return {
        field: (item.field as string) || (loc ? String(loc[loc.length - 1]) : ""),
        message: (item.message as string) || (item.msg as string) || "Valeur invalide",
      };
    });
    this.body = body;
  }
  /** Message lisible pour l'utilisateur. */
  get userMessage(): string {
    if (this.status === 0) return "Le serveur ne répond pas. Vérifiez votre connexion ou réessayez dans un instant.";
    return this.detail && this.detail !== this.title ? `${this.title} — ${this.detail}` : this.title;
  }
  fieldError(name: string): string | undefined {
    return this.errors.find((e) => e.field === name)?.message;
  }
}

/* ---------- Jeton d'accès ---------- */
let accessToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
let onTokenRefreshed: ((data: TokenResponse) => void) | null = null;

export type TokenResponse = { accessToken: string; tokenType: string; expiresIn: number; user: unknown };

export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function getAccessToken() {
  return accessToken;
}
export function setAuthHandlers(h: { unauthorized: () => void; refreshed: (d: TokenResponse) => void }) {
  onUnauthorized = h.unauthorized;
  onTokenRefreshed = h.refreshed;
}

let refreshing: Promise<boolean> | null = null;

/** Renouvelle la session à partir du cookie. Une seule requête à la fois. */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Requested-With": "pilotix" },
    })
      .then(async (r) => {
        if (!r.ok) return false;
        const data = (await r.json()) as TokenResponse;
        accessToken = data.accessToken;
        onTokenRefreshed?.(data);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

/* ---------- Requêtes ---------- */
export type Query = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

export function toQueryString(query?: Query): string {
  if (!query) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x)));
    else p.append(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

type Options = {
  query?: Query;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** "json" (défaut), "blob" ou "text" */
  as?: "json" | "blob" | "text";
};

async function send(method: string, path: string, opts: Options, retry = true): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}${toQueryString(opts.query)}`, {
      method,
      headers,
      body,
      signal: opts.signal,
      credentials: "include",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, null);
  }
  if (res.status === 401 && retry && !path.startsWith("/auth/login") && !path.startsWith("/auth/refresh")) {
    const ok = await refreshSession();
    if (ok) return send(method, path, opts, false);
    onUnauthorized?.();
  }
  return res;
}

export async function request<T = unknown>(method: string, path: string, opts: Options = {}): Promise<T> {
  const res = await send(method, path, opts);
  if (!res.ok) {
    let body: Record<string, unknown> | null = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    throw new ApiError(res.status, body);
  }
  if (opts.as === "blob") return (await res.blob()) as T;
  if (opts.as === "text") return (await res.text()) as T;
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") || "";
  return (ct.includes("json") ? await res.json() : await res.text()) as T;
}

export const api = {
  get: <T = unknown>(path: string, query?: Query, signal?: AbortSignal) => request<T>("GET", path, { query, signal }),
  post: <T = unknown>(path: string, body?: unknown, query?: Query) => request<T>("POST", path, { body, query }),
  put: <T = unknown>(path: string, body?: unknown) => request<T>("PUT", path, { body }),
  patch: <T = unknown>(path: string, body?: unknown) => request<T>("PATCH", path, { body }),
  del: <T = unknown>(path: string, query?: Query) => request<T>("DELETE", path, { query }),
  upload: <T = unknown>(path: string, form: FormData, query?: Query) => request<T>("POST", path, { form, query }),
};

/** Télécharge un fichier (PDF, CSV, ICS, Markdown) et déclenche l'enregistrement dans le navigateur. */
export async function download(path: string, filename: string, query?: Query) {
  const blob = await request<Blob>("GET", path, { query, as: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Ouvre un PDF dans un nouvel onglet (aperçu). */
export async function openBlob(path: string, query?: Query) {
  const win = window.open("", "_blank");
  const blob = await request<Blob>("GET", path, { query, as: "blob" });
  const url = URL.createObjectURL(blob);
  if (win) win.location.href = url;
  else window.location.href = url;
}

/**
 * Lit un flux SSE (text/event-stream) avec fetch, pour envoyer le jeton dans l'en-tête Authorization
 * plutôt que dans l'URL. Retourne une fonction d'arrêt.
 */
export function streamEvents(
  path: string,
  query: Query | undefined,
  onEvent: (event: string, data: unknown) => void,
  onDone?: (error?: unknown) => void,
): () => void {
  const ctrl = new AbortController();
  (async () => {
    try {
      let res = await fetch(`${API_BASE}${path}${toQueryString(query)}`, {
        headers: { Accept: "text/event-stream", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        credentials: "include",
        signal: ctrl.signal,
      });
      if (res.status === 401 && (await refreshSession())) {
        res = await fetch(`${API_BASE}${path}${toQueryString(query)}`, {
          headers: { Accept: "text/event-stream", Authorization: `Bearer ${accessToken}` },
          credentials: "include",
          signal: ctrl.signal,
        });
      }
      if (!res.ok || !res.body) {
        let body = null;
        try {
          body = await res.json();
        } catch {
          /* corps vide */
        }
        throw new ApiError(res.status, body);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          let event = "message";
          const dataLines: string[] = [];
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
          }
          if (!dataLines.length) continue;
          const raw = dataLines.join("\n");
          let data: unknown = raw;
          try {
            data = JSON.parse(raw);
          } catch {
            /* texte brut */
          }
          onEvent(event, data);
        }
      }
      onDone?.();
    } catch (e) {
      if ((e as Error).name !== "AbortError") onDone?.(e);
    }
  })();
  return () => ctrl.abort();
}

/** Page renvoyée par les listes paginées du backend. */
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };
