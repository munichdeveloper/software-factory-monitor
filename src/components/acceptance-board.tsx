import Link from 'next/link';
import {
  fileHref,
  isImage,
  outcomeLabels,
  outcomes,
  statusLabels,
  type Acceptance,
  type Outcome,
} from '@/lib/acceptance';
import { errorLabels } from '@/lib/labels';
import type { LoadedAcceptances } from '@/lib/load';
import { clock } from '@/lib/time';

type Filter = { repository: string | null; outcome: Outcome | null };
const badgeClass: Record<Outcome, string> = {
  passed: 'active',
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
const OutcomeBadge = ({ outcome, status }: { outcome: string | null; status?: string | null }) => (
  <span className={`badge ${outcome ? (badgeClass[outcome as Outcome] ?? '') : ''}`}>
    {outcome
      ? (outcomeLabels[outcome as Outcome] ?? outcome)
      : (statusLabels[status ?? ''] ?? status ?? 'offen')}
  </span>
);

function Header({ title, login, sub }: { title: string; login: string; sub?: string }) {
  return (
    <header className="top">
      <div>
        <nav className="tabs" aria-label="Ansicht">
          <Link href="/">Queue</Link>
          <Link href="/analytics">Kosten</Link>
          <Link href="/metrics">Metriken</Link>
          <Link href="/abnahmen" aria-current={sub ? undefined : 'page'}>
            Abnahmen
          </Link>
        </nav>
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
                    <OutcomeBadge outcome={a.outcome} status={a.status} />{' '}
                    <Link href={`/abnahmen/${encodeURIComponent(a.id)}`}>
                      {a.repository}#{a.issueNumber}
                      {a.issueTitle ? ` ${a.issueTitle}` : ''}
                    </Link>
                  </span>
                  <span className="muted">
                    {clock(a.startedAt)} · {cost(a.costUsd)} ·{' '}
                    <a href={issueUrl(a.repository, a.issueNumber)} rel="noreferrer">
                      Issue auf GitHub
                    </a>
                    {a.followUpIssue !== null && (
                      <>
                        {' '}
                        ·{' '}
                        <a href={issueUrl(a.repository, a.followUpIssue)} rel="noreferrer">
                          Folge-Issue #{a.followUpIssue}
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
        title={a ? `Abnahme ${a.repository}#${a.issueNumber}` : 'Abnahme'}
        login={login}
        sub={a ? `${a.issueTitle ? `${a.issueTitle} · ` : ''}${clock(a.startedAt)}` : ''}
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
              <OutcomeBadge outcome={a.outcome} status={a.status} /> · {cost(a.costUsd)} ·{' '}
              <a href={issueUrl(a.repository, a.issueNumber)} rel="noreferrer">
                Issue #{a.issueNumber}
              </a>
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
                    Folge-Issue #{a.followUpIssue}
                  </a>
                </>
              )}
            </p>
            {a.summary && <p>{a.summary}</p>}
          </section>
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
                      {c.criterion} <OutcomeBadge outcome={c.result} />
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
