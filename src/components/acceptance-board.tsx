import Link from 'next/link';
import type { ReactNode } from 'react';
import { MainNav } from '@/components/main-nav';
import {
  acceptanceRole,
  isDocCheckRun,
  cadenceLabel,
  coverageAreaLabels,
  durationLabel,
  scheduleJobsFor,
  testRunRoles,
  triggerLabel,
  type Schedule,
  coverageStatusLabels,
  docStatusLabels,
  fileHref,
  isImage,
  criterionResultLabels,
  outcomeLabels,
  outcomes,
  publishedLabels,
  roleLabels,
  runTitle,
  statusLabels,
  textBlocks,
  type Acceptance,
  type CoverageEntry,
  type Deviation,
  type Finding,
  type Outcome,
  type Suggestion,
} from '@/lib/acceptance';
import { errorLabels } from '@/lib/labels';
import type { LoadedAcceptances } from '@/lib/load';
import { clock, relative } from '@/lib/time';

type Filter = { repository: string | null; outcome: Outcome | null; role?: string | null };
const badgeClass: Record<Outcome, string> = {
  passed: 'active',
  partial: 'waiting',
  failed: 'stuck',
  not_testable: 'person',
};
const issueUrl = (repository: string, issue: number) =>
  `https://github.com/${repository}/issues/${issue}`;
const cost = (usd: number | null) =>
  usd === null
    ? '–'
    : new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'USD' }).format(usd);
function href(path: string, filter: Filter, change: Partial<Filter>, withRole: boolean) {
  const next = { ...filter, ...change };
  const params = new URLSearchParams();
  if (withRole && next.role) params.set('role', next.role);
  if (next.repository) params.set('repository', next.repository);
  if (next.outcome) params.set('outcome', next.outcome);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
const OutcomeBadge = ({
  outcome,
  status,
  labels = outcomeLabels,
}: {
  outcome: string | null;
  status?: string | null;
  labels?: Record<string, string>;
}) => (
  <span className={`badge ${outcome ? (badgeClass[outcome as Outcome] ?? '') : ''}`}>
    {outcome
      ? (labels[outcome] ?? unknownStatus(outcome))
      : status
        ? (statusLabels[status] ?? unknownStatus(status))
        : 'offen'}
  </span>
);

function Header({
  title,
  login,
  sub,
  current = 'acceptance',
}: {
  title: string;
  login: string;
  sub?: string;
  current?: Section;
}) {
  return (
    <header className="top">
      <div>
        <MainNav current={current} linked={!!sub} />
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      <div className="actions">
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="ghost" title={`Angemeldet als ${login}`}>
            Abmelden
          </button>
        </form>
      </div>
    </header>
  );
}

const isDocCheck = (a: Acceptance) => a.role === 'doc-check';
const docBadgeClass: Record<string, string> = {
  'up-to-date': 'active',
  drift: 'stuck',
  missing: 'person',
};
const unknownStatus = (value: string) => `unbekannt (${value})`;
/** Result of the doc check (`docStatus`); without it the run status, never a raw English word. */
const DocStatusBadge = ({ run }: { run: Pick<Acceptance, 'docStatus' | 'status'> }) => {
  const { docStatus, status } = run;
  const label = docStatus
    ? (docStatusLabels[docStatus] ?? unknownStatus(docStatus))
    : status
      ? (statusLabels[status] ?? unknownStatus(status))
      : 'offen';
  return <span className={`badge ${docBadgeClass[docStatus ?? ''] ?? ''}`}>{label}</span>;
};
function deviationCount(a: Acceptance): string {
  const n = a.deviations.length;
  return n === 1 ? '1 Abweichung' : `${n} Abweichungen`;
}
function DeviationItem({ deviation: d }: { deviation: Deviation }) {
  return (
    <li>
      <strong>{d.title}</strong>
      {d.codeLocation && (
        <span className="muted">
          <em>Code:</em> {d.codeLocation}
        </span>
      )}
      {d.docLocation && (
        <span className="muted">
          <em>Dokument:</em> {d.docLocation}
        </span>
      )}
      {d.observed && (
        <span>
          <em>Beobachtet:</em> {d.observed}
        </span>
      )}
      {d.expected && (
        <span>
          <em>Erwartet:</em> {d.expected}
        </span>
      )}
    </li>
  );
}
const coverageBadgeClass: Record<string, string> = {
  tested: 'active',
  'not-applicable': 'person',
  'not-tested': 'stuck',
};
function CoverageTable({ coverage }: { coverage: CoverageEntry[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Bereich</th>
          <th>Status</th>
          <th>Notiz</th>
        </tr>
      </thead>
      <tbody>
        {coverage.map((c, i) => (
          <tr key={i}>
            <td>{coverageAreaLabels[c.area] ?? c.area}</td>
            <td>
              <span className={`badge ${coverageBadgeClass[c.status] ?? ''}`}>
                {coverageStatusLabels[c.status] ?? c.status}
              </span>
            </td>
            <td>{c.note ?? ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function findingCount(a: Acceptance): string {
  const n = a.findings.length;
  return n === 1 ? '1 Fund' : `${n} Funde`;
}
/** A model's text as paragraphs and a list instead of one block. */
function Text({ text }: { text: string }) {
  // Consecutive list items form one list; everything else is a paragraph.
  const groups: { kind: 'p' | 'li'; texts: string[] }[] = [];
  for (const block of textBlocks(text)) {
    const last = groups.at(-1);
    if (block.kind === 'li' && last?.kind === 'li') last.texts.push(block.text);
    else groups.push({ kind: block.kind, texts: [block.text] });
  }
  return (
    <div className="text-blocks">
      {groups.map((g, i) =>
        g.kind === 'p' ? (
          <p key={i}>{g.texts[0]}</p>
        ) : (
          <ul key={i}>
            {g.texts.map((t, j) => (
              <li key={j}>{t}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
function Published({
  repository,
  published,
  reference,
}: {
  repository: string;
  published: string;
  reference: string | null;
}) {
  if (published === 'issue' && reference && /^\d+$/.test(reference))
    return (
      <a href={issueUrl(repository, Number(reference))} rel="noreferrer">
        Issue #{reference}
      </a>
    );
  if (published === 'advisory' && reference)
    return (
      <a
        href={`https://github.com/${repository}/security/advisories/${encodeURIComponent(reference)}`}
        rel="noreferrer"
      >
        {publishedLabels.advisory}
      </a>
    );
  return <span>{publishedLabels[published] ?? published}</span>;
}
function Shots({ id, files }: { id: string; files: string[] }) {
  const images = files.filter(isImage);
  if (images.length === 0) return null;
  return (
    <span className="shots">
      {images.map((f) => (
        <a key={f} href={fileHref(id, f)} target="_blank" rel="noreferrer">
          <img src={fileHref(id, f)} alt={`Screenshot ${f}`} loading="lazy" />
        </a>
      ))}
    </span>
  );
}
function FindingItem({
  id,
  repository,
  finding: f,
}: {
  id: string;
  repository: string;
  finding: Finding;
}) {
  return (
    <li>
      <strong>
        {f.title} {f.severity && <span className="badge">{f.severity}</span>}{' '}
        {f.security && <span className="badge stuck">Sicherheit</span>}
      </strong>
      <span className="muted">
        <Published repository={repository} published={f.published} reference={f.reference} />
        {f.browser && ` · ${f.browser}${f.width ? `, ${f.width} px` : ''}`}
      </span>
      {(f.cwe || f.cvss) && (
        <span className="muted">
          {f.cwe && (
            <>
              <em>CWE:</em> {f.cwe}
            </>
          )}
          {f.cwe && f.cvss && ' · '}
          {f.cvss && (
            <>
              <em>CVSS:</em> {f.cvss}
            </>
          )}
        </span>
      )}
      {f.steps.length > 0 && (
        <ol>
          {f.steps.map((s, i) => (
            <li key={i}>{s.replace(/^\d+[.)]\s*/, '')}</li>
          ))}
        </ol>
      )}
      {f.observed && (
        <span>
          <em>Beobachtet:</em> {f.observed}
        </span>
      )}
      {f.expected && (
        <span>
          <em>Erwartet:</em> {f.expected}
        </span>
      )}
      <Shots id={id} files={f.files} />
    </li>
  );
}
function SuggestionItem({
  id,
  repository,
  suggestion: s,
}: {
  id: string;
  repository: string;
  suggestion: Suggestion;
}) {
  return (
    <li>
      <strong>{s.title}</strong>
      <span className="muted">
        <Published repository={repository} published={s.published} reference={s.reference} />
      </span>
      {s.rationale && <span>{s.rationale}</span>}
      <Shots id={id} files={s.files} />
    </li>
  );
}

type Section = 'acceptance' | 'testruns' | 'docs';
const sections = {
  acceptance: {
    path: '/abnahmen',
    title: 'Abnahmen',
    empty: 'Keine Abnahmen in den letzten 14 Tagen.',
  },
  testruns: {
    path: '/testlaeufe',
    title: 'Testläufe',
    empty: 'Keine Testläufe in den letzten 14 Tagen.',
  },
  docs: {
    path: '/doku-abgleich',
    title: 'Doku-Abgleich',
    empty: 'Keine Doku-Abgleiche in den letzten 14 Tagen.',
  },
} as const;
const berlin = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Which run roles belong to each page's schedule. */
export function scheduleRoles(
  section: 'acceptance' | 'testruns' | 'docs',
): (role: string) => boolean {
  if (section === 'docs') return isDocCheckRole;
  return (role) =>
    section === 'testruns'
      ? role !== acceptanceRole && !isDocCheckRun({ role })
      : role === acceptanceRole;
}

/** Placeholder shown while the schedule streams in. */
export function ScheduleLoading() {
  return (
    <section className="panel schedule" aria-label="Zeitplan">
      <header>
        <h2>Zeitplan</h2>
      </header>
      <p className="muted">Zeitplan wird geladen …</p>
    </section>
  );
}

/** "Zeitplan": cadence, last and next run per repository and role; a quiet note without data. */
export function ScheduleSection({
  schedule,
  roles,
  now = Date.now(),
  base,
}: {
  schedule: Schedule | null;
  roles: (role: string) => boolean;
  now?: number;
  base: string;
}) {
  const jobs = schedule ? scheduleJobsFor(schedule, roles) : [];
  return (
    <section className="panel schedule" aria-label="Zeitplan">
      <header>
        <h2>Zeitplan</h2>
      </header>
      {!schedule ? (
        <p className="muted">Zeitplan noch nicht verfügbar.</p>
      ) : jobs.length === 0 ? (
        <p className="muted">Kein Zeitplan hinterlegt.</p>
      ) : (
        <table className="run-table">
          <thead>
            <tr>
              <th>Repository</th>
              <th>Rolle</th>
              <th>Takt</th>
              <th>Letzter Lauf</th>
              <th>Nächster Lauf</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={`${j.repository}/${j.role}`}>
                <td>{j.repository}</td>
                <td>{roleLabels[j.role] ?? j.role}</td>
                <td>{cadenceLabel(j)}</td>
                <td>
                  {j.lastRunAt ? (
                    j.lastRunId ? (
                      <Link prefetch={false} href={`${base}/${encodeURIComponent(j.lastRunId)}`}>
                        {berlin(j.lastRunAt)}
                      </Link>
                    ) : (
                      berlin(j.lastRunAt)
                    )
                  ) : (
                    '–'
                  )}
                </td>
                <td>
                  {j.nextRunAt ? `${berlin(j.nextRunAt)} (${relative(j.nextRunAt, now)})` : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function RunTable({ rows, showRole, now }: { rows: Acceptance[]; showRole: boolean; now: number }) {
  return (
    <section className="panel">
      <table className="run-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Lauf</th>
            <th>Repository</th>
            {showRole && <th>Rolle</th>}
            <th>Gestartet</th>
            <th>Dauer</th>
            <th>Auslöser</th>
            <th>Kosten</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td>
                {isDocCheck(a) ? (
                  <DocStatusBadge run={a} />
                ) : (
                  <OutcomeBadge outcome={a.outcome} status={a.status} />
                )}
              </td>
              <td>
                <Link
                  prefetch={false}
                  href={`${showRole ? '/testlaeufe' : '/abnahmen'}/${encodeURIComponent(a.id)}`}
                >
                  {runTitle(a)}
                  {a.issueNumber !== null && a.issueTitle ? ` ${a.issueTitle}` : ''}
                </Link>
                {a.issueNumber !== null && (
                  <span className="muted">
                    {' '}
                    ·{' '}
                    <a href={issueUrl(a.repository, a.issueNumber)} rel="noreferrer">
                      Issue auf GitHub
                    </a>
                  </span>
                )}
                {a.followUpIssue !== null && (
                  <span className="muted">
                    {' '}
                    ·{' '}
                    <a href={issueUrl(a.repository, a.followUpIssue)} rel="noreferrer">
                      {isDocCheck(a) ? 'Doku-Issue' : 'Folge-Issue'} #{a.followUpIssue}
                    </a>
                  </span>
                )}
                {a.issueNumber === null && (
                  <span className="muted">
                    {' '}
                    · {isDocCheck(a) ? deviationCount(a) : findingCount(a)}
                  </span>
                )}
              </td>
              <td>{a.repository}</td>
              {showRole && <td>{roleLabels[a.role] ?? a.role}</td>}
              <td>{berlin(a.startedAt)}</td>
              <td>{durationLabel(a, now)}</td>
              <td>{triggerLabel(a.trigger)}</td>
              <td className="num">{cost(a.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function RunBoard({
  section,
  loaded,
  filter,
  login,
  schedule = null,
  scheduleSlot,
  now = Date.now(),
}: {
  section: 'acceptance' | 'testruns';
  loaded: LoadedAcceptances;
  filter: Filter;
  login: string;
  schedule?: Schedule | null;
  /** Replaces the schedule section, e.g. a Suspense boundary that streams it in. */
  scheduleSlot?: ReactNode;
  now?: number;
}) {
  const cfg = sections[section];
  const testRuns = section === 'testruns';
  const inSection = (role: string) =>
    testRuns ? role !== acceptanceRole && !isDocCheckRun({ role }) : role === acceptanceRole;
  const all = (loaded.acceptances ?? []).filter((a) => inSection(a.role));
  const repositories = [...new Set(all.map((a) => a.repository))].sort();
  const rows = all.filter(
    (a) =>
      (!filter.repository || a.repository === filter.repository) &&
      (!filter.outcome || a.outcome === filter.outcome) &&
      (!testRuns || !filter.role || a.role === filter.role),
  );
  const link = (change: Partial<Filter>) => href(cfg.path, filter, change, testRuns);
  return (
    <main className="board">
      <Header title={cfg.title} login={login} current={section} />
      {scheduleSlot ?? (
        <ScheduleSection schedule={schedule} roles={inSection} now={now} base={cfg.path} />
      )}
      <nav className="filters" aria-label="Filter">
        {testRuns && (
          <span className="segmented">
            <Link
              prefetch={false}
              href={link({ role: null })}
              aria-current={!filter.role ? 'page' : undefined}
            >
              Alle Rollen
            </Link>
            {testRunRoles.map((r) => (
              <Link
                prefetch={false}
                key={r}
                href={link({ role: r })}
                aria-current={filter.role === r ? 'page' : undefined}
              >
                {roleLabels[r]}
              </Link>
            ))}
          </span>
        )}
        <span className="segmented">
          <Link
            prefetch={false}
            href={link({ repository: null })}
            aria-current={!filter.repository ? 'page' : undefined}
          >
            Alle Repositories
          </Link>
          {repositories.map((r) => (
            <Link
              prefetch={false}
              key={r}
              href={link({ repository: r })}
              aria-current={filter.repository === r ? 'page' : undefined}
            >
              {r.split('/')[1]}
            </Link>
          ))}
        </span>
        <span className="segmented">
          <Link
            prefetch={false}
            href={link({ outcome: null })}
            aria-current={!filter.outcome ? 'page' : undefined}
          >
            Alle Ergebnisse
          </Link>
          {outcomes.map((o) => (
            <Link
              prefetch={false}
              key={o}
              href={link({ outcome: o })}
              aria-current={filter.outcome === o ? 'page' : undefined}
            >
              {outcomeLabels[o]}
            </Link>
          ))}
        </span>
      </nav>
      {loaded.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {loaded.acceptances &&
        (rows.length === 0 ? (
          <p className="empty">{cfg.empty}</p>
        ) : (
          <RunTable rows={rows} showRole={testRuns} now={now} />
        ))}
    </main>
  );
}

type BoardProps = {
  loaded: LoadedAcceptances;
  filter: Filter;
  login: string;
  schedule?: Schedule | null;
  /** Replaces the schedule section, e.g. a Suspense boundary that streams it in. */
  scheduleSlot?: ReactNode;
  now?: number;
};
/** Task acceptances only (role `acceptance`). */
export const AcceptanceBoard = (props: BoardProps) => <RunBoard section="acceptance" {...props} />;
/** Test runs: every other role, filterable by role. */
export const TestRunBoard = (props: BoardProps) => <RunBoard section="testruns" {...props} />;

type DocFilterState = {
  repository: string | null;
  document: string | null;
  docStatus: string | null;
};
function docHref(filter: DocFilterState, change: Partial<DocFilterState>) {
  const next = { ...filter, ...change };
  const params = new URLSearchParams();
  if (next.repository) params.set('repository', next.repository);
  if (next.document) params.set('document', next.document);
  if (next.docStatus) params.set('docStatus', next.docStatus);
  const query = params.toString();
  return query ? `/doku-abgleich?${query}` : '/doku-abgleich';
}
/** Doc checks only (role `doc-check`), filterable by repository, document and status. */
export function DocCheckBoard({
  loaded,
  filter,
  login,
  schedule = null,
  scheduleSlot,
  now = Date.now(),
}: {
  loaded: LoadedAcceptances;
  filter: DocFilterState;
  login: string;
  schedule?: Schedule | null;
  /** Replaces the schedule section, e.g. a Suspense boundary that streams it in. */
  scheduleSlot?: ReactNode;
  now?: number;
}) {
  const cfg = sections.docs;
  const all = (loaded.acceptances ?? []).filter(isDocCheckRun);
  const repositories = [...new Set(all.map((a) => a.repository))].sort();
  const documents = [
    ...new Set(all.map((a) => a.documentId).filter((d): d is string => !!d)),
  ].sort();
  const rows = all.filter(
    (a) =>
      (!filter.repository || a.repository === filter.repository) &&
      (!filter.document || a.documentId === filter.document) &&
      (!filter.docStatus || a.docStatus === filter.docStatus),
  );
  const link = (change: Partial<DocFilterState>) => docHref(filter, change);
  return (
    <main className="board">
      <Header title={cfg.title} login={login} current="docs" />
      {scheduleSlot ?? (
        <ScheduleSection schedule={schedule} roles={isDocCheckRole} now={now} base={cfg.path} />
      )}
      <nav className="filters" aria-label="Filter">
        <span className="segmented">
          <Link
            prefetch={false}
            href={link({ repository: null })}
            aria-current={!filter.repository ? 'page' : undefined}
          >
            Alle Repositories
          </Link>
          {repositories.map((r) => (
            <Link
              prefetch={false}
              key={r}
              href={link({ repository: r })}
              aria-current={filter.repository === r ? 'page' : undefined}
            >
              {r.split('/')[1]}
            </Link>
          ))}
        </span>
        <span className="segmented">
          <Link
            prefetch={false}
            href={link({ document: null })}
            aria-current={!filter.document ? 'page' : undefined}
          >
            Alle Dokumente
          </Link>
          {documents.map((d) => (
            <Link
              prefetch={false}
              key={d}
              href={link({ document: d })}
              aria-current={filter.document === d ? 'page' : undefined}
            >
              {d}
            </Link>
          ))}
        </span>
        <span className="segmented">
          <Link
            prefetch={false}
            href={link({ docStatus: null })}
            aria-current={!filter.docStatus ? 'page' : undefined}
          >
            Alle Status
          </Link>
          {Object.entries(docStatusLabels).map(([key, label]) => (
            <Link
              prefetch={false}
              key={key}
              href={link({ docStatus: key })}
              aria-current={filter.docStatus === key ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </span>
      </nav>
      {loaded.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {loaded.acceptances &&
        (rows.length === 0 ? (
          <p className="empty">{cfg.empty}</p>
        ) : (
          <section className="panel">
            <table className="run-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Dokument</th>
                  <th>Repository</th>
                  <th>Gestartet</th>
                  <th>Dauer</th>
                  <th>Auslöser</th>
                  <th>Abweichungen</th>
                  <th>Doku-Issue</th>
                  <th>Kosten</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <DocStatusBadge run={a} />
                    </td>
                    <td>
                      <Link prefetch={false} href={`${cfg.path}/${encodeURIComponent(a.id)}`}>
                        {a.documentId ?? 'unbekannt'}
                      </Link>
                    </td>
                    <td>{a.repository}</td>
                    <td>{berlin(a.startedAt)}</td>
                    <td>{durationLabel(a, now)}</td>
                    <td>{triggerLabel(a.trigger)}</td>
                    <td className="num">{a.deviations.length}</td>
                    <td>
                      {a.followUpIssue !== null ? (
                        <a href={issueUrl(a.repository, a.followUpIssue)} rel="noreferrer">
                          #{a.followUpIssue}
                        </a>
                      ) : (
                        '–'
                      )}
                    </td>
                    <td className="num">{cost(a.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
    </main>
  );
}
const isDocCheckRole = (role: string) => isDocCheckRun({ role });

export function AcceptanceDetail({
  loaded,
  id,
  login,
  section = 'acceptance',
}: {
  loaded: LoadedAcceptances;
  id: string;
  login: string;
  section?: Section;
}) {
  const a: Acceptance | undefined = loaded.acceptances?.find((x) => x.id === id);
  const kind: Section = a
    ? a.role === acceptanceRole
      ? 'acceptance'
      : isDocCheckRun(a)
        ? 'docs'
        : 'testruns'
    : section;
  const testRun = kind === 'testruns';
  const cfg = sections[kind];
  return (
    <main className="board">
      <Header
        title={
          a
            ? a.issueNumber !== null
              ? `Abnahme ${runTitle(a)}`
              : isDocCheck(a)
                ? `${runTitle(a)} · ${a.repository}`
                : `${roleLabels[a.role] ?? a.role} ${a.repository}`
            : kind === 'docs'
              ? 'Doku-Abgleich'
              : testRun
                ? 'Testlauf'
                : 'Abnahme'
        }
        login={login}
        current={kind}
        sub={
          a
            ? `${a.issueNumber !== null && a.issueTitle ? `${a.issueTitle} · ` : ''}${clock(a.startedAt)}`
            : ''
        }
      />
      <p>
        <Link prefetch={false} href={cfg.path}>
          {kind === 'docs'
            ? '← Alle Doku-Abgleiche'
            : testRun
              ? '← Alle Testläufe'
              : '← Alle Abnahmen'}
        </Link>
      </p>
      {loaded.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {loaded.acceptances && !a && (
        <p className="empty">
          {kind === 'docs'
            ? 'Diesen Doku-Abgleich gibt es nicht.'
            : testRun
              ? 'Diesen Testlauf gibt es nicht.'
              : 'Diese Abnahme gibt es nicht.'}
        </p>
      )}
      {a && (
        <>
          <section className="panel">
            <p>
              {isDocCheck(a) ? (
                <DocStatusBadge run={a} />
              ) : (
                <OutcomeBadge outcome={a.outcome} status={a.status} />
              )}{' '}
              · {cost(a.costUsd)}
              {a.issueNumber !== null && (
                <>
                  {' '}
                  ·{' '}
                  <a href={issueUrl(a.repository, a.issueNumber)} rel="noreferrer">
                    Issue #{a.issueNumber}
                  </a>
                </>
              )}
              {a.pullRequest !== null && (
                <>
                  {' '}
                  ·{' '}
                  <a
                    href={`https://github.com/${a.repository}/pull/${a.pullRequest}`}
                    rel="noreferrer"
                  >
                    PR #{a.pullRequest}
                  </a>
                </>
              )}
              {a.followUpIssue !== null && (
                <>
                  {' '}
                  ·{' '}
                  <a href={issueUrl(a.repository, a.followUpIssue)} rel="noreferrer">
                    {isDocCheck(a) ? 'Doku-Issue' : 'Folge-Issue'} #{a.followUpIssue}
                  </a>
                </>
              )}
            </p>
            {a.summary && <Text text={a.summary} />}
          </section>
          {isDocCheck(a) && (
            <section className="panel">
              <header>
                <h2>Abweichungen</h2>
              </header>
              {a.deviations.length === 0 ? (
                <p className="muted">
                  {a.docStatus === 'missing' ? 'Das Dokument fehlt.' : 'Keine Abweichungen.'}
                </p>
              ) : (
                <ul className="incident-list">
                  {a.deviations.map((d, i) => (
                    <DeviationItem key={i} deviation={d} />
                  ))}
                </ul>
              )}
            </section>
          )}
          {isDocCheck(a) && a.docStatus === 'missing' && (
            <section className="panel">
              <header>
                <h2>Vorgeschlagene Gliederung</h2>
              </header>
              {a.outline.length === 0 ? (
                <p className="muted">Keine Gliederung vorgeschlagen.</p>
              ) : (
                <ol>
                  {a.outline.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ol>
              )}
            </section>
          )}
          {a.role === 'pentest' && (
            <section className="panel">
              <header>
                <h2>Abdeckung</h2>
              </header>
              {a.coverage.length === 0 ? (
                <p className="muted">Keine Abdeckung erfasst.</p>
              ) : (
                <CoverageTable coverage={a.coverage} />
              )}
            </section>
          )}
          {a.role !== 'acceptance' && !isDocCheck(a) && (
            <section className="panel">
              <header>
                <h2>Funde</h2>
              </header>
              {a.findings.length === 0 ? (
                <p className="muted">Keine Funde.</p>
              ) : (
                <ul className="incident-list">
                  {a.findings.map((f, i) => (
                    <FindingItem key={i} id={a.id} repository={a.repository} finding={f} />
                  ))}
                </ul>
              )}
            </section>
          )}
          {a.suggestions.length > 0 && (
            <section className="panel">
              <header>
                <h2>Gestaltungsvorschläge</h2>
              </header>
              <ul className="incident-list">
                {a.suggestions.map((s, i) => (
                  <SuggestionItem key={i} id={a.id} repository={a.repository} suggestion={s} />
                ))}
              </ul>
            </section>
          )}
          {(a.role === 'acceptance' || a.criteria.length > 0) && (
            <section className="panel">
              <header>
                <h2>Kriterien</h2>
              </header>
              {a.criteria.length === 0 ? (
                <p className="muted">Keine Kriterien erfasst.</p>
              ) : (
                <ul className="incident-list">
                  {a.criteria.map((c, i) => (
                    <li key={i}>
                      <strong>
                        {c.criterion}{' '}
                        <OutcomeBadge outcome={c.result} labels={criterionResultLabels} />
                        {c.kind === 'development' && <span className="muted"> Entwicklung</span>}
                      </strong>
                      {c.observed && <span>{c.observed}</span>}
                      <span className="shots">
                        {c.files.filter(isImage).map((f) => (
                          <a key={f} href={fileHref(a.id, f)} target="_blank" rel="noreferrer">
                            <img src={fileHref(a.id, f)} alt={`Screenshot ${f}`} loading="lazy" />
                          </a>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {(a.video || a.trace) && (
            <section className="panel">
              <header>
                <h2>Aufzeichnung</h2>
              </header>
              {a.video && (
                <video className="acceptance-video" controls preload="metadata">
                  <source src={fileHref(a.id, a.video)} type="video/webm" />
                </video>
              )}
              {a.trace && (
                <p>
                  <a href={fileHref(a.id, a.trace)} download>
                    Playwright-Trace herunterladen
                  </a>
                </p>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
