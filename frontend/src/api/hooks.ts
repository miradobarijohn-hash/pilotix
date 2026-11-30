import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { api, ApiError, request, type Query } from "./client";
import { toast } from "../components/ui/Toast";

/**
 * Lecture : la clé de cache est [chemin, paramètres]. Invalider un préfixe de chemin (ex. "/accounts")
 * rafraîchit toutes les vues qui en dépendent.
 */
export function useApi<T>(
  path: string | null,
  query?: Query,
  options?: Omit<UseQueryOptions<T, ApiError, T, QueryKey>, "queryKey" | "queryFn">,
) {
  return useQuery<T, ApiError>({
    queryKey: [path, query ?? {}],
    queryFn: ({ signal }) => api.get<T>(path as string, query, signal),
    enabled: !!path && (options?.enabled ?? true),
    placeholderData: keepPreviousData,
    ...options,
  });
}

type Method = "post" | "put" | "patch" | "del";

export type MutationOptions<TRes, TVars> = {
  /** Préfixes de chemins à rafraîchir après succès (ex. ["/quotes", "/dashboard"]). */
  invalidate?: string[];
  /** Message affiché après succès ; une fonction peut utiliser la réponse. */
  success?: string | ((res: TRes, vars: TVars) => string | null);
  /** Désactive la notification d'erreur automatique. */
  silentError?: boolean;
  onSuccess?: (res: TRes, vars: TVars) => void;
  onError?: (err: ApiError, vars: TVars) => void;
  /** En-têtes ajoutés à la requête (ex. () => ({ "Idempotency-Key": crypto.randomUUID() })). */
  headers?: (vars: TVars) => Record<string, string>;
};

/**
 * Écriture générique. `path` peut dépendre des variables : mutate({ id, body }) avec path = v => `/quotes/${v.id}/send`.
 * Si les variables contiennent `body`, seul `body` est envoyé ; sinon les variables entières sont envoyées.
 */
export function useApiMutation<TRes = unknown, TVars = void>(
  method: Method,
  path: string | ((vars: TVars) => string),
  opts: MutationOptions<TRes, TVars> = {},
) {
  const qc = useQueryClient();
  return useMutation<TRes, ApiError, TVars>({
    mutationFn: (vars) => {
      const p = typeof path === "function" ? path(vars) : path;
      const v = vars as unknown as Record<string, unknown> | undefined;
      const body = v && typeof v === "object" && "body" in v ? v.body : vars;
      const query = v && typeof v === "object" && "query" in v ? (v.query as Query) : undefined;
      const headers = opts.headers?.(vars);
      const verb = { post: "POST", put: "PUT", patch: "PATCH", del: "DELETE" }[method];
      return request<TRes>(verb, p, { body: method === "del" ? undefined : body, query, headers });
    },
    onSuccess: (res, vars) => {
      invalidatePaths(qc, opts.invalidate);
      const msg = typeof opts.success === "function" ? opts.success(res, vars) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(res, vars);
    },
    onError: (err, vars) => {
      if (!opts.silentError) toast.error(err.userMessage ?? String(err));
      opts.onError?.(err, vars);
    },
  });
}

export function invalidatePaths(qc: ReturnType<typeof useQueryClient>, prefixes?: string[]) {
  if (!prefixes?.length) return;
  qc.invalidateQueries({
    predicate: (q) => {
      const key = q.queryKey[0];
      return typeof key === "string" && prefixes.some((p) => key.startsWith(p));
    },
  });
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (prefixes: string[]) => invalidatePaths(qc, prefixes);
}
