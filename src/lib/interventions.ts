import { z } from 'zod';

/**
 * The broker's intervention rate and incident log (software-factory#437):
 * GET /v1/intervention-rate and GET /v1/incidents. The schemas follow the broker's reply
 * (`src/runtime/incidents.ts` there: `total` + `repositories`, `interventionRate`, `modules`,
 * `series[].start`; incidents with `occurredAt`, `measure`, `result`, `escalation`) and map it to
 * the shape the page renders. The core fields are required, so a reply with other field names
 * (or `{}`) is rejected as RUNTIME_INVALID_RESPONSE instead of silently showing zeros.
 */
const ratio = z.number().nullable();
const brokerMetrics = {
  incidents: z.number(),
  escalations: z.number(),
  completedTasks: z.number(),
  interventionRate: ratio,
  tasksWithIncidentShare: ratio.default(null),
  incidentsPerCodingRun: ratio.default(null),
  approvals: z.number().default(0),
};
const brokerSeries = z.object({
  ...brokerMetrics,
  modules: z.record(z.string(), z.number()),
  series: z.array(z.object({ start: z.string(), ...brokerMetrics })),
});
type BrokerSeries = z.infer<typeof brokerSeries>;
const toBlock = (b: BrokerSeries) => ({
  incidents: b.incidents,
  escalations: b.escalations,
  completedTasks: b.completedTasks,
  rate: b.interventionRate,
  tasksWithInterventionShare: b.tasksWithIncidentShare,
  incidentsPerRun: b.incidentsPerCodingRun,
  approvals: b.approvals,
  series: b.series.map((p) => ({
    period: p.start,
    incidents: p.incidents,
    completedTasks: p.completedTasks,
    rate: p.interventionRate,
  })),
  byModule: Object.entries(b.modules)
    .filter(([, incidents]) => incidents > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([module, incidents]) => ({ module: module as string | null, incidents })),
});
export const interventionRateSchema = z
  .object({
    total: brokerSeries,
    repositories: z.array(brokerSeries.extend({ repository: z.string() })),
  })
  .transform((v) => ({
    ...toBlock(v.total),
    repositories: v.repositories.map((r) => ({ ...toBlock(r), repository: r.repository })),
  }));
const text = z.string().nullable().default(null);
export const incidentSchema = z
  .object({
    occurredAt: z.string(),
    repository: z.string(),
    issueNumber: z.number().int().nullable().default(null),
    prNumber: z.number().int().nullable().default(null),
    trigger: text,
    symptom: text,
    cause: text,
    measure: text,
    actor: text,
    result: text,
    module: text,
    escalation: z.boolean().default(false),
  })
  .transform((i) => ({
    at: i.occurredAt,
    repository: i.repository,
    issueNumber: i.issueNumber,
    prNumber: i.prNumber,
    trigger: i.trigger,
    symptom: i.symptom,
    cause: i.cause,
    action: i.measure,
    actor: i.actor,
    outcome: i.result,
    module: i.module,
    escalated: i.escalation,
  }));
export const incidentsSchema = z.object({ incidents: z.array(incidentSchema) });

export type InterventionRate = z.output<typeof interventionRateSchema>;
export type RateBlock = ReturnType<typeof toBlock>;
export type Incident = z.output<typeof incidentSchema>;
export type Bucket = 'day' | 'week';
/** Most incidents shown in the list. */
export const maxIncidents = 50;

async function get<T>(
  baseUrl: string,
  token: string,
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T, unknown>,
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
