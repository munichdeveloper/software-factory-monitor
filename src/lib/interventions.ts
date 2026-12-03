import { z } from 'zod';

/**
 * The broker's intervention rate and incident log (software-factory#437):
 * GET /v1/intervention-rate and GET /v1/incidents. Optional fields default so that a broker which
 * has not rolled out every field yet still renders.
 */
const ratio = z.number().nullable().default(null);
const count = z.number().default(0);
const seriesPoint = z.object({
  period: z.string(),
  incidents: count,
  completedTasks: count,
  rate: ratio,
});
const moduleRow = z.object({ module: z.string().nullable().default(null), incidents: count });
const rateBlock = z.object({
  incidents: count,
  escalations: count,
  completedTasks: count,
  rate: ratio,
  tasksWithInterventionShare: ratio,
  incidentsPerRun: ratio,
  approvals: count,
  series: z.array(seriesPoint).default([]),
  byModule: z.array(moduleRow).default([]),
});
export const interventionRateSchema = rateBlock.extend({
  repositories: z.array(rateBlock.extend({ repository: z.string() })).default([]),
});
export const incidentSchema = z.object({
  at: z.string(),
  repository: z.string(),
  issueNumber: z.number().int().nullable().default(null),
  prNumber: z.number().int().nullable().default(null),
  trigger: z.string().nullable().default(null),
  symptom: z.string().nullable().default(null),
  cause: z.string().nullable().default(null),
  action: z.string().nullable().default(null),
  actor: z.string().nullable().default(null),
  outcome: z.string().nullable().default(null),
  effort: z.string().nullable().default(null),
  module: z.string().nullable().default(null),
  escalated: z.boolean().default(false),
});
export const incidentsSchema = z.object({ incidents: z.array(incidentSchema).default([]) });

export type InterventionRate = z.infer<typeof interventionRateSchema>;
export type RateBlock = z.infer<typeof rateBlock>;
export type Incident = z.infer<typeof incidentSchema>;
export type Bucket = 'day' | 'week';
/** Most incidents shown in the list. */
export const maxIncidents = 50;

async function get<T>(
  baseUrl: string,
  token: string,
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
  fetcher: typeof fetch,
): Promise<T> {
  const url = new URL(path, baseUrl);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'runtime-broker' &&
    url.hostname !== '127.0.0.1'
  )
    throw new Error('RUNTIME_URL_INSECURE');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('RUNTIME_UNREACHABLE');
  }
  if (response.status === 401) throw new Error('RUNTIME_UNAUTHORIZED');
  if (response.status === 404) throw new Error('RUNTIME_INTERVENTIONS_UNSUPPORTED');
  if (!response.ok) throw new Error('RUNTIME_FAILED');
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('RUNTIME_INVALID_RESPONSE');
  return parsed.data;
}

export function fetchInterventionRate(
  baseUrl: string,
  token: string,
  query: { days: number; bucket: Bucket },
  fetcher: typeof fetch = fetch,
): Promise<InterventionRate> {
  return get(
    baseUrl,
    token,
    '/v1/intervention-rate',
    { days: String(query.days), bucket: query.bucket },
    interventionRateSchema,
    fetcher,
  );
}

/** The incidents, newest first, at most {@link maxIncidents}. */
export async function fetchIncidents(
  baseUrl: string,
  token: string,
  query: { days: number; repository: string | null },
  fetcher: typeof fetch = fetch,
): Promise<Incident[]> {
  const params: Record<string, string> = { days: String(query.days) };
  if (query.repository) params.repository = query.repository;
  const { incidents } = await get(
    baseUrl,
    token,
    '/v1/incidents',
    params,
    incidentsSchema,
    fetcher,
  );
  return [...incidents].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, maxIncidents);
}
