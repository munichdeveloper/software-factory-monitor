import { z } from 'zod';

/**
 * The Ops agent's audit log (software-factory#802, broker GET /v1/ops-audit): every action the
 * agent took when it stepped in, newest first, paged with `nextBefore`. The page only reads it.
 */
export const opsActions = [
  'ops-run-ordered',
  'ops-rework-ordered',
  'order-failed',
  'conflict-run',
  'dead-end',
  'issue-created',
  'issue-updated',
  'issue-commented',
  'issue-closed',
  'collective-issue',
  'ops-run-result',
] as const;
export type OpsAction = (typeof opsActions)[number];
export const opsActionLabels: Record<string, string> = {
  'ops-run-ordered': 'Ops-Lauf beauftragt',
  'ops-rework-ordered': 'Nacharbeit beauftragt',
  'order-failed': 'Auftrag fehlgeschlagen',
  'conflict-run': 'Konfliktlauf',
  'dead-end': 'Sackgasse',
  'issue-created': 'Issue angelegt',
  'issue-updated': 'Issue geändert',
  'issue-commented': 'Issue kommentiert',
  'issue-closed': 'Issue geschlossen',
  'collective-issue': 'Sammel-Issue',
  'ops-run-result': 'Laufergebnis',
};
/** The German word for an action kind; an unknown kind is shown as sent. */
export const opsActionLabel = (action: string) => opsActionLabels[action] ?? action;

const nullableInt = z.number().int().nullable().default(null);
/**
 * The broker names the time `at` and the hang's key `itemKey` (software-factory#802); older
 * drafts of this page used `occurredAt` and `stuckKey`. Both spellings are accepted.
 */
const brokerNames = (raw: unknown) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  return { ...r, occurredAt: r.occurredAt ?? r.at, stuckKey: r.stuckKey ?? r.itemKey ?? null };
};
export const opsEntrySchema = z.preprocess(
  brokerNames,
  z.object({
    id: z.union([z.string(), z.number()]).transform(String),
    occurredAt: z.string(),
    repository: z.string(),
    issueNumber: nullableInt,
    prNumber: nullableInt,
    action: z.string(),
    summary: z.string().nullable().default(null),
    details: z.record(z.string(), z.unknown()).nullable().default(null),
    stuckKey: z.string().nullable().default(null),
    executionId: z.string().nullable().default(null),
  }),
);
export type OpsEntry = z.output<typeof opsEntrySchema>;
export const opsAuditSchema = z.object({
  entries: z.array(opsEntrySchema),
  nextBefore: z.union([z.string(), z.number()]).nullable().default(null),
});
export type OpsPage = { entries: OpsEntry[]; nextBefore: string | null };

/** Time windows offered on the page, in days. */
export const opsPeriods = [
  { days: 1, label: '24 h' },
  { days: 7, label: '7 Tage' },
  { days: 30, label: '30 Tage' },
  { days: 90, label: '90 Tage' },
] as const;
export const opsPageSize = 50;

export type OpsQuery = {
  days: number;
  repository: string | null;
  issue: number | null;
  action: string | null;
  before: string | null;
};
type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);
/** The filters from the page's search params; anything invalid falls back to "no filter". */
export function opsQuery(params: Record<string, Param>): OpsQuery {
  const days = Number(first(params.days));
  const repository = (first(params.repository) ?? '').trim();
  const issue = Number((first(params.issue) ?? '').replace(/^#/, ''));
  const action = first(params.action) ?? '';
  const before = (first(params.before) ?? '').trim();
  return {
    days: opsPeriods.some((p) => p.days === days) ? days : 7,
    repository: /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repository)
      ? repository
      : null,
    issue: Number.isInteger(issue) && issue > 0 ? issue : null,
    action: (opsActions as readonly string[]).includes(action) ? action : null,
    before: /^[A-Za-z0-9_.:+-]{1,100}$/.test(before) ? before : null,
  };
}
/** The page's URL for a query, so other pages and "Mehr laden" can link to it. */
export function opsHref(query: Partial<OpsQuery>): string {
  const p = new URLSearchParams();
  if (query.days && query.days !== 7) p.set('days', String(query.days));
  if (query.repository) p.set('repository', query.repository);
  if (query.issue) p.set('issue', String(query.issue));
  if (query.action) p.set('action', query.action);
  if (query.before) p.set('before', query.before);
  const s = p.toString();
  return s ? `/ops?${s}` : '/ops';
}

export async function fetchOpsAudit(
  baseUrl: string,
  token: string,
  query: OpsQuery,
  fetcher: typeof fetch = fetch,
): Promise<OpsPage> {
  const url = new URL('/v1/ops-audit', baseUrl);
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'runtime-broker' &&
    url.hostname !== '127.0.0.1'
  )
    throw new Error('RUNTIME_URL_INSECURE');
  url.searchParams.set('days', String(query.days));
  url.searchParams.set('limit', String(opsPageSize));
  if (query.repository) url.searchParams.set('repository', query.repository);
  if (query.issue) url.searchParams.set('issue', String(query.issue));
  if (query.action) url.searchParams.set('action', query.action);
  if (query.before) url.searchParams.set('before', query.before);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('RUNTIME_UNREACHABLE');
  }
  if (response.status === 401) throw new Error('RUNTIME_UNAUTHORIZED');
  if (response.status === 404) throw new Error('RUNTIME_OPS_UNSUPPORTED');
  if (!response.ok) throw new Error('RUNTIME_FAILED');
  const parsed = opsAuditSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error('RUNTIME_INVALID_RESPONSE');
  const { entries, nextBefore } = parsed.data;
  return {
    entries: [...entries].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    nextBefore: nextBefore === null ? null : String(nextBefore),
  };
}

/** One rendered detail: plain text, a link (text + href), or a list of texts. */
export type OpsDetailValue =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; href: string }
  | { type: 'list'; items: string[] }
  | { type: 'code'; items: string[] };
export type OpsDetail = { label: string; value: OpsDetailValue };

const repoRe = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const github = (repository: string, path: string) =>
  repoRe.test(repository) ? `https://github.com/${repository}/${path}` : null;
export const issueUrl = (repository: string, n: number) => github(repository, `issues/${n}`);
export const prUrl = (repository: string, n: number) => github(repository, `pull/${n}`);
export const commitUrl = (repository: string, sha: string) =>
  /^[0-9a-f]{7,64}$/i.test(sha) ? github(repository, `commit/${sha}`) : null;

const asText = (v: unknown): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null;
const asList = (v: unknown): string[] | null => {
  if (Array.isArray(v)) return v.map((x) => asText(x) ?? JSON.stringify(x));
  const t = asText(v);
  return t === null ? null : [t];
};
const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

const statusLabels: Record<string, string> = {
  success: 'Erfolgreich',
  failure: 'Fehlgeschlagen',
  failed: 'Fehlgeschlagen',
  blocked: 'Blockiert',
  'no-changes': 'Keine Änderungen',
};
/** Duration as "2 Min. 5 Sek." from milliseconds. */
export function opsDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} Sek.`;
  const m = Math.floor(s / 60);
  return m < 60
    ? `${m} Min.${s % 60 ? ` ${s % 60} Sek.` : ''}`
    : `${Math.floor(m / 60)} Std. ${m % 60} Min.`;
}
export const opsCost = (usd: number) =>
  `${new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(usd)} $`;

type Spec = {
  label: string;
  keys: string[];
  kind:
    | 'text'
    | 'list'
    | 'commit'
    | 'pr'
    | 'files'
    | 'status'
    | 'duration'
    | 'cost'
    | 'untrusted'
    | 'issue'
    | 'publication'
    | 'minutes';
};
const specs: Spec[] = [
  { label: 'Art des Hängers', keys: ['kinds', 'stuckKind', 'kind'], kind: 'list' },
  { label: 'Gründe der Factory', keys: ['factoryReasons', 'reasons'], kind: 'list' },
  { label: 'Grund', keys: ['reason'], kind: 'text' },
  { label: 'sf:ops-Issue', keys: ['issue'], kind: 'issue' },
  { label: 'Quellen des Kontexts', keys: ['contextSources', 'sources'], kind: 'list' },
  { label: 'Head-Commit', keys: ['headSha', 'head'], kind: 'commit' },
  { label: 'Basis-Commit', keys: ['baseSha', 'base'], kind: 'commit' },
  { label: 'Status', keys: ['status'], kind: 'status' },
  {
    label: 'Zusammenfassung des Laufs (ungeprüfter Text)',
    keys: ['runSummary', 'summary'],
    kind: 'untrusted',
  },
  { label: 'Geänderte Dateien', keys: ['changedFiles', 'files'], kind: 'files' },
  { label: 'Neuer Commit', keys: ['newHeadSha', 'newHead'], kind: 'commit' },
  { label: 'Branch', keys: ['branch'], kind: 'text' },
  { label: 'Fortgesetzter PR', keys: ['oldPrNumber', 'previousPrNumber'], kind: 'pr' },
  { label: 'Neuer PR', keys: ['newPrNumber'], kind: 'pr' },
  { label: 'Pull Request', keys: ['pullRequest'], kind: 'publication' },
  { label: 'Laufzeit', keys: ['durationMs'], kind: 'duration' },
  { label: 'Laufzeit', keys: ['minutes'], kind: 'minutes' },
  { label: 'Kontext (gekürzt)', keys: ['context'], kind: 'untrusted' },
  { label: 'Modell', keys: ['model'], kind: 'text' },
  { label: 'Kosten', keys: ['costUsd', 'cost'], kind: 'cost' },
];

/**
 * The entry's details as labelled values: known fields first (commits and PRs as GitHub links),
 * then every unknown field as a key/value pair. Texts stay plain strings; the page renders them
 * as text only, never as HTML or Markdown.
 */
export function opsDetails(entry: Pick<OpsEntry, 'repository' | 'details'>): OpsDetail[] {
  const raw = entry.details ?? {};
  const used = new Set<string>();
  const out: OpsDetail[] = [];
  for (const spec of specs) {
    const key = spec.keys.find((k) => raw[k] !== undefined && raw[k] !== null);
    if (!key) continue;
    used.add(key);
    const v = raw[key];
    let value: OpsDetailValue | null = null;
    if (spec.kind === 'text') {
      const t = asText(v);
      if (t !== null) value = { type: 'text', text: t };
    } else if (spec.kind === 'status') {
      const t = asText(v);
      if (t !== null) value = { type: 'text', text: statusLabels[t] ?? t };
    } else if (spec.kind === 'list') {
      const l = asList(v);
      if (l) value = { type: 'list', items: l };
    } else if (spec.kind === 'files') {
      const l = asList(v);
      if (l) value = { type: 'code', items: l };
    } else if (spec.kind === 'commit') {
      const t = asText(v);
      const href = t ? commitUrl(entry.repository, t) : null;
      if (t) value = href ? { type: 'link', text: t.slice(0, 7), href } : { type: 'text', text: t };
    } else if (spec.kind === 'pr') {
      const n = asNumber(v);
      const href = n !== null ? prUrl(entry.repository, n) : null;
      if (n !== null)
        value = href ? { type: 'link', text: `#${n}`, href } : { type: 'text', text: `#${n}` };
    } else if (spec.kind === 'untrusted') {
      // A run's text arrives as { untrusted: true, text } or as a plain string.
      const t =
        asText(v) ??
        (v && typeof v === 'object' ? asText((v as Record<string, unknown>).text) : null);
      if (t !== null) value = { type: 'text', text: t };
    } else if (spec.kind === 'issue') {
      const i = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
      const n = i ? asNumber(i.number) : asNumber(v);
      const title = i ? asText(i.title) : null;
      if (n !== null) {
        const url = i ? asText(i.url) : null;
        const href =
          url && /^https:\/\/github\.com\/[^\s]+$/.test(url) ? url : issueUrl(entry.repository, n);
        const text = `#${n}${title ? ` ${title}` : ''}`;
        value = href ? { type: 'link', text, href } : { type: 'text', text };
      }
    } else if (spec.kind === 'publication') {
      const pr = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
      const n = pr ? asNumber(pr.number) : null;
      if (n !== null) {
        const mode = asText(pr!.mode);
        const replaced = asNumber(pr!.replacedNumber);
        const how =
          mode === 'replaced'
            ? `ersetzt${replaced !== null ? ` #${replaced}` : ''}`
            : mode === 'continued'
              ? 'fortgesetzt'
              : 'neu geöffnet';
        const href = prUrl(entry.repository, n);
        value = href
          ? { type: 'link', text: `#${n} (${how})`, href }
          : { type: 'text', text: `#${n} (${how})` };
      }
    } else if (spec.kind === 'minutes') {
      const n = asNumber(v);
      if (n !== null) value = { type: 'text', text: opsDuration(n * 60000) };
    } else if (spec.kind === 'duration') {
      const n = asNumber(v);
      if (n !== null) value = { type: 'text', text: opsDuration(n) };
    } else if (spec.kind === 'cost') {
      const n = asNumber(v);
      if (n !== null) value = { type: 'text', text: opsCost(n) };
    }
    if (value) out.push({ label: spec.label, value });
    else used.delete(key);
  }
  for (const [key, v] of Object.entries(raw)) {
    if (used.has(key) || v === null || v === undefined) continue;
    out.push({
      label: key,
      value: { type: 'text', text: asText(v) ?? JSON.stringify(v) },
    });
  }
  return out;
}
