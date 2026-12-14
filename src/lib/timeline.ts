import { z } from 'zod';

/** One task's steps and the time between them (software-factory#744, broker GET /v1/timeline). */
export const barKinds = [
  'wait',
  'prepare',
  'queue',
  'coding',
  'validation',
  'collect',
  'run',
  'pr',
  'ci',
  'deploy',
] as const;
export type BarKind = (typeof barKinds)[number];
const barSchema = z.object({
  label: z.string(),
  kind: z.enum(barKinds),
  start: z.string(),
  end: z.string(),
  open: z.boolean(),
  outcome: z.string().nullable(),
  url: z.string().nullable(),
});
const laneSchema = z.object({
  id: z.string(),
  label: z.string(),
  bars: z.array(barSchema),
  markers: z.array(z.object({ at: z.string(), label: z.string() })),
});
export const timelineSchema = z.object({
  repository: z.string(),
  issueNumber: z.number().int(),
  title: z.string(),
  url: z.url(),
  start: z.string(),
  end: z.string(),
  lanes: z.array(laneSchema),
  totals: z.record(z.enum(barKinds), z.number()),
  leadMs: z.number(),
  busyMs: z.number(),
  idleMs: z.number(),
  truncated: z.boolean(),
  requests: z.number().int(),
});
export type Timeline = z.infer<typeof timelineSchema>;
export type TimelineBar = z.infer<typeof barSchema>;
export type TimelineLane = z.infer<typeof laneSchema>;

export const barLabels: Record<BarKind, string> = {
  wait: 'Warten',
  prepare: 'Vorbereitung',
  queue: 'Runner-Warteschlange',
  coding: 'Coding',
  validation: 'Validierung',
  collect: 'Ergebnis übernehmen',
  run: 'Lauf (ohne Actions-Details)',
  pr: 'PR offen',
  ci: 'Prüfungen (CI)',
  deploy: 'Deploy',
};

export type TimelineQuery = { repository: string; issue: number };
/** The repository and issue of the page's query, or null when either is missing or malformed. */
export function timelineQuery(params: {
  repository?: string | string[];
  issue?: string | string[];
}): TimelineQuery | null {
  const repository = typeof params.repository === 'string' ? params.repository.trim() : '';
  const issue = Number(typeof params.issue === 'string' ? params.issue.replace(/^#/, '') : NaN);
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repository)) return null;
  if (!Number.isInteger(issue) || issue < 1) return null;
  return { repository, issue };
}
export const timelineHref = (repository: string, issue: number) =>
  `/timeline?${new URLSearchParams({ repository, issue: String(issue) }).toString()}`;

/** Position of a bar or marker on the chart, in percent of the timeline's span. */
export function position(timeline: Pick<Timeline, 'start' | 'end'>, start: string, end = start) {
  const from = Date.parse(timeline.start),
    span = Math.max(1, Date.parse(timeline.end) - from);
  const clamp = (v: number) => Math.min(100, Math.max(0, v));
  const left = clamp(((Date.parse(start) - from) / span) * 100);
  const right = clamp(((Date.parse(end) - from) / span) * 100);
  return { left, width: Math.max(0, right - left) };
}

const tickSteps = [1, 2, 5, 10, 15, 30, 60, 120, 240, 360, 720, 1440, 2880, 10080].map(
  (m) => m * 60000,
);
/** Time-axis ticks every round step (about 6–12 over the span), relative to the start. */
export function ticks(timeline: Pick<Timeline, 'start' | 'end'>): { at: number; ms: number }[] {
  const span = Math.max(1, Date.parse(timeline.end) - Date.parse(timeline.start));
  const step = tickSteps.find((s) => span / s <= 12) ?? tickSteps.at(-1)!;
  const out: { at: number; ms: number }[] = [];
  for (let ms = 0; ms <= span; ms += step) out.push({ at: (ms / span) * 100, ms });
  return out;
}

/** Reads one task's timeline from the broker; same transport rules and fixed codes as the metrics. */
export async function fetchTimeline(
  baseUrl: string,
  token: string,
  query: TimelineQuery,
  fetcher: typeof fetch = fetch,
): Promise<Timeline> {
  const url = new URL('/v1/timeline', baseUrl);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'runtime-broker' &&
    url.hostname !== '127.0.0.1'
  )
    throw new Error('RUNTIME_URL_INSECURE');
  url.searchParams.set('repository', query.repository);
  url.searchParams.set('issue', String(query.issue));
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error('RUNTIME_UNREACHABLE');
  }
  if (response.status === 401) throw new Error('RUNTIME_UNAUTHORIZED');
  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as { code?: string } | null;
    throw new Error(
      body?.code === 'ISSUE_NOT_FOUND'
        ? 'TIMELINE_ISSUE_NOT_FOUND'
        : body?.code === 'UNKNOWN_REPOSITORY'
          ? 'TIMELINE_UNKNOWN_REPOSITORY'
          : 'RUNTIME_TIMELINE_UNSUPPORTED',
    );
  }
  if (!response.ok) throw new Error('RUNTIME_FAILED');
  const parsed = timelineSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('RUNTIME_INVALID_RESPONSE');
  return parsed.data;
}
