import type { QueueEntry, QueuePullRequest, QueueRun } from './queue';
import { reasonLabels, stageLabels } from './labels';
import { withoutCommand } from './approval';

/**
 * A task's way through the Factory as a pipeline: start, coding, independent validation, the pull request's checks,
 * the AI review and the merge. Derived from the broker's queue entry only. An older broker without attempts and merge
 * progress still gets a pipeline from the stage alone.
 */
export const pipelineSteps = [
  'start',
  'coding',
  'validation',
  'checks',
  'review',
  'merge',
] as const;
export type PipelineStepKey = (typeof pipelineSteps)[number];
/**
 * done: finished; current: the Factory works on it now; waiting: waits for the Factory (slot, next pass, retry);
 * person: waits for a person; failed: failed or rejected; pending: not reached yet; skipped: not part of this run.
 */
export type StepState =
  'done' | 'current' | 'waiting' | 'person' | 'failed' | 'pending' | 'skipped';
export interface PipelineStep {
  key: PipelineStepKey;
  label: string;
  state: StepState;
  note: string | null;
}

export const stepLabels: Record<PipelineStepKey, string> = {
  start: 'Start',
  coding: 'Coding',
  validation: 'Validierung',
  checks: 'PR-Checks',
  review: 'KI-Review',
  merge: 'Merge',
};
export const stepStateLabels: Record<StepState, string> = {
  done: 'erledigt',
  current: 'läuft',
  waiting: 'wartet',
  person: 'wartet auf dich',
  failed: 'fehlgeschlagen',
  pending: 'ausstehend',
  skipped: 'entfällt',
};
export const runKindLabels: Record<string, string> = {
  first: 'Erster Lauf',
  retry: 'Wiederholung',
  rework: 'Nacharbeit (Validierung)',
  review: 'Nacharbeit (Review)',
  conflict: 'Konfliktlösung',
};
const riskLabels: Record<string, string> = {
  low: 'niedrig',
  medium: 'mittel',
  high: 'hoch',
  critical: 'kritisch',
};
const reason = (code: string | null) => (code ? (reasonLabels[code] ?? code) : null);
const join = (...parts: (string | null | undefined | false)[]) =>
  parts
    .filter((p): p is string => !!p)
    .map((p) => p.replace(/\.$/, ''))
    .join(' · ') || null;

/** The attempts the broker says are used. The monitor never counts them itself: not every run costs one. */
const usedAttempts = ({ attempts }: QueueEntry) =>
  `${attempts.used} von ${attempts.max} Versuchen verbraucht`;

/** A short note on one run: its position in the list, which says nothing about the attempts used. */
const runNote = (run: QueueRun, number: number) =>
  join(`Lauf ${number}`, run.kind !== 'first' && (runKindLabels[run.kind] ?? run.kind), run.model);

/** Where the task stands, on the coding step: the latest run and the used attempts (older brokers: only those). */
function codingNote(entry: QueueEntry) {
  const latest = entry.runs.at(-1);
  if (!latest) return entry.attempts.used ? usedAttempts(entry) : null;
  return join(runNote(latest, entry.runs.length), usedAttempts(entry));
}

/** Why a run failed; runs without a usable provider account or runner cost no attempt. */
function failure(run: QueueRun) {
  if (run.error === 'PROVIDER_EXHAUSTED') return reason(run.error);
  if (run.infrastructure) return 'Runner-Einrichtung fehlgeschlagen (kostet keinen Versuch)';
  return reason(run.error);
}

/** A run's result in one or two words, for the list of passes. */
export function runOutcome(run: QueueRun): string {
  if (run.active) return 'läuft';
  if (run.error === 'PROVIDER_EXHAUSTED') return reason(run.error)!;
  if (run.validation === 'passed' && run.outcome === 'success') return 'validiert';
  if (run.validation === 'failed') return 'Validierung fehlgeschlagen';
  if (run.infrastructure) return 'Runner-Fehler (kostet keinen Versuch)';
  const labels: Record<string, string> = {
    success: 'erfolgreich',
    blocked: 'abgebrochen',
    failed: 'fehlgeschlagen',
    cancelled: 'abgebrochen',
    needs_approval: 'fragt nach Freigabe',
  };
  return labels[run.outcome ?? ''] ?? 'unbekannt';
}

/** Applies the merge pass's progress to the steps after the validation. */
function mergeSteps(
  entry: QueueEntry,
  set: (key: PipelineStepKey, state: StepState, note?: string | null) => void,
) {
  const merge = entry.merge;
  const later = entry.stage === 'retry' ? 'Nacharbeit folgt' : null;
  if (entry.mergedAt || merge?.step === 'merged') {
    set('checks', 'done');
    set('review', 'done', merge?.risk ? `Risiko ${riskLabels[merge.risk] ?? merge.risk}` : null);
    set('merge', 'done');
    return;
  }
  if (!merge) {
    if (entry.stage === 'closed') {
      set('checks', 'skipped');
      set('review', 'skipped');
      set('merge', 'skipped', 'ohne Merge geschlossen');
    } else if (entry.stage === 'awaiting-pr') {
      // No merge pass reached this pull request (merging off, or not since the broker started): a person merges.
      set('checks', 'pending');
      set('review', 'pending');
      set('merge', 'person', 'PR prüfen und mergen');
    }
    return;
  }
  const risk = merge.risk ? `Risiko ${riskLabels[merge.risk] ?? merge.risk}` : null;
  switch (merge.step) {
    case 'checks':
      set('checks', 'current', merge.detail);
      return;
    case 'branch-update':
      set('checks', 'current', join('Branch wird auf die Basis aktualisiert', merge.detail));
      return;
    case 'checks-failed':
      set('checks', 'failed', merge.detail);
      return;
    case 'conflict':
      set('checks', 'failed', join('Merge-Konflikt mit der Basis', later));
      return;
    case 'review':
      set('checks', 'done');
      set('review', 'current', join(risk, merge.detail));
      return;
    case 'review-rejected':
      set('checks', 'done');
      set('review', 'failed', join(withoutCommand(merge.detail), risk, later));
      return;
    case 'handover':
      set('checks', 'done');
      set('review', 'person', join(withoutCommand(merge.detail), risk, 'Übergabe an dich'));
      return;
    case 'approval-required':
      set('checks', 'done');
      set('review', 'done', risk);
      set('merge', 'person', withoutCommand(merge.detail) ?? 'Freigabe nötig');
      return;
    case 'gate':
      set('checks', 'done');
      set('review', 'done', risk);
      set('merge', 'waiting', merge.detail);
      return;
    case 'merging':
      set('checks', 'done');
      set('review', 'done', risk);
      set('merge', 'current');
      return;
    case 'stopped':
      set('merge', 'person', merge.detail);
      return;
    case 'error':
      set('merge', 'failed', join(merge.detail, 'nächster Durchlauf versucht es erneut'));
      return;
    default:
      set('merge', 'waiting', merge.step);
  }
}

export function pipeline(entry: QueueEntry): PipelineStep[] {
  const steps = new Map<PipelineStepKey, PipelineStep>(
    pipelineSteps.map((key) => [
      key,
      { key, label: stepLabels[key], state: 'pending', note: null },
    ]),
  );
  const set = (key: PipelineStepKey, state: StepState, note: string | null = null) => {
    steps.set(key, { key, label: stepLabels[key], state, note });
  };
  const runs = entry.runs;
  const latest = runs.at(-1);
  const running = latest?.active || (!runs.length && !!entry.run);
  const startStages = [
    'queued',
    'awaiting-grant',
    'awaiting-approval',
    'awaiting-subscription-approval',
    'refused',
    'starting',
  ];
  const retryWaiting = entry.stage === 'retry' && !running;

  // Start: grant, slot and admission. Done once an attempt ran.
  if (!running && startStages.includes(entry.stage)) {
    const text =
      entry.stage === 'queued' && entry.waitsForSlot
        ? 'Wartet auf freien Slot'
        : stageLabels[entry.stage];
    const state: StepState =
      entry.stage === 'refused'
        ? 'failed'
        : entry.stage === 'awaiting-grant' ||
            entry.stage === 'awaiting-approval' ||
            entry.stage === 'awaiting-subscription-approval'
          ? 'person'
          : entry.stage === 'starting'
            ? 'current'
            : 'waiting';
    set('start', state, join(text, entry.stage === 'refused' && reason(entry.reason)));
    // A further attempt waiting for its grant or slot keeps the earlier runs visible on the coding step.
    if (latest) set('coding', 'waiting', join(codingNote(entry), 'nächster Lauf wartet'));
    return [...steps.values()];
  }
  if (entry.stage === 'blocked' && !runs.length && !entry.run) {
    set('start', 'person', reason(entry.reason));
    return [...steps.values()];
  }
  set('start', 'done');

  // Coding and its independent validation (both run in the same runner: validation starts after the agent).
  if (running) {
    const phase = latest?.phase ?? entry.run?.phase ?? null;
    if (phase === 'awaiting-approval')
      set('coding', 'person', join('wartet auf Freigabe im Manager', codingNote(entry)));
    else set('coding', 'current', codingNote(entry));
    set('validation', 'pending', 'folgt im selben Lauf');
    return [...steps.values()];
  }
  if (!latest) {
    // Older broker: the stage is all there is.
    if (['awaiting-pr', 'closed'].includes(entry.stage)) {
      set('coding', 'done', codingNote(entry));
      set('validation', 'done');
    } else if (entry.stage === 'retry' || entry.stage === 'failed' || entry.stage === 'blocked') {
      const validation = entry.reason === 'CHECK_FAILED';
      set(
        'coding',
        validation ? 'done' : entry.stage === 'retry' ? 'waiting' : 'failed',
        codingNote(entry),
      );
      if (validation)
        set(
          'validation',
          'failed',
          join(reason(entry.reason), entry.stage === 'retry' && 'Nacharbeit folgt'),
        );
      else if (entry.stage !== 'retry')
        set('coding', 'failed', join(codingNote(entry), reason(entry.reason)));
      return [...steps.values()];
    }
    mergeSteps(entry, set);
    return [...steps.values()];
  }

  const note = codingNote(entry);
  const failed =
    latest.outcome === 'failed' || latest.outcome === 'cancelled' || latest.outcome === null;
  // A failed follow-up publishes nothing: the open pull request still stands as the last successful run left it.
  const published = failed ? mergeRunIndex(entry) : -1;
  if (published >= 0 && published < runs.length - 1) {
    const tail = runs.length - 1 - published;
    const why = failure(latest) ?? latest.outcome;
    set('start', 'done');
    set('coding', 'done', `Nacharbeit ${tail} fehlgeschlagen: ${why}`);
    set(
      'validation',
      runs[published]!.validation === 'passed' ? 'done' : 'skipped',
      runs[published]!.validation === 'passed' ? null : 'nicht konfiguriert',
    );
    mergeSteps(entry, set);
    return [...steps.values()];
  }
  if (latest.outcome === 'failed' || latest.outcome === 'cancelled' || latest.outcome === null) {
    const why = failure(latest);
    set(
      'coding',
      retryWaiting ? 'waiting' : 'failed',
      join(note, why, retryWaiting && 'Wiederholung geplant'),
    );
    return [...steps.values()];
  }
  if (latest.outcome === 'needs_approval') {
    set('coding', 'person', join(note, 'Worker fragt nach Freigabe'));
    return [...steps.values()];
  }
  const validationFailed = latest.validation && latest.validation !== 'passed';
  if (latest.outcome === 'blocked' && !validationFailed) {
    set('coding', retryWaiting ? 'waiting' : 'person', join(note, 'Worker hat abgebrochen'));
    set('validation', latest.validation === 'passed' ? 'done' : 'skipped');
    return [...steps.values()];
  }
  set('coding', 'done', note);
  if (validationFailed) {
    set(
      'validation',
      'failed',
      join(
        reason(entry.reason) ?? latest.validation,
        retryWaiting ? 'Nacharbeit folgt' : entry.stage === 'blocked' ? 'Nacharbeit nötig' : null,
      ),
    );
    return [...steps.values()];
  }
  set(
    'validation',
    latest.validation === 'passed' ? 'done' : 'skipped',
    latest.validation === 'passed' ? null : 'nicht konfiguriert',
  );
  mergeSteps(entry, set);
  return [...steps.values()];
}

/** An adopted pull request (no task, no coding): only the steps of the merge pass. */
export function pullRequestPipeline(pr: QueuePullRequest): PipelineStep[] {
  const keys: PipelineStepKey[] = ['checks', 'review', 'merge'];
  const steps = new Map<PipelineStepKey, PipelineStep>(
    keys.map((key) => [key, { key, label: stepLabels[key], state: 'pending', note: null }]),
  );
  const set = (key: PipelineStepKey, state: StepState, note: string | null = null) => {
    steps.set(key, { key, label: stepLabels[key], state, note });
  };
  if (pr.state === 'closed' && !pr.mergedAt && pr.merge.step !== 'merged') {
    set('checks', 'skipped');
    set('review', 'skipped');
    set('merge', 'skipped', 'ohne Merge geschlossen');
    return [...steps.values()];
  }
  mergeSteps({ merge: pr.merge, mergedAt: pr.mergedAt, stage: 'awaiting-pr' } as QueueEntry, set);
  // No rework worker for an adopted pull request: after a rejected or deferred review a person decides.
  if (pr.merge.step === 'review-rejected')
    set('review', 'person', join(steps.get('review')!.note, 'Übergabe an dich'));
  return [...steps.values()];
}

/** Whether a run produced the pull request's state: it succeeded and its validation passed or is not configured. */
const succeeded = (run: QueueRun) =>
  run.outcome === 'success' && !run.active && (!run.validation || run.validation === 'passed');

/** Index of the run the entry's merge progress belongs to (the last successful one), or -1 without a pull request. */
export function mergeRunIndex(entry: QueueEntry): number {
  if (!entry.merge && !entry.mergedAt) return -1;
  return entry.runs.findLastIndex(succeeded);
}

/** The step a pass stands at, from the merge progress: "KI-Review: zurückgestellt", "PR-Checks laufen", "gemergt". */
export function mergeLabel(entry: QueueEntry): string | null {
  const merge = entry.merge;
  if (entry.mergedAt || merge?.step === 'merged') return 'gemergt';
  if (!merge) return null;
  const deferred = /defer/i.test(merge.detail ?? '');
  switch (merge.step) {
    case 'checks':
      return 'PR-Checks laufen';
    case 'branch-update':
      return 'Branch wird aktualisiert';
    case 'checks-failed':
      return 'PR-Checks fehlgeschlagen';
    case 'conflict':
      return 'Merge-Konflikt';
    case 'review':
      return 'KI-Review läuft';
    case 'review-rejected':
      return deferred ? 'KI-Review: zurückgestellt' : 'KI-Review: Änderungen angefordert';
    case 'handover':
      return deferred ? 'KI-Review: zurückgestellt' : 'KI-Review: Übergabe an dich';
    case 'approval-required':
      return 'Merge: Freigabe nötig';
    case 'gate':
      return 'Merge wartet';
    case 'merging':
      return 'Merge läuft';
    case 'stopped':
      return 'Merge angehalten';
    case 'error':
      return 'Merge: Fehler';
    default:
      return `Merge: ${merge.step}`;
  }
}

/** The pipeline one pass reached: the merge steps for the pass the pull request belongs to, otherwise its own result. */
export function runPipeline(entry: QueueEntry, index: number): PipelineStep[] {
  const run = entry.runs[index]!;
  const steps = new Map<PipelineStepKey, PipelineStep>(
    pipelineSteps.map((key) => [
      key,
      { key, label: stepLabels[key], state: 'pending', note: null },
    ]),
  );
  const set = (key: PipelineStepKey, state: StepState, note: string | null = null) => {
    steps.set(key, { key, label: stepLabels[key], state, note });
  };
  const note = runNote(run, index + 1);
  set('start', 'done');
  if (run.active) {
    set('coding', 'current', note);
    set('validation', 'pending', 'folgt im selben Lauf');
  } else if (run.outcome === 'failed' || run.outcome === 'cancelled' || run.outcome === null) {
    set('coding', 'failed', join(note, failure(run)));
  } else if (run.outcome === 'needs_approval') {
    set('coding', 'person', join(note, 'Worker fragt nach Freigabe'));
  } else if (run.validation && run.validation !== 'passed') {
    set('coding', 'done', note);
    set('validation', 'failed', reason(run.validation) ?? run.validation);
  } else if (run.outcome === 'blocked') {
    set('coding', 'person', join(note, 'Worker hat abgebrochen'));
  } else {
    set('coding', 'done', note);
    set(
      'validation',
      run.validation === 'passed' ? 'done' : 'skipped',
      run.validation === 'passed' ? null : 'nicht konfiguriert',
    );
    if (index === mergeRunIndex(entry)) mergeSteps(entry, set);
  }
  return [...steps.values()];
}
