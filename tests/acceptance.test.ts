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
import {
  AcceptanceBoard,
  AcceptanceDetail,
  TestRunBoard,
  DocCheckBoard,
} from '../src/components/acceptance-board';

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
  it('rejects other shapes but keeps runs with unknown outcomes', () => {
    expect(acceptancesSchema.safeParse({}).success).toBe(false);
    const maybe = acceptancesSchema.safeParse([{ ...raw, outcome: 'maybe' }]);
    expect(maybe.success).toBe(true);
    expect(maybe.data?.[0]?.outcome).toBe('maybe');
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
      role: null,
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

describe('role runs (bug hunt, UI review)', () => {
  const hunt = {
    id: '20261216-1120548532-fehlersuche-8d784285',
    role: 'bug-hunt',
    repository: 'o/r',
    issue: 0,
    pullRequest: 0,
    status: 'completed',
    outcome: null,
    startedAt: '2026-12-16T05:00:00Z',
    finishedAt: '2026-12-16T05:05:00Z',
    costUsd: 2,
    summary: 'Zwei Funde.\n- Erster Fund\n- Zweiter Fund\nSchluss.',
    criteria: [],
    files: ['a.png'],
    followUpIssue: null,
    findings: [
      {
        title: 'Workflows leer statt Fehler',
        security: false,
        severity: 'low',
        steps: ['1. Anmelden.', '2. Reiter öffnen.'],
        observed: 'Leer',
        expected: 'Fehler',
        files: ['a.png'],
        acceptanceCriteria: ['x'],
        published: 'issue',
        reference: '277',
      },
      {
        title: 'Sitzung bleibt gültig',
        security: true,
        severity: 'high',
        steps: [],
        observed: 'o',
        expected: 'e',
        files: [],
        acceptanceCriteria: [],
        published: 'monitor',
      },
    ],
  };
  const parsed = acceptancesSchema.parse([hunt]);
  const run = parsed[0]!;

  it('has no task: no issue 0, no pull request 0', () => {
    expect(run.role).toBe('bug-hunt');
    expect(run.issueNumber).toBeNull();
    expect(run.pullRequest).toBeNull();
    expect(run.findings).toHaveLength(2);
    expect(acceptanceFiles(run)).toContain('a.png');
  });

  it('lists the run by its role and the number of findings', () => {
    const html = renderToStaticMarkup(
      createElement(TestRunBoard, {
        loaded: { acceptances: parsed, error: null },
        filter: { repository: null, outcome: null },
        login: 'j',
      }),
    );
    expect(html).toContain('o/r · Fehlersuche');
    expect(html).toContain('2 Funde');
    expect(html).not.toContain('issues/0');
    expect(html).not.toContain('#0');
  });

  it('shows the findings with their issue, steps and a readable summary', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceDetail, {
        loaded: { acceptances: parsed, error: null },
        id: hunt.id,
        login: 'j',
      }),
    );
    expect(html).toContain('Fehlersuche o/r');
    expect(html).toContain('https://github.com/o/r/issues/277');
    expect(html).toContain('<li>Anmelden.</li>');
    expect(html).toContain('nur hier im Monitor');
    expect(html).toContain('<li>Erster Fund</li><li>Zweiter Fund</li>');
    expect(html).not.toContain('issues/0');
    expect(html).not.toContain('PR #0');
    expect(html).not.toContain('Kriterien');
  });
});

describe('doc-check runs', () => {
  const base = {
    role: 'doc-check',
    repository: 'o/r',
    issue: 0,
    pullRequest: 0,
    startedAt: '2026-12-01T10:00:00Z',
    costUsd: 0.25,
  };
  const runs = [
    {
      ...base,
      id: 'd1',
      document: 'architecture',
      docStatus: 'up-to-date',
      summary: 'Alles passt',
    },
    {
      ...base,
      id: 'd2',
      document: { id: 'api' },
      status: 'completed',
      docStatus: 'drift',
      followUpIssue: 12,
      unknownField: 1,
      deviations: [
        {
          title: 'Falscher Pfad',
          codeLocation: 'src/a.ts:3',
          docLocation: 'README.md#api',
          observed: 'GET /v2',
          expected: 'GET /v1',
        },
        {},
      ],
    },
    {
      ...base,
      id: 'd3',
      documentId: 'ops',
      docStatus: 'missing',
      outline: ['Betrieb', 'Backup'],
    },
  ];
  const loaded = { acceptances: acceptancesSchema.parse(runs), error: null };
  const docNone = { repository: null, document: null, docStatus: null };

  it('shows docStatus translated, not the run status', () => {
    const html = renderToStaticMarkup(
      createElement(DocCheckBoard, { loaded, filter: docNone, login: 'x' }),
    );
    expect(html).not.toContain('completed');
    expect(html).not.toContain('abgeschlossen');
    const [only] = acceptancesSchema.parse([{ ...base, id: 'd9', status: 'completed' }]);
    const fallback = renderToStaticMarkup(
      createElement(DocCheckBoard, {
        loaded: { acceptances: [only!], error: null },
        filter: docNone,
        login: 'x',
      }),
    );
    expect(fallback).toContain('abgeschlossen');
    const odd = acceptancesSchema.parse([{ ...base, id: 'd8', docStatus: 'weird' }]);
    expect(
      renderToStaticMarkup(
        createElement(DocCheckBoard, {
          loaded: { acceptances: odd, error: null },
          filter: docNone,
          login: 'x',
        }),
      ),
    ).toContain('unbekannt (weird)');
  });

  it('lists runs with title, status, count and issue link, never #0', () => {
    const html = renderToStaticMarkup(
      createElement(DocCheckBoard, { loaded, filter: docNone, login: 'x' }),
    );
    expect(html).toContain('>architecture</a>');
    expect(html).toContain('>api</a>');
    expect(html).toContain('>ops</a>');
    expect(html).toContain('aktuell');
    expect(html).toContain('Abweichungen');
    expect(html).toContain('fehlt');
    expect(html).toContain('<td class="num">2</td>');
    expect(html).toContain('/o/r/issues/12');
    expect(html).not.toContain('#0');
  });

  it('shows deviations and the outline on the detail page without failing on gaps', () => {
    const detail = (id: string) =>
      renderToStaticMarkup(createElement(AcceptanceDetail, { loaded, id, login: 'x' }));
    const drift = detail('d2');
    for (const t of ['Falscher Pfad', 'src/a.ts:3', 'README.md#api', 'GET /v2', 'GET /v1'])
      expect(drift).toContain(t);
    expect(detail('d1')).toContain('Alles passt');
    const missing = detail('d3');
    expect(missing).toContain('Vorgeschlagene Gliederung');
    expect(missing).toContain('Backup');
    expect(missing).not.toContain('#0');
  });

  it('does not reject the response for malformed deviations, outline or status', () => {
    const odd = acceptancesSchema.parse([
      { ...base, id: 'e1', document: 'a', status: 'drift', deviations: 3 },
      { ...base, id: 'e2', document: 'b', status: 'drift', deviations: { count: 2 } },
      {
        ...base,
        id: 'e3',
        document: 'c',
        status: 'drift',
        deviations: ['Nur Text', null, 5, [], { title: 7, observed: null, expected: {} }],
      },
      { ...base, id: 'e4', document: null, status: 'weird', outline: 42, followUpIssue: null },
      { ...base, id: 'e5', document: 'e', status: null, deviations: null, outline: [null, {}] },
    ]);
    expect(odd).toHaveLength(5);
    expect(odd[0]?.deviations).toEqual([]);
    expect(odd[1]?.deviations).toEqual([]);
    expect(odd[2]?.deviations.map((d) => d.title)).toEqual(['Nur Text', 'Abweichung']);
    const loadedOdd = { acceptances: odd, error: null };
    const board = renderToStaticMarkup(
      createElement(DocCheckBoard, { loaded: loadedOdd, filter: docNone, login: 'x' }),
    );
    expect(board).toContain('>a</a>');
    expect(board).not.toContain('#0');
    for (const a of odd)
      expect(
        renderToStaticMarkup(
          createElement(AcceptanceDetail, { loaded: loadedOdd, id: a.id, login: 'x' }),
        ),
      ).toContain('Doku-Prüfung');
  });

  it('tolerates a run with neither document nor deviations', () => {
    const [a] = acceptancesSchema.parse([{ ...base, id: 'd4', status: 'missing' }]);
    expect(a?.deviations).toEqual([]);
    expect(
      renderToStaticMarkup(
        createElement(AcceptanceDetail, {
          loaded: { acceptances: [a!], error: null },
          id: 'd4',
          login: 'x',
        }),
      ),
    ).toContain('Doku-Prüfung');
  });
});

describe('pentest runs', () => {
  const base = {
    id: 'p1',
    role: 'pentest',
    repository: 'o/r',
    issue: 0,
    startedAt: '2026-12-01T10:00:00Z',
  };
  it('reads coverage, cwe and cvss, and defaults them when absent', () => {
    const withCoverage = acceptancesSchema.parse([
      {
        ...base,
        findings: [{ title: 'F', cwe: 'CWE-307', cvss: 'CVSS:3.1/AV:N' }],
        coverage: [{ area: 'session', status: 'tested', note: 'ok' }],
      },
    ]);
    expect(withCoverage[0]?.coverage).toEqual([{ area: 'session', status: 'tested', note: 'ok' }]);
    expect(withCoverage[0]?.findings[0]).toMatchObject({ cwe: 'CWE-307', cvss: 'CVSS:3.1/AV:N' });
    const without = acceptancesSchema.parse([{ ...base, findings: [{ title: 'F' }] }]);
    expect(without[0]?.coverage).toEqual([]);
    expect(without[0]?.findings[0]).toMatchObject({ cwe: null, cvss: null });
  });
  it('shows title, coverage table and finding details', () => {
    const loaded = { acceptances: demoAcceptances(new Date('2026-12-08T12:00:00Z')), error: null };
    const html = renderToStaticMarkup(
      createElement(AcceptanceDetail, { loaded, id: 'demo-5', login: 'me' }),
    );
    expect(html).toContain('Pentest munichdeveloper/controla');
    expect(html).toContain('Authentifizierung');
    expect(html).toContain('geprüft');
    expect(html).toContain('nicht anwendbar');
    expect(html).toContain('nicht geprüft');
    expect(html).toContain('CWE-307');
    expect(html).toContain('CVSS:3.1/AV:N');
    expect(html).toContain('nur hier im Monitor');
    const list = renderToStaticMarkup(
      createElement(TestRunBoard, {
        loaded,
        filter: { repository: null, outcome: null },
        login: 'me',
      }),
    );
    expect(list).toContain('munichdeveloper/controla · Pentest');
  });
});

describe('partial, unknown outcomes and development criteria', () => {
  const run = (over: object) => ({ ...raw, ...over });
  const show = (runs: unknown[]) =>
    renderToStaticMarkup(
      createElement(AcceptanceBoard, {
        loaded: { acceptances: acceptancesSchema.parse(runs), error: null },
        filter: { repository: null, outcome: null },
        login: 'me',
      }),
    );
  it('renders partial runs', () => {
    expect(show([run({ outcome: 'partial' })])).toContain('teilweise bestanden');
  });
  it('renders unknown outcomes raw', () => {
    const html = show([run({ outcome: 'weird' })]);
    expect(html).toContain('unbekannt (weird)');
  });
  it('labels covered_by_ci development criteria', () => {
    const html = renderToStaticMarkup(
      createElement(AcceptanceDetail, {
        loaded: {
          acceptances: acceptancesSchema.parse([
            run({
              criteria: [{ criterion: 'Lint', result: 'covered_by_ci', kind: 'development' }],
            }),
          ]),
          error: null,
        },
        id: raw.id,
        login: 'me',
      }),
    );
    expect(html).toContain('durch CI abgedeckt');
    expect(html).toContain('Entwicklung');
  });
});
