import Link from 'next/link';
import type { Incident, RateBlock } from '@/lib/interventions';
import { rateFor, rateText, type InterventionOptions } from '@/lib/interventions-query';
import { errorLabels } from '@/lib/labels';
import type { LoadedInterventions } from '@/lib/load';
import { clock } from '@/lib/time';

type Query = { days: number; repository: string | null };
function href(query: Query, options: InterventionOptions, change: Partial<InterventionOptions>) {
  const next = { ...options, ...change };
  const params = new URLSearchParams({ days: String(query.days) });
  if (query.repository) params.set('repository', query.repository);
  if (next.bucket === 'week') params.set('bucket', 'week');
  if (next.series) params.set('series', next.series);
  return `/metrics?${params.toString()}#eingriffsquote`;
}
const periodLabel = (iso: string, bucket: 'day' | 'week') => {
  const date = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit' }).format(
    new Date(iso),
  );
  return bucket === 'week' ? `ab ${date}` : date;
};

function Trend({
  data,
  options,
  query,
}: {
  data: NonNullable<LoadedInterventions['series']>;
  options: InterventionOptions;
  query: Query;
}) {
  const block: RateBlock | undefined = options.series
    ? data.repositories.find((r) => r.repository === options.series)
    : data;
  const points = block?.series ?? [];
  const max = Math.max(...points.map((p) => p.rate ?? 0), 0);
  return (
    <>
      <nav className="filters" aria-label="Verlauf der Eingriffsquote">
        <span className="segmented">
          <Link
            href={href(query, options, { bucket: 'day' })}
            aria-current={options.bucket === 'day' ? 'page' : undefined}
          >
            7 Tage
          </Link>
          <Link
            href={href(query, options, { bucket: 'week' })}
            aria-current={options.bucket === 'week' ? 'page' : undefined}
          >
            8 Wochen
          </Link>
        </span>
        <span className="segmented">
          <Link
            href={href(query, options, { series: null })}
            aria-current={!options.series ? 'page' : undefined}
          >
            Gesamt
          </Link>
          {data.repositories.map((r) => (
            <Link
              key={r.repository}
              href={href(query, options, { series: r.repository })}
              aria-current={options.series === r.repository ? 'page' : undefined}
            >
              {r.repository.split('/')[1]}
            </Link>
          ))}
        </span>
      </nav>
      {points.length === 0 ? (
        <p className="muted">Noch keine Daten im Verlauf.</p>
      ) : (
        <div
          className="weeks intervention-weeks"
          role="img"
          aria-label="Eingriffsquote je Zeitraum"
        >
          {points.map((p) => (
            <div className="week" key={p.period}>
              <span className="week-label">{periodLabel(p.period, options.bucket)}</span>
              <span
                className="bar"
                style={{ width: `${max && p.rate ? (p.rate / max) * 100 : 0}%` }}
              >
                <span className="segment merge-human" style={{ flexGrow: 1 }} />
              </span>
              <span className="num">{rateText(p.rate)}</span>
              <span className="num muted">
                {p.incidents}/{p.completedTasks}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="muted footnote">Rechts: Vorfälle / abgeschlossene Aufgaben.</p>
    </>
  );
}

function IncidentList({ incidents }: { incidents: Incident[] }) {
  if (incidents.length === 0) return <p className="muted">Keine Vorfälle im Zeitraum.</p>;
  return (
    <ul className="incident-list">
      {incidents.map((i, n) => (
        <li key={`${i.at}-${n}`}>
          <div>
            <span className="muted">{clock(i.at)}</span> · {i.repository.split('/')[1]}
            {i.issueNumber !== null && (
              <>
                {' · '}
                <a
                  href={`https://github.com/${i.repository}/issues/${i.issueNumber}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  #{i.issueNumber}
                </a>
              </>
            )}
            {i.prNumber !== null && (
              <>
                {' · '}
                <a
                  href={`https://github.com/${i.repository}/pull/${i.prNumber}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  PR #{i.prNumber}
                </a>
              </>
            )}
          </div>
          <div>{i.symptom ?? '–'}</div>
          <div className="muted">
            {i.actor ?? '–'} · {i.outcome ?? '–'} · {i.module ?? 'ohne Modul'}
            {i.escalated ? ' · Eskalation' : ''}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function InterventionSection({
  loaded,
  query,
  options,
}: {
  loaded: LoadedInterventions;
  query: Query;
  options: InterventionOptions;
}) {
  const { rate, series, incidents } = loaded;
  const shown = rate ? rateFor(rate, query.repository) : null;
  const scope = query.repository ?? 'alle Repositories';
  return (
    <section className="panel" id="eingriffsquote" aria-label="Eingriffsquote">
      <header>
        <h2>Eingriffsquote</h2>
      </header>
      {!rate || !series || !incidents ? (
        <p className="alert">
          {errorLabels[loaded.error ?? ''] ?? 'Die Eingriffsquote ist nicht verfügbar.'}
        </p>
      ) : (
        <>
          {shown ? (
            <div className="kpis">
              <div className="kpi">
                <span className="value">{rateText(shown.rate)}</span>
                <span className="label">Eingriffsquote</span>
                <span className="muted">
                  Eingriffe je abgeschlossener Aufgabe, {query.days} Tage, {scope}
                </span>
              </div>
              <div className="kpi">
                <span className="value">{shown.incidents}</span>
                <span className="label">Vorfälle</span>
              </div>
              <div className="kpi">
                <span className="value">{shown.escalations}</span>
                <span className="label">Eskalationen</span>
              </div>
              <div className="kpi">
                <span className="value">{shown.completedTasks}</span>
                <span className="label">Abgeschlossene Aufgaben</span>
              </div>
            </div>
          ) : (
            <p className="muted">Für {scope} liegen im Zeitraum keine Werte vor.</p>
          )}
          <Trend data={series} options={options} query={query} />
          <h3>Vorfälle je Modul{query.repository ? ` (${scope})` : ''}</h3>
          {!shown || shown.byModule.length === 0 ? (
            <p className="muted">Keine Vorfälle im Zeitraum.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Modul</th>
                  <th className="num">Vorfälle</th>
                </tr>
              </thead>
              <tbody>
                {shown.byModule.map((m) => (
                  <tr key={m.module ?? ''}>
                    <td>{m.module ?? 'ohne Modul'}</td>
                    <td className="num">{m.incidents}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>Letzte Vorfälle</h3>
          <IncidentList incidents={incidents} />
        </>
      )}
    </section>
  );
}
