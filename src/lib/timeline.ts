import { z } from 'zod';
import type { QueueView } from '@/lib/queue';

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
/** How the time axis is labelled: offsets from the start (+1:30 h) or the clock time (13:30). */
export type Axis = 'relative' | 'clock';
export const axisOf = (value: string | string[] | undefined): Axis =>
  value === 'clock' ? 'clock' : 'relative';
export const timelineHref = (repository: string, issue: number, axis: Axis = 'relative') =>
  `/timeline?${new URLSearchParams({ repository, issue: String(issue), ...(axis === 'clock' ? { axis } : {}) }).toString()}`;

/** Offset from the start in German: "Start", "+10 Min.", "+1:10 h", "+3 T.". */
export function offset(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes === 0) return 'Start';
  if (minutes < 60) return `+${minutes} Min.`;
  if (minutes < 48 * 60)
    return `+${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
  return `+${Math.round(minutes / 1440)} T.`;
}
const hhmm = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  hour: '2-digit',
  minute: '2-digit',
});
const dayHhmm = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});
/** Label of a tick ms after the start: an offset, or the Berlin clock time (with the date once the span nears a day). */
export function tickLabel(
  timeline: Pick<Timeline, 'start' | 'end'>,
  ms: number,
  axis: Axis,
): string {
  if (axis === 'relative') return offset(ms);
  const at = new Date(Date.parse(timeline.start) + ms);
  const span = Date.parse(timeline.end) - Date.parse(timeline.start);
  return (span >= 20 * 3600000 ? dayHhmm : hhmm).format(at);
}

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

export type RecentTask = {
  repository: string;
  issueNumber: number;
  title: string;
  stage: string;
  since: string;
};
/** The queue's tasks, latest change first, to pick one on the timeline page without a direct link. */
export function recentTasks(queue: QueueView, limit = 25): RecentTask[] {
  return queue.repositories
    .flatMap((r) =>
      r.entries.map((e) => ({
        repository: r.repository,
        issueNumber: e.issueNumber,
        title: e.title,
        stage: e.stage,
        since: e.since,
      })),
    )
    .sort((a, b) => Date.parse(b.since) - Date.parse(a.since))
    .slice(0, limit);
}
