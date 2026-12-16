import Link from 'next/link';
import { MainNav } from '@/components/main-nav';
import { errorLabels } from '@/lib/labels';
import type { LoadedOps } from '@/lib/load';
import {
  issueUrl,
  opsActionLabel,
  opsActions,
  opsDetails,
  opsHref,
  opsPeriods,
  prUrl,
  type OpsDetailValue,
  type OpsEntry,
  type OpsQuery,
} from '@/lib/ops';
import { clock } from '@/lib/time';

/** Texts are rendered as React text children only: never as HTML or Markdown. */
function Value({ value }: { value: OpsDetailValue }) {
  if (value.type === 'link')
    return (
      <a href={value.href} target="_blank" rel="noreferrer">
        {value.text}
      </a>
    );
  if (value.type === 'list' || value.type === 'code')
    return (
      <ul className="ops-list">
        {value.items.map((item, i) => (
          <li key={i}>{value.type === 'code' ? <code>{item}</code> : item}</li>
        ))}
      </ul>
    );
  return <>{value.text}</>;
}

export function OpsRow({ entry }: { entry: OpsEntry }) {
  const details = opsDetails(entry);
  const issue = entry.issueNumber ? issueUrl(entry.repository, entry.issueNumber) : null;
  const pr = entry.prNumber ? prUrl(entry.repository, entry.prNumber) : null;
  return (
    <li className="ops-entry">
      <details>
        <summary>
          <span className="ops-time muted">{clock(entry.occurredAt)}</span>
          <span className="ops-repo">{entry.repository}</span>
          <span className="ops-refs">
            {entry.issueNumber &&
              (issue ? (
                <a href={issue} target="_blank" rel="noreferrer">
                  Issue #{entry.issueNumber}
                </a>
              ) : (
                `Issue #${entry.issueNumber}`
              ))}{' '}
            {entry.prNumber &&
              (pr ? (
                <a href={pr} target="_blank" rel="noreferrer">
                  PR #{entry.prNumber}
                </a>
              ) : (
                `PR #${entry.prNumber}`
              ))}
          </span>
          <span className="ops-action">{opsActionLabel(entry.action)}</span>
          <span className="ops-text">{entry.summary}</span>
        </summary>
        <dl className="ops-details">
          {details.map((d, i) => (
            <div key={i}>
              <dt>{d.label}</dt>
              <dd>
                <Value value={d.value} />
              </dd>
            </div>
          ))}
          {entry.stuckKey && (
            <div>
              <dt>Schlüssel des Hängers</dt>
              <dd>
                <code>{entry.stuckKey}</code>
              </dd>
            </div>
          )}
          {entry.executionId && (
            <div>
              <dt>Ausführung</dt>
              <dd>
                <code>{entry.executionId}</code>
              </dd>
            </div>
          )}
          {details.length === 0 && !entry.stuckKey && !entry.executionId && (
            <p className="muted">Keine weiteren Details.</p>
          )}
        </dl>
      </details>
    </li>
  );
}

export function OpsBoard({
  loaded,
  query,
  login,
}: {
  loaded: LoadedOps;
  query: OpsQuery;
  login: string;
}) {
  const base = { ...query, before: null };
  return (
    <main className="board">
      <header className="top">
        <div>
          <MainNav current="ops" />
          <h1>Ops-Agent</h1>
          <p className="muted">
            Jede Aktion des Ops-Agenten, wenn er eingreift: was genau wo getan wurde.
          </p>
        </div>
        <div className="actions">
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="ghost" title={`Angemeldet als ${login}`}>
              Abmelden
            </button>
          </form>
        </div>
      </header>
      <nav className="segmented" aria-label="Zeitraum">
        {opsPeriods.map((p) => (
          <Link
            key={p.days}
            href={opsHref({ ...base, days: p.days })}
            aria-current={p.days === query.days ? 'page' : undefined}
          >
            {p.label}
          </Link>
        ))}
      </nav>
      <form className="filters ops-form" action="/ops" method="get">
        {query.days !== 7 && <input type="hidden" name="days" value={query.days} />}
        <label>
          Repository{' '}
          <input
            name="repository"
            defaultValue={query.repository ?? ''}
            placeholder="munichdeveloper/software-factory"
          />
        </label>
        <label>
          Aufgabe{' '}
          <input name="issue" defaultValue={query.issue ?? ''} inputMode="numeric" size={6} />
        </label>
        <label>
          Aktionsart{' '}
          <select name="action" defaultValue={query.action ?? ''}>
            <option value="">Alle</option>
            {opsActions.map((a) => (
              <option key={a} value={a}>
                {opsActionLabel(a)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Filtern</button>
      </form>
      {loaded.page === null ? (
        <p className="notice" role="status">
          {errorLabels[loaded.error] ?? 'Das Audit-Log ist gerade nicht verfügbar.'}
        </p>
      ) : loaded.page.entries.length === 0 ? (
        <p className="empty">Keine Aktionen im gewählten Zeitraum.</p>
      ) : (
        <section className="panel" aria-label="Aktionen">
          <ul className="ops-list-root">
            {loaded.page.entries.map((entry) => (
              <OpsRow key={entry.id} entry={entry} />
            ))}
          </ul>
          <p className="ops-more">
            {query.before && <Link href={opsHref(base)}>Zu den neuesten</Link>}{' '}
            {loaded.page.nextBefore && (
              <Link href={opsHref({ ...query, before: loaded.page.nextBefore })}>Mehr laden</Link>
            )}
          </p>
        </section>
      )}
    </main>
  );
}
