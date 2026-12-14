import Link from 'next/link';
import { errorLabels } from '@/lib/labels';
import type { LoadedTimeline } from '@/lib/load';
import { duration, share } from '@/lib/metrics';
import { clock } from '@/lib/time';
import {
  barKinds,
  barLabels,
  position,
  ticks,
  type Timeline,
  type TimelineBar,
  type TimelineQuery,
} from '@/lib/timeline';

const span = (bar: Pick<TimelineBar, 'start' | 'end'>) =>
  Date.parse(bar.end) - Date.parse(bar.start);
const describe = (bar: TimelineBar) =>
  `${bar.label}: ${duration(span(bar))} (${clock(bar.start)} bis ${bar.open ? 'läuft' : clock(bar.end)})${bar.outcome ? ` · ${bar.outcome}` : ''}`;
const offset = (ms: number) => {
  const minutes = Math.round(ms / 60000);
  if (minutes === 0) return 'Start';
  if (minutes < 60) return `+${minutes} Min.`;
  if (minutes < 48 * 60)
    return `+${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
  return `+${Math.round(minutes / 1440)} T.`;
};

function Chart({ view }: { view: Timeline }) {
  const axis = ticks(view);
  return (
    <section className="gantt" aria-label="Gantt-Diagramm">
      <div className="gantt-row gantt-axis" aria-hidden="true">
        <span className="gantt-label" />
        <div className="gantt-track">
          {axis.map((t) => (
            <span key={t.ms} className="gantt-tick" style={{ left: `${t.at}%` }}>
              {offset(t.ms)}
            </span>
          ))}
        </div>
      </div>
      {view.lanes.map((lane) => (
        <div key={lane.id} className="gantt-row">
          <span className="gantt-label">{lane.label}</span>
          <div className="gantt-track">
            {axis.map((t) => (
              <span key={t.ms} className="gantt-grid" style={{ left: `${t.at}%` }} />
            ))}
            {lane.bars.map((bar, i) => {
              const p = position(view, bar.start, bar.end);
              const body = (
                <span
                  className={`gantt-bar kind-${bar.kind}${bar.open ? ' open' : ''}${bar.outcome === 'failure' ? ' failed' : ''}`}
                  style={{ left: `${p.left}%`, width: `${p.width}%` }}
                  title={describe(bar)}
                />
              );
              return bar.url ? (
                <a
                  key={i}
                  href={bar.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={describe(bar)}
                >
                  {body}
                </a>
              ) : (
                <span key={i}>{body}</span>
              );
            })}
            {lane.markers.map((m, i) => (
              <span
                key={`m${i}`}
                className="gantt-marker"
                style={{ left: `${position(view, m.at).left}%` }}
                title={`${m.label} · ${clock(m.at)}`}
              />
            ))}
          </div>
        </div>
      ))}
      <ul className="gantt-legend" aria-label="Legende">
        {barKinds
          .filter((k) => view.lanes.some((l) => l.bars.some((b) => b.kind === k)))
          .map((k) => (
            <li key={k}>
              <span className={`gantt-swatch kind-${k}`} /> {barLabels[k]}
            </li>
          ))}
        <li>
          <span className="gantt-swatch marker" /> Ereignis
        </li>
      </ul>
    </section>
  );
}

function Summary({ view }: { view: Timeline }) {
  const kinds = barKinds.filter((k) => k !== 'pr' && view.totals[k] > 0);
  return (
    <>
      <section className="kpis" aria-label="Durchlaufzeit">
        <div className="kpi">
          <span className="value">{duration(view.leadMs)}</span>
          <span className="label">Durchlaufzeit</span>
          <span className="muted">
            {clock(view.start)} bis {clock(view.end)}
          </span>
        </div>
        <div className="kpi">
          <span className="value">{duration(view.busyMs)}</span>
          <span className="label">davon lief etwas</span>
          <span className="muted">{share(view.leadMs ? view.busyMs / view.leadMs : null)}</span>
        </div>
        <div className="kpi person">
          <span className="value">{duration(view.idleMs)}</span>
          <span className="label">Leerlauf</span>
          <span className="muted">
            {share(view.leadMs ? view.idleMs / view.leadMs : null)} · Warten, Abfragetakte, Sperren
          </span>
        </div>
      </section>
      <ul className="muted outcome-list" aria-label="Zeit je Schritt">
        {kinds.map((k) => (
          <li key={k}>
            {barLabels[k]}: {duration(view.totals[k])}
          </li>
        ))}
      </ul>
    </>
  );
}

function Steps({ view }: { view: Timeline }) {
  const rows = view.lanes
    .flatMap((lane) => lane.bars.map((bar) => ({ lane: lane.label, bar })))
    .sort((a, b) => Date.parse(a.bar.start) - Date.parse(b.bar.start));
  return (
    <section className="panel" aria-label="Schritte">
      <header>
        <h2>Schritte</h2>
      </header>
      <table>
        <thead>
          <tr>
            <th>Spur</th>
            <th>Schritt</th>
            <th>Beginn</th>
            <th className="num">Dauer</th>
            <th>Ergebnis</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ lane, bar }, i) => (
            <tr key={i}>
              <td className="muted">{lane}</td>
              <td>
                {bar.url ? (
                  <a href={bar.url} target="_blank" rel="noreferrer">
                    {bar.label}
                  </a>
                ) : (
                  bar.label
                )}
              </td>
              <td className="muted">{clock(bar.start)}</td>
              <td className="num">
                {bar.open ? `${duration(span(bar))} (läuft)` : duration(span(bar))}
              </td>
              <td className="muted">{bar.outcome ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function TimelineBoard({
  loaded,
  query,
  login,
}: {
  loaded: LoadedTimeline | null;
  query: TimelineQuery | null;
  login: string;
}) {
  const view = loaded?.view ?? null;
  return (
    <main className="board">
      <header className="top">
        <div>
          <nav className="tabs" aria-label="Ansicht">
            <Link href="/">Queue</Link>
            <Link href="/analytics">Kosten</Link>
            <Link href="/abnahmen">Abnahmen</Link>
            <Link href="/metrics">Metriken</Link>
            <span aria-current="page">Zeitleiste</span>
          </nav>
          <h1>
            {view ? (
              <a href={view.url} target="_blank" rel="noreferrer">
                <span className="number">#{view.issueNumber}</span> {view.title}
              </a>
            ) : (
              'Zeitleiste einer Aufgabe'
            )}
          </h1>
          <p className="muted">
            {view
              ? `${view.repository} · Wo die Zeit zwischen Freigabe und Deploy bleibt`
              : 'Schritte eines Factory-Laufs als Gantt-Diagramm: Coding, Validierung, Prüfungen, Review, Deploy und die Wartezeit dazwischen.'}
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
      <form className="filters timeline-form" action="/timeline" method="get">
        <label>
          Repository{' '}
          <input
            name="repository"
            defaultValue={query?.repository ?? ''}
            placeholder="munichdeveloper/software-factory"
            required
          />
        </label>
        <label>
          Issue{' '}
          <input
            name="issue"
            defaultValue={query?.issue ?? ''}
            inputMode="numeric"
            required
            size={6}
          />
        </label>
        <button type="submit">Anzeigen</button>
      </form>
      {loaded?.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {view && (
        <>
          <Summary view={view} />
          <Chart view={view} />
          {view.truncated && (
            <p className="muted">
              Ältere Läufe oder Pull Requests wurden ausgelassen, um GitHub-Anfragen zu sparen.
            </p>
          )}
          <Steps view={view} />
        </>
      )}
    </main>
  );
}
