import Link from 'next/link';
import { MainNav } from '@/components/main-nav';
import { errorLabels } from '@/lib/labels';
import type { LoadedTimeline } from '@/lib/load';
import { duration, share } from '@/lib/metrics';
import { clock } from '@/lib/time';
import { stageLabels } from '@/lib/labels';
import {
  barKinds,
  barLabels,
  position,
  tickLabel,
  ticks,
  timelineHref,
  type Axis,
  type RecentTask,
  type Timeline,
  type TimelineBar,
  type TimelineQuery,
} from '@/lib/timeline';

const span = (bar: Pick<TimelineBar, 'start' | 'end'>) =>
  Date.parse(bar.end) - Date.parse(bar.start);
const describe = (bar: TimelineBar) =>
  `${bar.label}: ${duration(span(bar))} (${clock(bar.start)} bis ${bar.open ? 'läuft' : clock(bar.end)})${bar.outcome ? ` · ${bar.outcome}` : ''}`;
function Chart({ view, axis }: { view: Timeline; axis: Axis }) {
  const marks = ticks(view);
  return (
    <section className="gantt" aria-label="Gantt-Diagramm">
      <div className="gantt-row gantt-axis" aria-hidden="true">
        <span className="gantt-label" />
        <div className="gantt-track">
          {marks.map((t) => (
            <span key={t.ms} className="gantt-tick" style={{ left: `${t.at}%` }}>
              {tickLabel(view, t.ms, axis)}
            </span>
          ))}
        </div>
      </div>
      {view.lanes.map((lane) => (
        <div key={lane.id} className="gantt-row">
          <span className="gantt-label">{lane.label}</span>
          <div className="gantt-track">
            {marks.map((t) => (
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
  axis,
  recent,
  login,
}: {
  loaded: LoadedTimeline | null;
  query: TimelineQuery | null;
  axis: Axis;
  recent: RecentTask[];
  login: string;
}) {
  const view = loaded?.view ?? null;
  return (
    <main className="board">
      <header className="top">
        <div>
          <MainNav current="timeline" />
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
        {axis === 'clock' && <input type="hidden" name="axis" value="clock" />}
        <button type="submit">Anzeigen</button>
      </form>
      {!query && recent.length > 0 && (
        <section className="panel" aria-label="Letzte Aufgaben">
          <header>
            <h2>Letzte Aufgaben</h2>
          </header>
          <table>
            <thead>
              <tr>
                <th>Aufgabe</th>
                <th>Repository</th>
                <th>Stand</th>
                <th>Seit</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((t) => (
                <tr key={`${t.repository}#${t.issueNumber}`}>
                  <td>
                    <Link prefetch={false} href={timelineHref(t.repository, t.issueNumber, axis)}>
                      <span className="number">#{t.issueNumber}</span> {t.title}
                    </Link>
                  </td>
                  <td className="muted">{t.repository}</td>
                  <td className="muted">{stageLabels[t.stage] ?? t.stage}</td>
                  <td className="muted">{clock(t.since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {loaded?.error && <p className="alert">{errorLabels[loaded.error] ?? loaded.error}</p>}
      {view && (
        <>
          <Summary view={view} />
          <nav className="tabs axis-switch" aria-label="Zeitachse">
            {(
              [
                ['relative', 'Relativ (ab Start)'],
                ['clock', 'Uhrzeit'],
              ] as const
            ).map(([id, label]) =>
              id === axis ? (
                <span key={id} aria-current="page">
                  {label}
                </span>
              ) : (
                <Link
                  key={id}
                  prefetch={false}
                  href={timelineHref(view.repository, view.issueNumber, id)}
                >
                  {label}
                </Link>
              ),
            )}
          </nav>
          <Chart view={view} axis={axis} />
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
