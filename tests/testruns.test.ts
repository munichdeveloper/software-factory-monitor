import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptanceFilter,
  acceptancesSchema,
  cadenceLabel,
  detailRedirect,
  durationLabel,
  fetchSchedule,
  scheduleSchema,
  splitRuns,
  triggerLabel,
} from '../src/lib/acceptance';
import { demoAcceptances, demoSchedule } from '../src/lib/demo';
import {
  AcceptanceBoard,
  AcceptanceDetail,
  TestRunBoard,
} from '../src/components/acceptance-board';

const now = new Date('2026-12-20T12:00:00Z');
const runs = demoAcceptances(now);
const loaded = { acceptances: runs, error: null };
const none = { repository: null, outcome: null, role: null };
const html = (component: typeof AcceptanceBoard, props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(component, { loaded, filter: none, login: 'me', now: now.getTime(), ...props }),
  );

describe('split by role', () => {
  it('puts acceptances and test runs on separate pages', () => {
    const { acceptances, testRuns } = splitRuns(runs);
    expect(acceptances.map((a) => a.role)).toEqual(['acceptance', 'acceptance', 'acceptance']);
    expect(testRuns.map((a) => a.role).sort()).toEqual(['bug-hunt', 'pentest']);
    const abnahmen = html(AcceptanceBoard);
    expect(abnahmen).toContain('href="/abnahmen/demo-1"');
    expect(abnahmen).not.toContain('demo-4');
    expect(abnahmen).not.toContain('<th>Rolle</th><th>Gestartet');
    const lauf = html(TestRunBoard);
    expect(lauf).toContain('href="/testlaeufe/demo-4"');
    expect(lauf).not.toContain('demo-1"');
    expect(lauf).toContain('<th>Rolle</th>');
  });
  it('filters test runs by role from the URL', () => {
    expect(acceptanceFilter({ role: 'pentest' }).role).toBe('pentest');
    expect(acceptanceFilter({ role: 'acceptance' }).role).toBeNull();
    expect(acceptanceFilter({ role: 'x' }).role).toBeNull();
    const out = html(TestRunBoard, { filter: { ...none, role: 'pentest' } });
    expect(out).toContain('href="/testlaeufe/demo-5"');
    expect(out).not.toContain('href="/testlaeufe/demo-4"');
    expect(out).toContain('href="/testlaeufe?role=bug-hunt"');
  });
  it('has its own empty text per page', () => {
    const empty = { acceptances: [], error: null };
    expect(html(AcceptanceBoard, { loaded: empty })).toContain('Keine Abnahmen');
    expect(html(TestRunBoard, { loaded: empty })).toContain('Keine Testläufe');
  });
});

describe('duration and trigger', () => {
  const run = { startedAt: '2026-12-20T10:00:00Z', finishedAt: null, status: 'running' };
  it('shows the duration or "läuft seit"', () => {
    const t = Date.parse('2026-12-20T11:30:00Z');
    expect(durationLabel({ ...run, finishedAt: '2026-12-20T10:05:00Z' }, t)).toBe('5 Min.');
    expect(durationLabel({ ...run, finishedAt: '2026-12-20T11:20:00Z' }, t)).toBe('1 Std. 20 Min.');
    expect(durationLabel(run, t)).toBe('läuft seit 1 Std. 30 Min.');
    expect(durationLabel({ ...run, status: 'deferred' }, t)).toBe('–');
  });
  it('names the trigger', () => {
    expect(triggerLabel('schedule')).toBe('Zeitplan');
    expect(triggerLabel('catch-up')).toBe('Nachholung');
    expect(triggerLabel('merge')).toBe('Merge');
    expect(triggerLabel(null)).toBe('–');
    expect(triggerLabel('other')).toBe('–');
    const [a] = acceptancesSchema.parse([
      { id: 'x', repository: 'o/r', issue: 1, startedAt: '2026-12-01T10:00:00Z', trigger: 5 },
    ]);
    expect(a?.trigger).toBeNull();
    const out = html(TestRunBoard);
    expect(out).toContain('Zeitplan');
    expect(out).toContain('Nachholung');
  });
});

describe('schedule', () => {
  const body = {
    timeZone: 'Europe/Berlin',
    jobs: [
      {
        role: 'doc-check',
        repository: 'o/r',
        cadence: 'weekly',
        at: '06:00',
        weekday: 'Tuesday',
        lastRunAt: '2026-12-20T05:00:12.000Z',
        lastRunId: 'abc12345',
        nextRunAt: '2026-12-21T05:00:00.000Z',
      },
      { role: 'pentest', repository: 'o/r', cadence: 'merge' },
      'broken',
    ],
  };
  it('parses tolerantly and words the cadence', () => {
    const s = scheduleSchema.parse(body);
    expect(s.jobs).toHaveLength(2);
    expect(s.jobs[1]).toMatchObject({ at: null, lastRunId: null });
    expect(cadenceLabel(s.jobs[0]!)).toBe('wöchentlich dienstags 06:00');
    expect(cadenceLabel({ cadence: 'daily', at: '06:00', weekday: null })).toBe('täglich 06:00');
    expect(cadenceLabel({ cadence: 'nightly', at: '02:30', weekday: null })).toBe('nachts 02:30');
    expect(cadenceLabel({ cadence: 'merge', at: null, weekday: null })).toBe('nach jedem Merge');
    expect(scheduleSchema.safeParse({ jobs: 'x' }).success).toBe(false);
  });
  it('turns 404 and invalid replies into errors', async () => {
    const reply = (status: number, b: unknown) =>
      vi.fn(async () => new Response(JSON.stringify(b), { status })) as unknown as typeof fetch;
    const base = 'http://runtime-broker:8095';
    expect((await fetchSchedule(base, 't', reply(200, body))).jobs).toHaveLength(2);
    await expect(fetchSchedule(base, 't', reply(404, {}))).rejects.toThrow(
      'RUNTIME_ACCEPTANCE_UNSUPPORTED',
    );
    await expect(fetchSchedule(base, 't', reply(200, { nope: 1 }))).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
  });
  it('shows the schedule per page, or a quiet note', () => {
    const schedule = demoSchedule(now);
    const lauf = html(TestRunBoard, { schedule });
    expect(lauf).toContain('täglich 06:00');
    expect(lauf).toContain('wöchentlich dienstags 06:00');
    expect(lauf).toContain('nachts 02:30');
    expect(lauf).toContain('in 14 Std.');
    expect(lauf).toContain('href="/testlaeufe/demo-4"');
    expect(lauf).not.toContain('nach jedem Merge');
    expect(html(AcceptanceBoard, { schedule })).toContain('nach jedem Merge');
    const missing = html(TestRunBoard, { schedule: null });
    expect(missing).toContain('Zeitplan noch nicht verfügbar');
    expect(missing).toContain('href="/testlaeufe/demo-4"');
  });
});

describe('detail pages', () => {
  it('redirects old detail URLs of test runs', () => {
    expect(detailRedirect(runs, 'demo-4', 'abnahmen')).toBe('/testlaeufe/demo-4');
    expect(detailRedirect(runs, 'demo-4', 'testlaeufe')).toBeNull();
    expect(detailRedirect(runs, 'demo-1', 'testlaeufe')).toBe('/abnahmen/demo-1');
    expect(detailRedirect(runs, 'demo-1', 'abnahmen')).toBeNull();
    expect(detailRedirect(runs, 'nope', 'abnahmen')).toBeNull();
    expect(detailRedirect(null, 'demo-1', 'abnahmen')).toBeNull();
  });
  it('links back to all test runs', () => {
    const out = renderToStaticMarkup(
      createElement(AcceptanceDetail, { loaded, id: 'demo-4', login: 'me', section: 'testruns' }),
    );
    expect(out).toContain('← Alle Testläufe');
    expect(out).toContain('href="/testlaeufe"');
    expect(
      renderToStaticMarkup(createElement(AcceptanceDetail, { loaded, id: 'demo-1', login: 'me' })),
    ).toContain('← Alle Abnahmen');
  });
});
