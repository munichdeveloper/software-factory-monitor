import { describe, expect, it, vi } from 'vitest';
import { demoTimeline } from '../src/lib/demo';
import {
  axisOf,
  fetchTimeline,
  offset,
  position,
  recentTasks,
  tickLabel,
  ticks,
  timelineHref,
  timelineQuery,
  timelineSchema,
} from '../src/lib/timeline';

const token = 'q'.repeat(32);
const query = { repository: 'owner/repo', issue: 12 };
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('timeline client', () => {
  it('reads and validates one task with the monitor token', async () => {
    const view = demoTimeline(query, new Date('2026-12-14T12:00:00Z'));
    const fetcher = reply(200, view);
    expect(await fetchTimeline('http://runtime-broker:8095', token, query, fetcher)).toEqual(view);
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(url)).toBe(
      'http://runtime-broker:8095/v1/timeline?repository=owner%2Frepo&issue=12',
    );
    expect((init as RequestInit).headers).toEqual({ Authorization: `Bearer ${token}` });
  });
  it('maps the broker answers to fixed codes', async () => {
    const run = (status: number, body: unknown) =>
      fetchTimeline('http://runtime-broker:8095', token, query, reply(status, body));
    await expect(run(404, { code: 'ISSUE_NOT_FOUND' })).rejects.toThrow('TIMELINE_ISSUE_NOT_FOUND');
    await expect(run(404, { code: 'UNKNOWN_REPOSITORY' })).rejects.toThrow(
      'TIMELINE_UNKNOWN_REPOSITORY',
    );
    await expect(run(404, { code: 'NOT_FOUND' })).rejects.toThrow('RUNTIME_TIMELINE_UNSUPPORTED');
    await expect(run(401, {})).rejects.toThrow('RUNTIME_UNAUTHORIZED');
    await expect(run(200, { lanes: 'x' })).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    await expect(fetchTimeline('http://example.com', token, query, reply(200, {}))).rejects.toThrow(
      'RUNTIME_URL_INSECURE',
    );
  });
});

describe('timeline layout', () => {
  const span = { start: '2026-12-14T10:00:00Z', end: '2026-12-14T12:00:00Z' };
  it('places bars and markers in percent of the span, clamped', () => {
    expect(position(span, '2026-12-14T10:30:00Z', '2026-12-14T11:00:00Z')).toEqual({
      left: 25,
      width: 25,
    });
    expect(position(span, '2026-12-14T09:00:00Z', '2026-12-14T13:00:00Z')).toEqual({
      left: 0,
      width: 100,
    });
    expect(position(span, '2026-12-14T11:00:00Z').width).toBe(0);
  });
  it('draws round ticks, at most about a dozen', () => {
    const t = ticks(span);
    expect(t[0]).toEqual({ at: 0, ms: 0 });
    expect(t[1]!.ms).toBe(10 * 60000);
    expect(t.length).toBeLessThanOrEqual(13);
    expect(ticks({ start: span.start, end: '2026-12-21T10:00:00Z' }).length).toBeLessThanOrEqual(
      13,
    );
  });
  it('reads the query of the page and builds links to it', () => {
    expect(timelineQuery({ repository: 'owner/repo', issue: '#12' })).toEqual(query);
    expect(timelineQuery({ repository: 'owner repo', issue: '12' })).toBeNull();
    expect(timelineQuery({ repository: 'owner/repo', issue: '0' })).toBeNull();
    expect(timelineQuery({})).toBeNull();
    expect(timelineHref('owner/repo', 12)).toBe('/timeline?repository=owner%2Frepo&issue=12');
  });
  it('keeps the demo data valid', () => {
    const view = demoTimeline(query);
    expect(timelineSchema.parse(view)).toEqual(view);
    expect(view.busyMs + view.idleMs).toBe(view.leadMs);
  });
});

describe('timeline axis and task list', () => {
  const span = { start: '2026-12-14T12:30:00Z', end: '2026-12-14T18:30:00Z' };
  it('labels ticks relative to the start or with the Berlin clock time', () => {
    expect(tickLabel(span, 0, 'relative')).toBe('Start');
    expect(tickLabel(span, 6 * 3600000, 'relative')).toBe('+6:00 h');
    expect(tickLabel(span, 0, 'clock')).toBe('13:30');
    expect(tickLabel(span, 6 * 3600000, 'clock')).toBe('19:30');
    const long = { start: span.start, end: '2026-12-15T18:30:00Z' };
    expect(tickLabel(long, 24 * 3600000, 'clock')).toBe('15.12., 13:30');
    expect(offset(10 * 60000)).toBe('+10 Min.');
  });
  it('keeps the chosen axis in links and defaults to relative', () => {
    expect(axisOf('clock')).toBe('clock');
    expect(axisOf(undefined)).toBe('relative');
    expect(axisOf('x')).toBe('relative');
    expect(timelineHref('owner/repo', 3, 'clock')).toBe(
      '/timeline?repository=owner%2Frepo&issue=3&axis=clock',
    );
    expect(timelineHref('owner/repo', 3)).toBe('/timeline?repository=owner%2Frepo&issue=3');
  });
  it('lists the queue tasks latest change first', () => {
    const entry = (issueNumber: number, since: string) => ({
      issueNumber,
      title: `T${issueNumber}`,
      stage: 'closed',
      since,
    });
    const queue = {
      repositories: [
        {
          repository: 'a/x',
          entries: [entry(1, '2026-12-14T10:00:00Z'), entry(2, '2026-12-14T12:00:00Z')],
        },
        { repository: 'a/y', entries: [entry(7, '2026-12-14T11:00:00Z')] },
      ],
    } as unknown as Parameters<typeof recentTasks>[0];
    expect(recentTasks(queue, 2).map((t) => `${t.repository}#${t.issueNumber}`)).toEqual([
      'a/x#2',
      'a/y#7',
    ]);
  });
});
