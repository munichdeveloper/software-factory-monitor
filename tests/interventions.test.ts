import { describe, expect, it, vi } from 'vitest';
import { fetchIncidents, fetchInterventionRate } from '../src/lib/interventions';
import { interventionOptions, rateFor, rateText } from '../src/lib/interventions-query';

const token = 'q'.repeat(32);
const base = 'http://runtime-broker:8095';
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

// The broker's reply shape (software-factory src/runtime/incidents.ts, interventionRate()).
const metrics = {
  incidents: 4,
  escalations: 1,
  completedTasks: 16,
  interventionRate: 0.25,
  tasksWithIncidentShare: 0.125,
  codingRuns: 20,
  incidentsPerCodingRun: 0.2,
  approvals: 0,
};
const block = {
  ...metrics,
  modules: { start: 0, coding: 1, merge: 3 },
  series: [{ start: '2026-11-20', ...metrics, incidents: 1, completedTasks: 4 }],
};
const rateBody = {
  generatedAt: '2026-11-27T00:00:00.000Z',
  days: 7,
  bucket: 'day',
  repository: null,
  total: block,
  repositories: [
    { ...block, repository: 'o/r', incidents: 3, interventionRate: 0.2 },
    { ...block, repository: 'o/s', incidents: 1, interventionRate: null },
  ],
};

describe('intervention rate client', () => {
  it('reads the rate with token, days and bucket', async () => {
    const fetcher = reply(200, rateBody);
    const view = await fetchInterventionRate(base, token, { days: 7, bucket: 'day' }, fetcher);
    expect(view.rate).toBe(0.25);
    expect(view.approvals).toBe(0);
    expect(view.incidentsPerRun).toBe(0.2);
    expect(view.tasksWithInterventionShare).toBe(0.125);
    expect(view.series[0]).toEqual({
      period: '2026-11-20',
      incidents: 1,
      completedTasks: 4,
      rate: 0.25,
    });
    expect(view.byModule).toEqual([
      { module: 'merge', incidents: 3 },
      { module: 'coding', incidents: 1 },
    ]);
    expect(view.repositories[0]?.repository).toBe('o/r');
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(url)).toBe(`${base}/v1/intervention-rate?days=7&bucket=day`);
    expect((init as RequestInit).headers).toEqual({ Authorization: `Bearer ${token}` });
  });
  it('keeps a null rate and renders it as a dash', async () => {
    const view = await fetchInterventionRate(
      base,
      token,
      { days: 30, bucket: 'week' },
      reply(200, {
        ...rateBody,
        total: {
          ...block,
          incidents: 0,
          escalations: 0,
          completedTasks: 0,
          interventionRate: null,
          series: [],
          modules: {},
        },
        repositories: [],
      }),
    );
    expect(view.rate).toBeNull();
    expect(rateText(view.rate)).toBe('–');
    expect(rateText(0.256)).toBe('26 %');
  });
  it('maps 404, 401, errors and bad bodies to fixed codes', async () => {
    const call = (status: number, body: unknown = {}) =>
      fetchInterventionRate(base, token, { days: 7, bucket: 'day' }, reply(status, body));
    await expect(call(404)).rejects.toThrow('RUNTIME_INTERVENTIONS_UNSUPPORTED');
    await expect(call(401)).rejects.toThrow('RUNTIME_UNAUTHORIZED');
    await expect(call(500)).rejects.toThrow('RUNTIME_FAILED');
    await expect(call(200, { rate: 'x' })).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
  });
  it('rejects an empty object or renamed core fields instead of showing zeros', async () => {
    const call = (body: unknown) =>
      fetchInterventionRate(base, token, { days: 7, bucket: 'day' }, reply(200, body));
    await expect(call({})).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    const without = (key: string, rename?: string) => {
      const total: Record<string, unknown> = { ...block };
      if (rename) total[rename] = total[key];
      delete total[key];
      return { ...rateBody, total };
    };
    await expect(call(without('interventionRate'))).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    await expect(call(without('completedTasks', 'completed'))).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
    await expect(call(without('series'))).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    // The flat shape the page used before (rate at the top level) is not the broker's reply.
    await expect(call({ ...block, rate: 0.25, byModule: [], repositories: [] })).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
    const { repositories: _r, ...noRepositories } = rateBody;
    void _r;
    await expect(call(noRepositories)).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
  });
  it('refuses an insecure URL', async () => {
    await expect(
      fetchInterventionRate(
        'http://example.com',
        token,
        { days: 7, bucket: 'day' },
        reply(200, {}),
      ),
    ).rejects.toThrow('RUNTIME_URL_INSECURE');
  });
});

describe('incidents client', () => {
  // The broker's IncidentView (software-factory src/runtime/incidents.ts).
  const incident = (at: string, over = {}) => ({
    id: 1,
    repository: 'o/r',
    issueNumber: 1,
    prNumber: null,
    trigger: 'comment',
    symptom: 's',
    cause: '',
    measure: 'm',
    actor: 'human',
    result: 'resolved',
    actions: 1,
    module: 'merge-review',
    escalation: false,
    occurredAt: at,
    lastActionAt: at,
    resolvedAt: null,
    effort: { actions: 1, durationMs: null, costUsd: null },
    ...over,
  });
  it('returns newest first, at most 50, and filters by repository', async () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      incident(new Date(Date.UTC(2026, 10, 1, i)).toISOString()),
    );
    const fetcher = reply(200, { incidents: many });
    const list = await fetchIncidents(base, token, { days: 30, repository: 'o/r' }, fetcher);
    expect(list).toHaveLength(50);
    expect(list[0]!.at).toBe(new Date(Date.UTC(2026, 10, 1, 59)).toISOString());
    expect(list[0]!.escalated).toBe(false);
    expect(list[0]!.action).toBe('m');
    expect(list[0]!.outcome).toBe('resolved');
    expect(list[0]!.module).toBe('merge-review');
    expect(String((fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0])).toBe(
      `${base}/v1/incidents?days=30&repository=o%2Fr`,
    );
  });
  it('accepts an empty list and maps 404', async () => {
    expect(
      await fetchIncidents(
        base,
        token,
        { days: 7, repository: null },
        reply(200, { incidents: [] }),
      ),
    ).toEqual([]);
    await expect(
      fetchIncidents(base, token, { days: 7, repository: null }, reply(404, {})),
    ).rejects.toThrow('RUNTIME_INTERVENTIONS_UNSUPPORTED');
  });
  it('rejects a reply without the incidents list', async () => {
    const call = (body: unknown) =>
      fetchIncidents(base, token, { days: 7, repository: null }, reply(200, body));
    await expect(call({})).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    await expect(call({ items: [] })).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
  });
});

describe('figures for the selected repository', () => {
  it('uses the totals without a repository and the repository block otherwise', async () => {
    const view = await fetchInterventionRate(
      base,
      token,
      { days: 7, bucket: 'day' },
      reply(200, rateBody),
    );
    expect(rateFor(view, null)?.incidents).toBe(4);
    expect(rateFor(view, 'o/r')?.incidents).toBe(3);
    expect(rateFor(view, 'o/s')?.rate).toBeNull();
    expect(rateFor(view, 'o/x')).toBeNull();
  });
});

describe('intervention options', () => {
  it('defaults to day and all repositories and rejects bad input', () => {
    expect(interventionOptions({})).toEqual({ bucket: 'day', series: null });
    expect(interventionOptions({ bucket: 'week', series: 'o/r' })).toEqual({
      bucket: 'week',
      series: 'o/r',
    });
    expect(interventionOptions({ bucket: 'x', series: 'not a repo' })).toEqual({
      bucket: 'day',
      series: null,
    });
  });
});
