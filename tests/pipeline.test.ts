import { describe, expect, it } from 'vitest';
import { demoQueue } from '../src/lib/demo';
import {
  mergeLabel,
  mergeRunIndex,
  pipeline,
  pullRequestPipeline,
  runOutcome,
  runPipeline,
} from '../src/lib/pipeline';
import {
  pullRequestGroup,
  queueViewSchema,
  type QueueEntry,
  type QueuePullRequest,
} from '../src/lib/queue';

const entries = demoQueue(new Date('2026-11-19T12:00:00Z')).repositories.flatMap((r) => r.entries);
const of = (issue: number) => entries.find((e) => e.issueNumber === issue)!;
const states = (entry: QueueEntry) => pipeline(entry).map((s) => `${s.key}:${s.state}`);

describe('pipeline of several passes', () => {
  it('keeps the open pull request visible behind failed follow-ups (#188)', () => {
    const entry = of(188);
    expect(states(entry)).toEqual([
      'start:done',
      'coding:done',
      'validation:done',
      'checks:done',
      'review:person',
      'merge:pending',
    ]);
    expect(pipeline(entry)[1]!.note).toBe('Nacharbeit 2 fehlgeschlagen: NO_CHANGES');
    expect(mergeRunIndex(entry)).toBe(0);
    expect(mergeLabel(entry)).toBe('KI-Review: zurückgestellt');
    expect(runPipeline(entry, 0).map((s) => s.state)).toEqual(pipeline(entry).map((s) => s.state));
    expect(
      runPipeline(entry, 2)
        .map((s) => `${s.key}:${s.state}`)
        .slice(0, 3),
    ).toEqual(['start:done', 'coding:failed', 'validation:pending']);
  });
  it('shows a successful pass without later runs up to its merge step', () => {
    const entry = of(211);
    expect(mergeRunIndex(entry)).toBe(0);
    expect(mergeLabel(entry)).toBe('KI-Review läuft');
    expect(runPipeline(entry, 0).map((s) => s.state)).toEqual(pipeline(entry).map((s) => s.state));
  });
  it('has no merge pass for a task without a pull request', () => {
    const entry = of(137);
    expect(mergeRunIndex(entry)).toBe(-1);
    expect(mergeLabel(entry)).toBeNull();
    expect(pipeline(entry)[1]!.state).toBe('failed');
  });
});

describe('pipeline', () => {
  it('ticks finished steps, highlights the running one and leaves the rest open', () => {
    expect(states(of(214))).toEqual([
      'start:done',
      'coding:current',
      'validation:pending',
      'checks:pending',
      'review:pending',
      'merge:pending',
    ]);
    expect(pipeline(of(214))[1]!.note).toBe(
      'Lauf 2 · Nacharbeit (Validierung) · claude-opus-5-6 · 2 von 3 Versuchen verbraucht',
    );
  });
  it('follows the merge pass: checks, review with risk, approval and merged', () => {
    expect(states(of(143)).slice(3)).toEqual(['checks:current', 'review:pending', 'merge:pending']);
    expect(states(of(211)).slice(3)).toEqual(['checks:done', 'review:current', 'merge:pending']);
    expect(pipeline(of(211))[4]!.note).toBe('Risiko mittel');
    expect(states(of(208)).slice(3)).toEqual(['checks:done', 'review:done', 'merge:person']);
    expect(states(of(205))).toEqual(pipeline(of(205)).map((s) => `${s.key}:done`));
  });
  it('marks a rejected review as failed with the rework that follows', () => {
    const review = pipeline(of(140))[4]!;
    expect(review.state).toBe('failed');
    expect(review.note).toBe('KI-Entscheidung: request_changes · Risiko mittel · Nacharbeit folgt');
  });
  it('shows waits before the start and a failed task at its coding step', () => {
    expect(states(of(216))[0]).toBe('start:waiting');
    expect(pipeline(of(216))[0]!.note).toBe('Wartet auf freien Slot');
    expect(states(of(142))[0]).toBe('start:person');
    expect(states(of(131))[0]).toBe('start:person');
    const coding = pipeline(of(137))[1]!;
    expect(coding.state).toBe('failed');
    expect(coding.note).toContain('3 von 3 Versuchen verbraucht');
  });
  it('marks a failed validation and the rework that follows', () => {
    const blocked: QueueEntry = {
      ...of(214),
      stage: 'retry',
      reason: 'CHECK_FAILED',
      run: null,
      runs: [of(214).runs[0]!],
    };
    expect(states(blocked).slice(1, 3)).toEqual(['coding:done', 'validation:failed']);
    expect(pipeline(blocked)[2]!.note).toBe(
      'Unabhängige Validierung: Checks fehlgeschlagen · Nacharbeit folgt',
    );
  });
  it('still draws a pipeline from the stage alone for a broker without attempts', () => {
    const old = queueViewSchema.parse({
      generatedAt: '2026-11-19T12:00:00Z',
      reconcileIntervalSeconds: 180,
      repositories: [
        {
          repositoryId: 1,
          repository: 'o/r',
          observedAt: null,
          outcome: null,
          failure: null,
          slots: null,
          entries: [
            {
              issueNumber: 1,
              title: 'T',
              url: 'https://github.com/o/r/issues/1',
              stage: 'awaiting-pr',
              status: 'awaiting-pr',
              priority: null,
              attempts: { used: 1, max: 3 },
              since: '2026-11-19T11:00:00Z',
              run: null,
              reason: null,
              retryAt: null,
              waitsForSlot: false,
              dependsOn: [],
              pullRequests: ['https://github.com/o/r/pull/2'],
            },
          ],
        },
      ],
    });
    const entry = old.repositories[0]!.entries[0]!;
    expect(entry.runs).toEqual([]);
    expect(states(entry)).toEqual([
      'start:done',
      'coding:done',
      'validation:done',
      'checks:pending',
      'review:pending',
      'merge:person',
    ]);
  });
});

describe('runs and attempts', () => {
  const run = of(211).runs[0]!;
  const failedRun = (error: string, extra: Partial<typeof run> = {}) => ({
    ...run,
    outcome: 'failed',
    validation: null,
    error,
    model: null,
    ...extra,
  });
  const retryRun = { ...run, executionId: 'retry', kind: 'retry', model: null };
  const entry = (used: number, first: typeof run): QueueEntry => ({
    ...of(211),
    merge: null,
    attempts: { used, max: 3 },
    runs: [first, retryRun],
  });
  it('charges no attempt for a run without a provider account', () => {
    const value = entry(0, failedRun('PROVIDER_EXHAUSTED'));
    const text = 'Kein Konto verfügbar (kostet keinen Versuch)';
    expect(pipeline(value)[1]!.note).toBe('Lauf 2 · Wiederholung · 0 von 3 Versuchen verbraucht');
    expect(runOutcome(value.runs[0]!)).toBe(text);
    expect(runPipeline(value, 0)[1]!.note).toBe(`Lauf 1 · ${text}`);
    expect(runPipeline(value, 1)[1]!.note).toBe('Lauf 2 · Wiederholung');
    const waiting = { ...value, stage: 'retry', run: null, runs: [value.runs[0]!] };
    expect(pipeline(waiting)[1]!.note).toBe(
      `Lauf 1 · 0 von 3 Versuchen verbraucht · ${text} · Wiederholung geplant`,
    );
  });
  it('numbers a failed run and its retry as runs, with the attempts of the broker', () => {
    const value = entry(1, failedRun('NO_CHANGES'));
    expect(pipeline(value)[1]!.note).toBe('Lauf 2 · Wiederholung · 1 von 3 Versuchen verbraucht');
    expect(runOutcome(value.runs[0]!)).toBe('fehlgeschlagen');
    expect(runPipeline(value, 0)[1]!.note).toBe('Lauf 1 · NO_CHANGES');
    expect(runPipeline(value, 1)[1]!.note).toBe('Lauf 2 · Wiederholung');
  });
  it('says in the list of passes that a failed runner setup costs no attempt', () => {
    const value = entry(0, failedRun('SETUP', { infrastructure: true }));
    expect(runOutcome(value.runs[0]!)).toBe('Runner-Fehler (kostet keinen Versuch)');
    expect(runPipeline(value, 0)[1]!.note).toBe(
      'Lauf 1 · Runner-Einrichtung fehlgeschlagen (kostet keinen Versuch)',
    );
  });
});

describe('adopted pull requests (sf:automerge)', () => {
  const pr = (step: string, extra: Partial<QueuePullRequest> = {}): QueuePullRequest => ({
    number: 43,
    url: 'https://github.com/owner/repo/pull/43',
    title: 'Beispiel',
    state: 'open',
    mergedAt: null,
    merge: { pullRequest: 43, step, detail: null, risk: 'high', at: '2026-11-22T00:50:00Z' },
    ...extra,
  });
  const prStates = (value: QueuePullRequest) =>
    pullRequestPipeline(value).map((s) => `${s.key}:${s.state}`);
  it('shows only checks, review and merge, and groups them for the summary', () => {
    expect(prStates(pr('review'))).toEqual(['checks:done', 'review:current', 'merge:pending']);
    expect(pullRequestPipeline(pr('review'))[1]!.note).toBe('Risiko hoch');
    expect(pullRequestGroup(pr('review'))).toBe('active');
    expect(prStates(pr('handover'))).toEqual(['checks:done', 'review:person', 'merge:pending']);
    expect(pullRequestGroup(pr('handover'))).toBe('person');
    expect(pullRequestGroup(pr('checks-failed'))).toBe('stuck');
    expect(pullRequestGroup(pr('review-rejected'))).toBe('person');
    expect(prStates(pr('review-rejected'))).toEqual([
      'checks:done',
      'review:person',
      'merge:pending',
    ]);
    expect(prStates(pr('merged', { mergedAt: '2026-11-22T01:00:00Z' }))).toEqual([
      'checks:done',
      'review:done',
      'merge:done',
    ]);
    expect(pullRequestGroup(pr('handover', { state: 'closed' }))).toBe('done');
    expect(prStates(pr('handover', { state: 'closed' }))[2]).toBe('merge:skipped');
  });
  it('parses a broker without the field as no pull requests', () => {
    const view = queueViewSchema.parse({
      generatedAt: '2026-11-22T00:00:00Z',
      reconcileIntervalSeconds: null,
      repositories: [
        {
          repositoryId: 1,
          repository: 'o/r',
          observedAt: null,
          outcome: null,
          failure: null,
          slots: null,
          entries: [],
        },
      ],
    });
    expect(view.repositories[0]!.pullRequests).toEqual([]);
  });
});
