import { relative } from './time';
import { z } from 'zod';
import { repositoryRefusal, runtimeEventSchema, type RuntimeEvent } from './events';

/** The broker's queue view (software-factory, GET /v1/queue). Unknown stages are kept, not rejected. */
export const stages = [
  'starting',
  'running',
  'awaiting-approval',
  'retry',
  'queued',
  'awaiting-grant',
  'awaiting-subscription-approval',
  'refused',
  'blocked',
  'awaiting-pr',
  'failed',
  'closed',
] as const;
export type Stage = (typeof stages)[number];

/** One coding attempt (broker 0.18+); older brokers send none. */
const runSchema = z.object({
  executionId: z.string(),
  kind: z.string(),
  startedAt: z.string(),
  phase: z.string().nullable(),
  active: z.boolean(),
  outcome: z.string().nullable(),
  validation: z.string().nullable(),
  error: z.string().nullable(),
  infrastructure: z.boolean(),
  model: z.string().nullable(),
});
/** Where the broker's merge pass last left the task's pull request. */
const mergeSchema = z.object({
  pullRequest: z.number().int(),
  step: z.string(),
  detail: z.string().nullable(),
  risk: z.string().nullable(),
  at: z.string(),
});
/** A coding run waits for a per-run approval at the Claude subscription's daily cap (software-factory#330). */
const subscriptionApprovalSchema = z.object({
  repository: z.string(),
  issueNumber: z.number().int(),
  taskVersion: z.string(),
  approvalId: z.string(),
  line: z.string(),
  runs: z.number().int(),
  max: z.number().int(),
});
const entrySchema = z.object({
  issueNumber: z.number().int().positive(),
  title: z.string(),
  url: z.url(),
  stage: z.string(),
  status: z.string(),
  priority: z.enum(['high', 'normal', 'low']).nullable(),
  attempts: z.object({ used: z.number().int(), max: z.number().int() }),
  since: z.string(),
  run: z
    .object({ executionId: z.string(), phase: z.string().nullable(), startedAt: z.string() })
    .nullable(),
  reason: z.string().nullable(),
  retryAt: z.string().nullable(),
  waitsForSlot: z.boolean(),
  dependsOn: z.array(z.number().int()),
  pullRequests: z.array(z.url()),
  runs: z.array(runSchema).default([]),
  merge: mergeSchema.nullable().default(null),
  mergedAt: z.string().nullable().default(null),
  subscriptionApproval: subscriptionApprovalSchema.nullable().default(null),
});
/** A pull request the merge pass worked on that belongs to no task (adopted with sf:automerge; broker 0.26+). */
const pullRequestSchema = z.object({
  number: z.number().int().positive(),
  url: z.url(),
  title: z.string().nullable(),
  state: z.enum(['open', 'closed']).nullable(),
  mergedAt: z.string().nullable(),
  merge: mergeSchema,
});
const repositorySchema = z.object({
  repositoryId: z.number().int(),
  repository: z.string(),
  observedAt: z.string().nullable(),
  outcome: z.string().nullable(),
  failure: z.object({ reason: z.string(), at: z.string() }).nullable(),
  slots: z.object({ active: z.number().int(), max: z.number().int() }).nullable(),
  entries: z.array(entrySchema),
  pullRequests: z.array(pullRequestSchema).default([]),
});
export const queueViewSchema = z.object({
  generatedAt: z.string(),
  reconcileIntervalSeconds: z.number().int().nullable(),
  // From software-factory#198 on: when the broker's next pass starts, or since when one runs. Older brokers leave them out.
  passStartedAt: z.string().nullable().optional(),
  nextPassAt: z.string().nullable().optional(),
  repositories: z.array(repositorySchema),
  /** Runtime events of the last 24 hours (GET /v1/events), added by the monitor; not part of the broker's queue. */
  events: z.array(runtimeEventSchema).default([]),
});
export type QueueEntry = z.infer<typeof entrySchema>;
export type QueueRun = z.infer<typeof runSchema>;
export type SubscriptionApproval = z.infer<typeof subscriptionApprovalSchema>;
export type MergeProgress = z.infer<typeof mergeSchema>;
export type QueueRepository = z.infer<typeof repositorySchema>;
export type QueuePullRequest = z.infer<typeof pullRequestSchema>;
export type QueueView = z.infer<typeof queueViewSchema>;

/** Whether a search text ("45", "#45" or words of the title) matches a task, its issue number or any of its pull requests. */
export function entryMatches(entry: QueueEntry, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  const number = /^#?(\d+)$/.exec(text)?.[1];
  if (number) {
    const n = Number(number);
    return (
      entry.issueNumber === n ||
      entry.merge?.pullRequest === n ||
      entry.pullRequests.some((url) => url.match(/\/pull\/(\d+)\/?$/)?.[1] === number)
    );
  }
  return entry.title.toLowerCase().includes(text);
}
/** Whether a search text matches an adopted pull request by its number or title. */
export function pullRequestMatches(pr: QueuePullRequest, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  const number = /^#?(\d+)$/.exec(text)?.[1];
  if (number) return pr.number === Number(number);
  return !!pr.title?.toLowerCase().includes(text);
}

/** Groups for the summary: what a person looks at first. */
export const groups = {
  active: ['starting', 'running'],
  waiting: ['retry', 'queued'],
  person: ['awaiting-approval', 'awaiting-grant', 'awaiting-subscription-approval', 'awaiting-pr'],
  // A blocked task whose only block is an open dependency: it waits for its predecessor and is no hang (see entryGroup).
  predecessor: [],
  stuck: ['refused', 'blocked', 'failed'],
  done: ['closed'],
} as const satisfies Record<string, readonly Stage[]>;
export type Group = keyof typeof groups;

export function groupOf(stage: string): Group | null {
  for (const [group, members] of Object.entries(groups) as [Group, readonly string[]][])
    if (members.includes(stage)) return group;
  return null;
}
/** The broker's block reason of a task that waits for open dependencies (software-factory reconstruct). */
export const predecessorReason = 'Unresolved dependencies';
/** The group of a task: a blocked task that only waits for its predecessors is no blocker of its own. */
export function entryGroup(entry: Pick<QueueEntry, 'stage' | 'reason'>): Group | null {
  if (entry.stage === 'blocked' && entry.reason?.startsWith(predecessorReason))
    return 'predecessor';
  return groupOf(entry.stage);
}
/** The group of an adopted pull request, from the step the merge pass last left it at. */
export function pullRequestGroup(pr: QueuePullRequest): Group {
  if (pr.mergedAt || pr.merge.step === 'merged' || pr.state === 'closed') return 'done';
  switch (pr.merge.step) {
    case 'checks':
    case 'branch-update':
    case 'review':
    case 'merging':
      return 'active';
    case 'gate':
      return 'waiting';
    // An adopted pull request has no rework worker: a rejected or deferred review waits for a person, it is not stuck.
    case 'review-rejected':
    case 'handover':
    case 'approval-required':
    case 'stopped':
      return 'person';
    default:
      return 'stuck';
  }
}
/**
 * Whether a repository's Factory is active: something is open (a task or an adopted pull request outside "done"), a
 * slot is taken, its last reconcile failed or a repository-wide refusal stands. With a selected group, a repository that
 * has entries in that group counts as well, so e.g. "Erledigt (24 h)" still shows every repository's finished tasks.
 */
export function isActiveRepository(
  repository: QueueRepository,
  events: RuntimeEvent[] = [],
  group: Group | null = null,
): boolean {
  if (repository.entries.some((e) => entryGroup(e) !== 'done')) return true;
  if (repository.pullRequests.some((pr) => pullRequestGroup(pr) !== 'done')) return true;
  if ((repository.slots?.active ?? 0) > 0) return true;
  if (repository.failure) return true;
  const live = {
    observedAt: repository.observedAt,
    stages: new Map(repository.entries.map((e) => [e.issueNumber, e.stage])),
  };
  if (repositoryRefusal(events, repository.repository, live)) return true;
  if (group)
    return (
      repository.entries.some((e) => entryGroup(e) === group) ||
      repository.pullRequests.some((pr) => pullRequestGroup(pr) === group)
    );
  return false;
}
export function summary(view: QueueView): Record<Group, number> {
  const counts: Record<Group, number> = {
    active: 0,
    waiting: 0,
    person: 0,
    predecessor: 0,
    stuck: 0,
    done: 0,
  };
  for (const repository of view.repositories) {
    for (const entry of repository.entries) {
      const group = entryGroup(entry);
      if (group) counts[group]++;
    }
    for (const pr of repository.pullRequests) counts[pullRequestGroup(pr)]++;
  }
  return counts;
}

/** The start of a task's reason that the broker's ops agent sets for a stuck task without an ops run (software-factory#579). */
export const withoutRunText = 'Hänger ohne Lauf';
/** Stuck tasks without an ops run over all repositories: the number that must stay 0. */
export function withoutRun(view: QueueView): number {
  return view.repositories.reduce(
    (n, r) => n + r.entries.filter((e) => e.reason?.startsWith(withoutRunText)).length,
    0,
  );
}

/**
 * Reads the queue from the broker. Plain HTTP only to the broker's service name on the internal network; anything
 * else must be HTTPS. Fixed error codes only, never the broker's or the network's text.
 */
export async function fetchQueue(
  baseUrl: string,
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<QueueView> {
  const url = new URL('/v1/queue', baseUrl);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'runtime-broker' &&
    url.hostname !== '127.0.0.1'
  )
    throw new Error('RUNTIME_URL_INSECURE');
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('RUNTIME_UNREACHABLE');
  }
  if (response.status === 401) throw new Error('RUNTIME_UNAUTHORIZED');
  if (response.status === 404) throw new Error('RUNTIME_QUEUE_UNSUPPORTED');
  if (!response.ok) throw new Error('RUNTIME_FAILED');
  const parsed = queueViewSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('RUNTIME_INVALID_RESPONSE');
  return parsed.data;
}

/**
 * What the header says about the next reconciliation (software-factory#197). The broker reconciles the repositories one
 * after another and starts the next pass an interval after the last one ended, so `observedAt + interval` of a single
 * repository was too early ("Abgleich vor 4 Min., nächster vor 1 Min."). Webhooks reconcile in between.
 */
export function nextReconcile(
  view: QueueView,
  repository: QueueRepository,
  now: number,
): string | null {
  if (view.passStartedAt) return 'Durchlauf läuft';
  if (view.nextPassAt !== undefined) {
    if (!view.nextPassAt) return null;
    return Date.parse(view.nextPassAt) > now
      ? `nächster Durchlauf ${relative(view.nextPassAt, now)}`
      : 'nächster Durchlauf gleich';
  }
  // A broker before software-factory#198: at least never claim a past time.
  if (!repository.observedAt || !view.reconcileIntervalSeconds) return null;
  const next = Date.parse(repository.observedAt) + view.reconcileIntervalSeconds * 1000;
  return next > now ? `nächster frühestens ${relative(new Date(next).toISOString(), now)}` : null;
}
