import Link from 'next/link';
import { MainNav } from '@/components/main-nav';
import {
  coverageAreaLabels,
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
import { clock } from '@/lib/time';

type Filter = { repository: string | null; outcome: Outcome | null };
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
function href(filter: Filter, change: Partial<Filter>) {
  const next = { ...filter, ...change };
  const params = new URLSearchParams();
  if (next.repository) params.set('repository', next.repository);
  if (next.outcome) params.set('outcome', next.outcome);
  const query = params.toString();
  return query ? `/abnahmen?${query}` : '/abnahmen';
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

function Header({ title, login, sub }: { title: string; login: string; sub?: string }) {
  return (
    <header className="top">
      <div>
        <MainNav current="acceptance" linked={!!sub} />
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

export function AcceptanceBoard({
  loaded,
  filter,
  login,
}: {
  loaded: LoadedAcceptances;
  filter: Filter;
  login: string;
}) {
  const all = loaded.acceptances ?? [];
  const repositories = [...new Set(all.map((a) => a.repository))].sort();
  const rows = all.filter(
    (a) =>
      (!filter.repository || a.repository === filter.repository) &&
      (!filter.outcome || a.outcome === filter.outcome),
  );
  return (
    <main className="board">
      <Header title="Abnahmen" login={login} />
      <nav className="filters" aria-label="Filter">
        <span className="segmented">
          <Link
            href={href(filter, { repository: null })}
            aria-current={!filter.repository ? 'page' : undefined}
          >
            Alle Repositories
          </Link>
          {repositories.map((r) => (
            <Link
              key={r}
              href={href(filter, { repository: r })}
              aria-current={filter.repository === r ? 'page' : undefined}
            >
              {r.split('/')[1]}
            </Link>
          ))}
        </span>
        <span className="segmented">
          <Link
            href={href(filter, { outcome: null })}
            aria-current={!filter.outcome ? 'page' : undefined}
          >
            Alle Ergebnisse
          </Link>
          {outcomes.map((o) => (
            <Link
              key={o}
              href={href(filter, { outcome: o })}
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
          <p className="empty">Keine Abnahmen in den letzten 14 Tagen.</p>
        ) : (
          <section className="panel">
            <ul className="incident-list">
              {rows.map((a) => (
                <li key={a.id}>
                  <span>
                    {isDocCheck(a) ? (
                      <DocStatusBadge run={a} />
                    ) : (
                      <OutcomeBadge outcome={a.outcome} status={a.status} />
                    )}{' '}
                    <Link href={`/abnahmen/${encodeURIComponent(a.id)}`}>
                      {runTitle(a)}
                      {a.issueNumber !== null && a.issueTitle ? ` ${a.issueTitle}` : ''}
                    </Link>
                  </span>
                  <span className="muted">
                    {clock(a.startedAt)} · {cost(a.costUsd)}
                    {a.issueNumber !== null ? (
                      <>
                        {' '}
                        ·{' '}
                        <a href={issueUrl(a.repository, a.issueNumber)} rel="noreferrer">
                          Issue auf GitHub
                        </a>
                      </>
                    ) : (
                      <> · {isDocCheck(a) ? deviationCount(a) : findingCount(a)}</>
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
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </main>
  );
}

export function AcceptanceDetail({
  loaded,
  id,
  login,
}: {
  loaded: LoadedAcceptances;
  id: string;
  login: string;
}) {
  const a: Acceptance | undefined = loaded.acceptances?.find((x) => x.id === id);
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
            : 'Abnahme'
        }
        login={login}
        sub={
          a
            ? `${a.issueNumber !== null && a.issueTitle ? `${a.issueTitle} · ` : ''}${clock(a.startedAt)}`
            : ''
        }
      />
      <p>
        <Link href="/abnahmen">← Alle Abnahmen</Link>
      </p>
      {loaded.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {loaded.acceptances && !a && <p className="empty">Diese Abnahme gibt es nicht.</p>}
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
