import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import {
  acceptanceFilter,
  acceptanceFiles,
  acceptancesSchema,
  contentTypeOf,
  fetchAcceptances,
} from '../src/lib/acceptance';
import { demoAcceptances } from '../src/lib/demo';
import { AcceptanceBoard, AcceptanceDetail } from '../src/components/acceptance-board';

const token = 'q'.repeat(32);
const base = 'http://runtime-broker:8095';
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const raw = {
  id: 'a1',
  repository: 'o/r',
  issue: { number: 5, title: 'Titel' },
  pullRequest: 6,
  outcome: 'failed',
  startedAt: '2026-12-01T10:00:00Z',
  finishedAt: '2026-12-01T10:05:00Z',
  costUsd: 0.5,
  summary: 'Zusammenfassung',
  criteria: [{ criterion: 'K1', result: 'failed', observed: 'Nichts', files: ['k1.png'] }],
  video: 'run.webm',
  trace: 'trace.zip',
  followUpIssue: 9,
};

const brokerRuns = {
  runs: [
    {
      id: 'r1',
      repository: 'o/r',
      issue: 5,
      pullRequest: 6,
      outcome: 'passed',
      status: 'completed',
      startedAt: '2026-12-01T10:00:00Z',
      finishedAt: '2026-12-01T10:05:00Z',
      costUsd: 0.5,
      summary: 'ok',
      criteria: [{ criterion: 'K1', result: 'passed', observed: null, files: ['k1.png'] }],
      files: ['k1.png', 'lauf.webm', 'trace.zip'],
      followUpIssue: null,
    },
    {
      id: 'r2',
      repository: 'o/r',
      issue: 7,
      pullRequest: null,
      outcome: null,
      status: 'deferred',
      startedAt: '2026-12-02T10:00:00Z',
      finishedAt: null,
      costUsd: null,
      summary: null,
      criteria: [],
      files: [],
      followUpIssue: null,
    },
  ],
};

describe('broker reply shape', () => {
  const parsed = acceptancesSchema.parse(brokerRuns);
  const render = (el: unknown, props: object) =>
    renderToStaticMarkup(createElement(el as never, props));
  const none = { repository: null, outcome: null };
  it('reads runs, numeric issues, null outcomes and files', () => {
    expect(parsed[0]).toMatchObject({
      issueNumber: 5,
      issueTitle: null,
      video: 'lauf.webm',
      trace: 'trace.zip',
    });
    expect(acceptanceFiles(parsed[0]!)).toEqual(['k1.png', 'lauf.webm', 'trace.zip']);
    expect(parsed[1]).toMatchObject({ outcome: null, status: 'deferred' });
    expect(acceptancesSchema.safeParse({ runs: 'x' }).success).toBe(false);
  });
  it('lists, filters and shows the detail', () => {
    const loaded = { acceptances: parsed, error: null };
    const all = render(AcceptanceBoard, { loaded, filter: none, login: 'me' });
    expect(all).toContain('o/r#5');
    expect(all).toContain('verschoben');
    expect(all).toContain('https://github.com/o/r/issues/7');
    const failed = render(AcceptanceBoard, {
      loaded,
      filter: { repository: null, outcome: 'passed' },
      login: 'me',
    });
    expect(failed).toContain('href="/abnahmen/r1"');
    expect(failed).not.toContain('href="/abnahmen/r2"');
    const detail = render(AcceptanceDetail, { loaded, id: 'r1', login: 'me' });
    expect(detail).toContain('<video');
    expect(detail).toContain('/api/abnahmen/r1/trace.zip');
    expect(render(AcceptanceDetail, { loaded, id: 'r2', login: 'me' })).toContain('verschoben');
  });
});

describe('acceptance schema', () => {
  it('maps the broker reply', () => {
    const [a] = acceptancesSchema.parse([raw]);
    expect(a).toMatchObject({ id: 'a1', issueNumber: 5, issueTitle: 'Titel', followUpIssue: 9 });
    expect(acceptanceFiles(a!)).toEqual(['k1.png', 'run.webm', 'trace.zip']);
  });
  it('rejects other shapes and unknown outcomes', () => {
    expect(acceptancesSchema.safeParse({}).success).toBe(false);
    expect(acceptancesSchema.safeParse([{ ...raw, outcome: 'maybe' }]).success).toBe(false);
    expect(acceptancesSchema.safeParse([{ id: 'x' }]).success).toBe(false);
  });
  it('fetches newest first with token and days, and fails on invalid replies', async () => {
    const older = { ...raw, id: 'a0', startedAt: '2026-11-30T10:00:00Z' };
    const fetcher = reply(200, [older, raw]);
    const list = await fetchAcceptances(base, token, { days: 14 }, fetcher);
    expect(list.map((a) => a.id)).toEqual(['a1', 'a0']);
    const [url, init] = (fetcher as unknown as { mock: { calls: [URL, RequestInit][] } }).mock
      .calls[0]!;
    expect(String(url)).toBe(`${base}/v1/acceptance?days=14`);
    expect(init.headers).toEqual({ Authorization: `Bearer ${token}` });
    await expect(fetchAcceptances(base, token, { days: 14 }, reply(200, {}))).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
    await expect(fetchAcceptances(base, token, { days: 14 }, reply(401, {}))).rejects.toThrow(
      'RUNTIME_UNAUTHORIZED',
    );
  });
  it('knows content types and filters', () => {
    expect(contentTypeOf('a.PNG')).toBe('image/png');
    expect(contentTypeOf('x.bin')).toBe('application/octet-stream');
    expect(acceptanceFilter({ outcome: 'bogus', repository: 'o/r' })).toEqual({
      repository: 'o/r',
      outcome: null,
    });
  });
});

const { loadAcceptances, currentUser, fetchFile } = vi.hoisted(() => ({
  loadAcceptances: vi.fn(),
  currentUser: vi.fn(),
  fetchFile: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ currentUser: () => currentUser() }));
vi.mock('@/lib/env', () => ({
  demoMode: () => false,
  env: () => ({ FACTORY_RUNTIME_URL: 'http://runtime-broker:8095', FACTORY_MONITOR_TOKEN: 'x' }),
}));
vi.mock('@/lib/load', () => ({ loadAcceptances: (d: number) => loadAcceptances(d) }));
vi.mock('@/lib/acceptance', async (orig) => ({
  ...(await orig<typeof import('../src/lib/acceptance')>()),
  fetchAcceptanceFile: (...args: unknown[]) => fetchFile(...args),
}));

describe('file route', () => {
  const call = async (id: string, name: string) => {
    const { GET } = await import('../src/app/api/abnahmen/[id]/[name]/route');
    return GET(new Request('http://x/api'), { params: Promise.resolve({ id, name }) });
  };
  const [a] = acceptancesSchema.parse([raw]);
  loadAcceptances.mockResolvedValue({ acceptances: [a], error: null });

  it('refuses anonymous requests without calling the broker', async () => {
    currentUser.mockResolvedValue(null);
    expect((await call('a1', 'k1.png')).status).toBe(401);
    expect(fetchFile).not.toHaveBeenCalled();
  });
  it('rejects names not listed for the run', async () => {
    currentUser.mockResolvedValue({ id: 1 });
    expect((await call('a1', '../secret')).status).toBe(404);
    expect((await call('a1', 'other.png')).status).toBe(404);
    expect((await call('zz', 'k1.png')).status).toBe(404);
    expect(fetchFile).not.toHaveBeenCalled();
  });
  it('serves a listed file', async () => {
    currentUser.mockResolvedValue({ id: 1 });
    fetchFile.mockResolvedValue(new Response('png', { status: 200 }));
    const res = await call('a1', 'k1.png');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(await res.text()).toBe('png');
  });
});

describe('acceptance pages', () => {
  const loaded = { acceptances: demoAcceptances(new Date('2026-12-08T12:00:00Z')), error: null };
  const none = { repository: null, outcome: null };
  it('lists runs with badges and links', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceBoard, { loaded, filter: none, login: 'me' }),
    );
    expect(html).toContain('bestanden');
    expect(html).toContain('fehlgeschlagen');
    expect(html).toContain('href="/abnahmen/demo-1"');
    expect(html).toContain('https://github.com/munichdeveloper/software-factory/issues/77');
  });
  it('filters by outcome', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceBoard, {
        loaded,
        filter: { repository: null, outcome: 'failed' },
        login: 'me',
      }),
    );
    expect(html).toContain('href="/abnahmen/demo-2"');
    expect(html).not.toContain('href="/abnahmen/demo-1"');
  });
  it('shows an error instead of an empty list', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceBoard, {
        loaded: { acceptances: null, error: 'RUNTIME_INVALID_RESPONSE' },
        filter: none,
        login: 'me',
      }),
    );
    expect(html).toContain('unerwartete Antwort');
    expect(html).not.toContain('Keine Abnahmen');
  });
  it('shows the detail with image, video and trace', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceDetail, { loaded, id: 'demo-1', login: 'me' }),
    );
    expect(html).toContain('/api/abnahmen/demo-1/liste.png');
    expect(html).toContain('<video');
    expect(html).toContain('trace.zip');
  });
});
