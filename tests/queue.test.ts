import { describe, expect, it, vi } from 'vitest';
import { demoQueue } from '../src/lib/demo';
import {
  fetchQueue,
  entryGroup,
  groupOf,
  isActiveRepository,
  nextReconcile,
  summary,
  withoutRun,
  type QueueEntry,
  type QueuePullRequest,
  type QueueRepository,
} from '../src/lib/queue';
import type { RuntimeEvent } from '../src/lib/events';
import { relative } from '../src/lib/time';

const token = 'q'.repeat(32);
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('broker client', () => {
  it('reads and validates the queue view with the monitor token', async () => {
    const view = demoQueue(new Date('2026-11-18T12:00:00Z'));
    const fetcher = reply(200, view);
    expect(await fetchQueue('http://runtime-broker:8095', token, fetcher)).toEqual(view);
    const [url, init] = (fetcher as unknown as { mock: { calls: [URL, RequestInit][] } }).mock
      .calls[0]!;
    expect(String(url)).toBe('http://runtime-broker:8095/v1/queue');
    expect(init.headers).toEqual({ Authorization: `Bearer ${token}` });
  });
  it('maps failures to fixed codes', async () => {
    await expect(fetchQueue('http://runtime-broker:8095', token, reply(401, {}))).rejects.toThrow(
      'RUNTIME_UNAUTHORIZED',
    );
    await expect(fetchQueue('http://runtime-broker:8095', token, reply(404, {}))).rejects.toThrow(
      'RUNTIME_QUEUE_UNSUPPORTED',
    );
    await expect(fetchQueue('http://runtime-broker:8095', token, reply(409, {}))).rejects.toThrow(
      'RUNTIME_FAILED',
    );
    await expect(
      fetchQueue('http://runtime-broker:8095', token, reply(200, { nope: 1 })),
    ).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    const down = vi.fn(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.1');
    }) as unknown as typeof fetch;
    await expect(fetchQueue('http://runtime-broker:8095', token, down)).rejects.toThrow(
      'RUNTIME_UNREACHABLE',
    );
  });
  it('refuses plain HTTP to any host but the internal broker', async () => {
    await expect(fetchQueue('http://example.com', token, reply(200, {}))).rejects.toThrow(
      'RUNTIME_URL_INSECURE',
    );
  });
});

describe('summary', () => {
  it('counts entries and adopted pull requests per group and ignores unknown stages', () => {
    const view = demoQueue();
    view.repositories[0]!.entries.push({
      ...view.repositories[0]!.entries[0]!,
      issueNumber: 999,
      stage: 'something-new',
    });
    // The adopted pull request of controla (in review) counts as active.
    // The demo's task blocked by an open dependency waits for its predecessor, it is no blocker of its own.
    expect(summary(view)).toEqual({
      active: 2,
      waiting: 2,
      person: 5,
      predecessor: 1,
      stuck: 1,
      done: 1,
    });
    expect(groupOf('something-new')).toBeNull();
  });
});

describe('waiting for predecessors', () => {
  it('tells a task waiting for an open dependency apart from a real blocker', () => {
    expect(entryGroup({ stage: 'blocked', reason: 'Unresolved dependencies: #514' })).toBe(
      'predecessor',
    );
    expect(entryGroup({ stage: 'blocked', reason: 'HARNESS_REQUEST_REJECTED' })).toBe('stuck');
    expect(entryGroup({ stage: 'blocked', reason: null })).toBe('stuck');
    expect(entryGroup({ stage: 'queued', reason: 'Unresolved dependencies: #1' })).toBe('waiting');
  });
});

describe('hangs without a run', () => {
  it('counts the tasks whose reason the ops agent marked as a hang without a run', () => {
    const view = structuredClone(demoQueue());
    expect(withoutRun(view)).toBe(0);
    view.repositories[0]!.entries[0]!.reason = 'Hänger ohne Lauf: attempt-unknown';
    expect(withoutRun(view)).toBe(1);
  });
});

describe('relative time', () => {
  const now = Date.parse('2026-11-18T12:00:00Z');
  it('speaks German', () => {
    expect(relative('2026-11-18T11:59:40Z', now)).toBe('gerade eben');
    expect(relative('2026-11-18T11:55:00Z', now)).toBe('vor 5 Min.');
    expect(relative('2026-11-18T09:00:00Z', now)).toBe('vor 3 Std.');
    expect(relative('2026-11-15T12:00:00Z', now)).toBe('vor 3 Tagen');
    expect(relative('2026-11-18T12:06:00Z', now)).toBe('in 6 Min.');
    expect(relative(null, now)).toBe('–');
  });
});

describe('next reconciliation in the header (software-factory#197)', () => {
  const now = Date.parse('2026-11-20T16:30:00Z');
  const base = demoQueue(new Date(now));
  const repo = { ...base.repositories[0]!, observedAt: '2026-11-20T16:26:00Z' };
  it('takes the next pass from the broker instead of observedAt plus the interval', () => {
    const view = {
      ...base,
      reconcileIntervalSeconds: 180,
      passStartedAt: null,
      nextPassAt: '2026-11-20T16:32:30Z',
    };
    expect(nextReconcile(view, repo, now)).toBe('nächster Durchlauf in 2 Min.');
    expect(nextReconcile({ ...view, nextPassAt: '2026-11-20T16:29:50Z' }, repo, now)).toBe(
      'nächster Durchlauf gleich',
    );
    expect(
      nextReconcile(
        { ...view, passStartedAt: '2026-11-20T16:29:00Z', nextPassAt: null },
        repo,
        now,
      ),
    ).toBe('Durchlauf läuft');
    expect(nextReconcile({ ...view, nextPassAt: null }, repo, now)).toBeNull();
  });
  it('never names a past time for a broker that does not report its schedule yet', () => {
    const legacy = { ...base, reconcileIntervalSeconds: 180 };
    delete (legacy as { nextPassAt?: unknown }).nextPassAt;
    delete (legacy as { passStartedAt?: unknown }).passStartedAt;
    // observedAt 4 minutes ago + 3 minutes: the old header said "nächster vor 1 Min.".
    expect(nextReconcile(legacy, repo, now)).toBeNull();
    expect(nextReconcile(legacy, { ...repo, observedAt: '2026-11-20T16:29:00Z' }, now)).toBe(
      'nächster frühestens in 2 Min.',
    );
  });
});

describe('active repositories', () => {
  const repo = (patch: Partial<QueueRepository> = {}): QueueRepository => ({
    repositoryId: 1,
    repository: 'beispiel/repo',
    observedAt: '2026-12-01T10:00:00Z',
    outcome: null,
    failure: null,
    slots: { active: 0, max: 1 },
    entries: [],
    pullRequests: [],
    ...patch,
  });
  const entry = (issueNumber: number, stage: string): QueueEntry => ({
    issueNumber,
    title: `Aufgabe ${issueNumber}`,
    url: `https://github.com/beispiel/repo/issues/${issueNumber}`,
    stage,
    status: stage,
    priority: null,
    attempts: { used: 0, max: 3 },
    since: '2026-12-01T09:00:00Z',
    run: null,
    reason: null,
    retryAt: null,
    waitsForSlot: false,
    dependsOn: [],
    pullRequests: [],
    runs: [],
    merge: null,
    mergedAt: null,
    subscriptionApproval: null,
  });
  const pr = (number: number, step: string, mergedAt: string | null = null): QueuePullRequest => ({
    number,
    url: `https://github.com/beispiel/repo/pull/${number}`,
    title: `PR ${number}`,
    state: mergedAt ? 'closed' : 'open',
    mergedAt,
    merge: { pullRequest: number, step, detail: null, risk: null, at: '2026-12-01T09:30:00Z' },
  });
  const refused = (at: string): RuntimeEvent => ({
    id: 1,
    repository: 'beispiel/repo',
    type: 'start_refused',
    issueNumber: 7,
    executionId: null,
    at,
    recordedAt: at,
    data: { code: 'EXECUTOR_WRAPPER_RELEASE_MISMATCH', repositoryWide: true },
  });

  it('counts an open task', () => {
    expect(isActiveRepository(repo({ entries: [entry(7, 'queued')] }))).toBe(true);
  });
  it('ignores a repository with finished tasks only, unless the done group is selected', () => {
    const done = repo({ entries: [entry(7, 'closed')] });
    expect(isActiveRepository(done)).toBe(false);
    expect(isActiveRepository(done, [], 'done')).toBe(true);
    expect(isActiveRepository(done, [], 'active')).toBe(false);
  });
  it('counts an open adopted pull request but not a merged one', () => {
    expect(isActiveRepository(repo({ pullRequests: [pr(9, 'review')] }))).toBe(true);
    expect(
      isActiveRepository(repo({ pullRequests: [pr(9, 'merged', '2026-12-01T09:40:00Z')] })),
    ).toBe(false);
  });
  it('counts a taken slot', () => {
    expect(isActiveRepository(repo({ slots: { active: 1, max: 1 } }))).toBe(true);
  });
  it('counts a failed reconcile', () => {
    expect(
      isActiveRepository(
        repo({ failure: { reason: 'GITHUB_HTTP_403', at: '2026-12-01T10:00:00Z' } }),
      ),
    ).toBe(true);
  });
  it('counts a repository-wide refusal that still stands', () => {
    const view = repo({ entries: [entry(7, 'refused')] });
    expect(isActiveRepository(view, [refused('2026-12-01T09:55:00Z')])).toBe(true);
    // Without the refused entry: a refusal the live view no longer shows is over.
    expect(isActiveRepository(repo(), [refused('2026-12-01T09:55:00Z')])).toBe(false);
    // A refusal newer than the last reconcile counts on its own.
    expect(isActiveRepository(repo(), [refused('2026-12-01T10:05:00Z')])).toBe(true);
  });
  it('ignores an empty repository', () => {
    expect(isActiveRepository(repo())).toBe(false);
    expect(isActiveRepository(repo({ slots: null, observedAt: null }))).toBe(false);
  });
  it('leaves the demo with at least one inactive repository', () => {
    const view = demoQueue(new Date('2026-11-18T12:00:00Z'));
    const active = view.repositories.map((r) => isActiveRepository(r, view.events));
    expect(active).toContain(true);
    expect(active).toContain(false);
  });
});
