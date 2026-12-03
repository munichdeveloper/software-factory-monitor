import type { Bucket, InterventionRate, RateBlock } from './interventions';

export type InterventionOptions = { bucket: Bucket; series: string | null };
/** The trend selection from the page's search params; anything unknown falls back to the default. */
export function interventionOptions(params: {
  bucket?: string | string[];
  series?: string | string[];
}): InterventionOptions {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const series = first(params.series) ?? '';
  return {
    bucket: first(params.bucket) === 'week' ? 'week' : 'day',
    series: /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(series) ? series : null,
  };
}

/** A rate as "25 %"; null (no completed tasks) as "–". */
export const rateText = (value: number | null) =>
  value === null ? '–' : `${Math.round(value * 100)} %`;

/**
 * The figures for the top of the section: the repository's own block when one is selected on the
 * page, otherwise the totals. `null` when the selected repository has no block in the window.
 */
export function rateFor(rate: InterventionRate, repository: string | null): RateBlock | null {
  if (!repository) return rate;
  return rate.repositories.find((r) => r.repository === repository) ?? null;
}
