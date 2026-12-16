import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OpsRow } from '../src/components/ops-board';
import { demoOpsAudit } from '../src/lib/demo';
import {
  fetchOpsAudit,
  opsActions,
  opsDetails,
  opsHref,
  opsQuery,
  type OpsEntry,
} from '../src/lib/ops';

const token = 'test-token';
const base = 'http://runtime-broker:8095';
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const entry = (over: Partial<OpsEntry> = {}) => ({
  id: '7',
  occurredAt: '2026-12-01T10:00:00.000Z',
  repository: 'o/r',
  issueNumber: 3,
  prNumber: 5,
  action: 'ops-run-result',
  summary: 'fertig',
  details: null,
  stuckKey: null,
  executionId: null,
  ...over,
});
const query = opsQuery({});

describe('ops audit client', () => {
  it('sends token and filters, and returns entries newest first with nextBefore', async () => {
    const fetcher = reply(200, {
      entries: [
        entry({ id: '1', occurredAt: '2026-12-01T09:00:00Z' }),
        entry({ id: '2', occurredAt: '2026-12-01T11:00:00Z' }),
      ],
      nextBefore: 'abc',
    });
    const page = await fetchOpsAudit(
      base,
      token,
      { ...query, days: 30, repository: 'o/r', issue: 3, action: 'dead-end', before: 'xyz' },
      fetcher,
    );
    const [url, init] = vi.mocked(fetcher).mock.calls[0]!;
    const u = new URL(String(url));
    expect(u.pathname).toBe('/v1/ops-audit');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      days: '30',
      repository: 'o/r',
      issue: '3',
      action: 'dead-end',
      before: 'xyz',
    });
    expect((init as RequestInit).headers).toEqual({ Authorization: `Bearer ${token}` });
    expect(page.entries.map((e) => e.id)).toEqual(['2', '1']);
    expect(page.nextBefore).toBe('abc');
  });
  it('maps 404 to the unsupported code, outages to unreachable', async () => {
    await expect(fetchOpsAudit(base, token, query, reply(404, {}))).rejects.toThrow(
      'RUNTIME_OPS_UNSUPPORTED',
    );
    const down = vi.fn(async () => {
      throw new Error('x');
    }) as unknown as typeof fetch;
    await expect(fetchOpsAudit(base, token, query, down)).rejects.toThrow('RUNTIME_UNREACHABLE');
    await expect(fetchOpsAudit(base, token, query, reply(200, { nope: 1 }))).rejects.toThrow(
      'RUNTIME_INVALID_RESPONSE',
    );
  });
});

describe('ops filters', () => {
  it('reads valid filters from the URL and ignores invalid ones', () => {
    expect(
      opsQuery({ days: '30', repository: 'o/r', issue: '#12', action: 'dead-end', before: 'b1' }),
    ).toEqual({ days: 30, repository: 'o/r', issue: 12, action: 'dead-end', before: 'b1' });
    expect(opsQuery({ days: '5', repository: 'x', issue: '-1', action: 'nope' })).toEqual({
      days: 7,
      repository: null,
      issue: null,
      action: null,
      before: null,
    });
  });
  it('builds links other pages can use', () => {
    expect(opsHref({ days: 7 })).toBe('/ops');
    expect(opsHref({ days: 1, repository: 'o/r', issue: 4 })).toBe(
      '/ops?days=1&repository=o%2Fr&issue=4',
    );
  });
  it('demo data covers every action and filters', () => {
    const all = demoOpsAudit({ ...query, days: 90 }).entries;
    for (const a of opsActions) expect(all.some((e) => e.action === a)).toBe(true);
    const some = demoOpsAudit({ ...query, days: 90, action: 'dead-end', issue: 33 }).entries;
    expect(some).toHaveLength(1);
  });
});

describe('ops run result display', () => {
  const run = entry({
    details: {
      status: 'success',
      summary: '<script>alert(1)</script> **fett**',
      newHeadSha: 'c'.repeat(40),
      changedFiles: ['src/a.ts', 'tests/a.test.ts'],
      branch: 'factory/issue-3',
      oldPrNumber: 5,
      newPrNumber: 6,
      durationMs: 125000,
      model: 'claude-sonnet-5-5',
      costUsd: 0.5,
      extra: { a: 1 },
    },
  });
  it('structures known and unknown details', () => {
    const d = Object.fromEntries(opsDetails(run).map((x) => [x.label, x.value]));
    expect(d['Neuer Commit']).toEqual({
      type: 'link',
      text: 'ccccccc',
      href: `https://github.com/o/r/commit/${'c'.repeat(40)}`,
    });
    expect(d['Geänderte Dateien']).toEqual({
      type: 'code',
      items: ['src/a.ts', 'tests/a.test.ts'],
    });
    expect(d['Laufzeit']).toEqual({ type: 'text', text: '2 Min. 5 Sek.' });
    expect(d['extra']).toEqual({ type: 'text', text: '{"a":1}' });
  });
  it('renders changed files and links, and escapes texts', () => {
    const html = renderToStaticMarkup(createElement(OpsRow, { entry: run }));
    expect(html).toContain('<code>src/a.ts</code>');
    expect(html).toContain('href="https://github.com/o/r/pull/6"');
    expect(html).toContain('href="https://github.com/o/r/issues/3"');
    expect(html).toContain('Laufergebnis');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; **fett**');
    expect(html).not.toContain('<script>');
  });
});
