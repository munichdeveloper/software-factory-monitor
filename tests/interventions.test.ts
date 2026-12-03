import { describe, expect, it, vi } from 'vitest';
import { fetchIncidents, fetchInterventionRate } from '../src/lib/interventions';
import { interventionOptions, rateFor, rateText } from '../src/lib/interventions-query';

const token = 'q'.repeat(32);
const base = 'http://runtime-broker:8095';
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

const block = {
  incidents: 4,
  escalations: 1,
  completedTasks: 16,
  rate: 0.25,
  series: [{ period: '2026-11-20T00:00:00Z', incidents: 1, completedTasks: 4, rate: 0.25 }],
  byModule: [{ module: 'merge', incidents: 3 }],
};
const rateBody = {
  ...block,
  repositories: [
    { ...block, repository: 'o/r', incidents: 3, rate: 0.2 },
    { ...block, repository: 'o/s', incidents: 1, rate: null },
  ],
};

describe('intervention rate client', () => {
  it('reads the rate with token, days and bucket', async () => {
    const fetcher = reply(200, rateBody);
    const view = await fetchInterventionRate(base, token, { days: 7, bucket: 'day' }, fetcher);
    expect(view.rate).toBe(0.25);
    expect(view.approvals).toBe(0);
    expect(view.incidentsPerRun).toBeNull();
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
        incidents: 0,
        escalations: 0,
        completedTasks: 0,
        rate: null,
        series: [],
        byModule: [],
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
      const body: Record<string, unknown> = { ...rateBody };
      if (rename) body[rename] = body[key];
      delete body[key];
      return body;
    };
    await expect(call(without('rate'))).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    await expect(call(without('completedTasks', 'completed'))).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
    await expect(call(without('series'))).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
    await expect(call(without('repositories'))).rejects.toThrow('RUNTIME_INVALID_RESPONSE');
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
  const incident = (at: string, over = {}) => ({
    at,
    repository: 'o/r',
    issueNumber: 1,
    prNumber: null,
    symptom: 's',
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
