import type { Bucket } from './interventions';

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
