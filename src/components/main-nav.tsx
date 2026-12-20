import Link from 'next/link';

/** The monitor's views, in one fixed order on every page. */
const views = [
  { id: 'queue', href: '/', label: 'Queue' },
  { id: 'analytics', href: '/analytics', label: 'Kosten' },
  { id: 'metrics', href: '/metrics', label: 'Metriken' },
  { id: 'acceptance', href: '/abnahmen', label: 'Abnahmen' },
  { id: 'testruns', href: '/testlaeufe', label: 'Testläufe' },
  { id: 'docs', href: '/doku-abgleich', label: 'Doku-Abgleich' },
  { id: 'timeline', href: '/timeline', label: 'Zeitleiste' },
  { id: 'ops', href: '/ops', label: 'Ops-Agent' },
] as const;

export type View = (typeof views)[number]['id'];

/** `linked` keeps the current view clickable, e.g. on a detail page below it. */
export function MainNav({ current, linked = false }: { current: View; linked?: boolean }) {
  return (
    <nav className="tabs" aria-label="Ansicht">
      {views.map((v) =>
        v.id === current && !linked ? (
          <span key={v.id} aria-current="page">
            {v.label}
          </span>
        ) : (
          <Link
            key={v.id}
            prefetch={false}
            href={v.href}
            aria-current={v.id === current ? 'page' : undefined}
          >
            {v.label}
          </Link>
        ),
      )}
    </nav>
  );
}
