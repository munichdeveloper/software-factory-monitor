import { z } from 'zod';

/**
 * The broker's acceptance runs (software-factory#602): GET /v1/acceptance and
 * GET /v1/acceptance/{id}/files/{name}. A reply that does not match the schema is rejected as
 * RUNTIME_INVALID_RESPONSE instead of showing an empty list.
 */
export const outcomes = ['passed', 'failed', 'not_testable'] as const;
export type Outcome = (typeof outcomes)[number];
export const outcomeLabels: Record<Outcome, string> = {
  passed: 'bestanden',
  failed: 'fehlgeschlagen',
  not_testable: 'nicht prüfbar',
};
/** Status of a run that has no valid outcome (yet), as the broker reports it. */
export const statusLabels: Record<string, string> = {
  running: 'läuft',
  completed: 'abgeschlossen',
  deferred: 'verschoben',
  invalid: 'ungültig',
  escalated: 'eskaliert',
};
const fileName = z.string().min(1);
const optionalText = z.string().nullable().default(null);
const criterionSchema = z
  .object({
    criterion: z.string(),
    result: z.string(),
    observed: optionalText,
    files: z.array(fileName).default([]),
  })
  .transform((c) => ({
    criterion: c.criterion,
    result: c.result,
    observed: c.observed,
    files: c.files,
  }));
export const acceptanceSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
    repository: z.string().regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/),
    // The broker sends the issue number; an object with an optional title is tolerated too.
    issue: z.union([
      z
        .number()
        .int()
        .transform((number) => ({ number, title: null as string | null })),
      z.object({ number: z.number().int(), title: optionalText }),
    ]),
    pullRequest: z.number().int().nullable().default(null),
    outcome: z.enum(outcomes).nullable().default(null),
    status: z.string().nullable().default(null),
    startedAt: z.string(),
    finishedAt: z.string().nullable().default(null),
    costUsd: z.number().nullable().default(null),
    summary: optionalText,
    criteria: z.array(criterionSchema).default([]),
    files: z.array(fileName).default([]),
    video: fileName.nullable().default(null),
    trace: fileName.nullable().default(null),
    followUpIssue: z.number().int().nullable().default(null),
  })
  .transform((a) => ({
    id: a.id,
    repository: a.repository,
    issueNumber: a.issue.number,
    issueTitle: a.issue.title,
    pullRequest: a.pullRequest,
    outcome: a.outcome,
    status: a.status,
    startedAt: a.startedAt,
    finishedAt: a.finishedAt,
    costUsd: a.costUsd,
    summary: a.summary,
    criteria: a.criteria,
    files: a.files,
    video: a.video ?? a.files.find((f) => /\.webm$/i.test(f)) ?? null,
    trace: a.trace ?? a.files.find((f) => /\.zip$/i.test(f)) ?? null,
    followUpIssue: a.followUpIssue,
  }));
export const acceptancesSchema = z.union([
  z.array(acceptanceSchema),
  z.object({ acceptances: z.array(acceptanceSchema) }).transform((v) => v.acceptances),
  z.object({ runs: z.array(acceptanceSchema) }).transform((v) => v.runs),
]);
export type Acceptance = z.output<typeof acceptanceSchema>;
/** Window of the list page. */
export const acceptanceDays = 14;

/** Names the monitor may serve for an acceptance: only those the broker listed. */
export function acceptanceFiles(a: Acceptance): string[] {
  const names = [...a.files, ...a.criteria.flatMap((c) => c.files)];
  if (a.video) names.push(a.video);
  if (a.trace) names.push(a.trace);
  return [...new Set(names)];
}
export const isImage = (name: string) => /\.(png|jpe?g|webp)$/i.test(name);
const contentTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  webm: 'video/webm',
  zip: 'application/zip',
};
/** Content type by extension; anything else is served as an opaque download. */
export function contentTypeOf(name: string): string {
  return contentTypes[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}
export const fileHref = (id: string, name: string) =>
  `/api/abnahmen/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;

function brokerUrl(baseUrl: string, path: string): URL {
  const url = new URL(path, baseUrl);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'runtime-broker' &&
    url.hostname !== '127.0.0.1'
  )
    throw new Error('RUNTIME_URL_INSECURE');
  return url;
}
async function request(
  url: URL,
  token: string,
  fetcher: typeof fetch,
  extra: Record<string, string> = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}`, ...extra },
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error('RUNTIME_UNREACHABLE');
  }
  if (response.status === 401) throw new Error('RUNTIME_UNAUTHORIZED');
  if (response.status === 404) throw new Error('RUNTIME_ACCEPTANCE_UNSUPPORTED');
  if (!response.ok && response.status !== 206) throw new Error('RUNTIME_FAILED');
  return response;
}

/** The acceptance runs of the last `days` days, newest first. */
export async function fetchAcceptances(
  baseUrl: string,
  token: string,
  query: { days: number; repository?: string | null },
  fetcher: typeof fetch = fetch,
): Promise<Acceptance[]> {
  const url = brokerUrl(baseUrl, '/v1/acceptance');
  url.searchParams.set('days', String(query.days));
  if (query.repository) url.searchParams.set('repository', query.repository);
  const response = await request(url, token, fetcher);
  const parsed = acceptancesSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('RUNTIME_INVALID_RESPONSE');
  return [...parsed.data].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/** One file of an acceptance run, as the broker's response (the caller checks the name first). */
export async function fetchAcceptanceFile(
  baseUrl: string,
  token: string,
  id: string,
  name: string,
  range: string | null,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const url = brokerUrl(
    baseUrl,
    `/v1/acceptance/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`,
  );
  return request(url, token, fetcher, range ? { Range: range } : {});
}

/** Filter of the list page from its search params; unknown values mean "all". */
export function acceptanceFilter(params: {
  repository?: string | string[];
  outcome?: string | string[];
}): { repository: string | null; outcome: Outcome | null } {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const outcome = first(params.outcome);
  return {
    repository: first(params.repository) || null,
    outcome: (outcomes as readonly string[]).includes(outcome ?? '') ? (outcome as Outcome) : null,
  };
}
