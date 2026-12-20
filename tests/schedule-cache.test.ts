import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoAcceptances, demoSchedule } from '../src/lib/demo';

const fetchSchedule = vi.fn();
vi.mock('../src/lib/acceptance', async (orig) => ({
  ...(await orig<typeof import('../src/lib/acceptance')>()),
  fetchSchedule: (...a: unknown[]) => fetchSchedule(...a),
}));
vi.mock('next/link', () => ({
  default: (p: { prefetch?: boolean; href: string; children?: unknown }) =>
    createElement('a', { href: p.href, 'data-prefetch': String(p.prefetch) }, p.children as never),
}));
vi.mock('../src/lib/env', () => ({
  demoMode: () => false,
  env: () => ({
    FACTORY_RUNTIME_URL: 'http://broker.invalid',
    FACTORY_MONITOR_TOKEN: 'test-token',
  }),
}));

import { loadSchedule, resetScheduleCache } from '../src/lib/load';
import { AcceptanceBoard, DocCheckBoard, TestRunBoard } from '../src/components/acceptance-board';
import { MainNav } from '../src/components/main-nav';

const now = new Date('2026-12-20T12:00:00Z');

describe('loadSchedule cache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    fetchSchedule.mockReset();
    fetchSchedule.mockResolvedValue(demoSchedule());
    resetScheduleCache();
  });
  afterEach(() => vi.useRealTimers());

  it('reuses the result within 60 s and refetches afterwards', async () => {
    await loadSchedule();
    vi.setSystemTime(now.getTime() + 59_000);
    await loadSchedule();
    expect(fetchSchedule).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now.getTime() + 61_000);
    await loadSchedule();
    expect(fetchSchedule).toHaveBeenCalledTimes(2);
  });

  it('shares one request between parallel calls', async () => {
    await Promise.all([loadSchedule(), loadSchedule(), loadSchedule()]);
    expect(fetchSchedule).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    fetchSchedule.mockRejectedValueOnce(new Error('x'));
    expect(await loadSchedule()).toBeNull();
    expect(await loadSchedule()).not.toBeNull();
    expect(fetchSchedule).toHaveBeenCalledTimes(2);
  });
});

describe('prefetch', () => {
  const none = { repository: null, outcome: null, role: null };
  const doc = { repository: null, document: null, docStatus: null };
  const loaded = { acceptances: demoAcceptances(now), error: null };
  const props = { loaded, login: 'me', now: now.getTime(), schedule: demoSchedule() };
  const pages = {
    abnahmen: renderToStaticMarkup(createElement(AcceptanceBoard, { ...props, filter: none })),
    testlaeufe: renderToStaticMarkup(createElement(TestRunBoard, { ...props, filter: none })),
    doku: renderToStaticMarkup(createElement(DocCheckBoard, { ...props, filter: doc })),
    nav: renderToStaticMarkup(createElement(MainNav, { current: 'queue' })),
  };
  it.each(Object.entries(pages))('%s links disable prefetch', (_name, html) => {
    const anchors = html.match(/<a [^>]*data-prefetch[^>]*>/g) ?? [];
    expect(anchors.length).toBeGreaterThan(0);
    expect(html.match(/data-prefetch="false"/g)).toHaveLength(anchors.length);
  });
});
