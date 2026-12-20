import { demoAcceptances, demoOpsAudit, demoSchedule } from './demo';
import { fetchOpsAudit, type OpsPage, type OpsQuery } from './ops';
import {
  fetchAcceptances,
  fetchSchedule,
  acceptanceDays,
  type Acceptance,
  type Schedule,
} from './acceptance';
import { fetchAnalytics, type AnalyticsView } from './analytics';
import { demoAnalytics, demoInterventions, demoMetrics, demoQueue, demoTimeline } from './demo';
import { demoMode, env } from './env';
import { fetchEvents } from './events';
import {
  fetchIncidents,
  fetchInterventionRate,
  type Bucket,
  type Incident,
  type InterventionRate,
} from './interventions';
import { fetchMetrics, type MetricsView } from './metrics';
import { fetchQueue, type QueueView } from './queue';
import { fetchTimeline, type Timeline, type TimelineQuery } from './timeline';

export type Loaded = { view: QueueView; error: null } | { view: null; error: string };
/** The current queue, or the fixed code of why it could not be read. */
export async function loadQueue(): Promise<Loaded> {
  if (demoMode()) return { view: demoQueue(), error: null };
  try {
    const [view, events] = await Promise.all([
      fetchQueue(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN),
      fetchEvents(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN, new Date()),
    ]);
    return { view: { ...view, events }, error: null };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { view: null, error: code };
  }
}

export type LoadedAnalytics = { view: AnalyticsView; error: null } | { view: null; error: string };
/** The cost analytics of a period, or the fixed code of why they could not be read. */
export async function loadAnalytics(query: {
  days: number;
  repository: string | null;
}): Promise<LoadedAnalytics> {
  if (demoMode()) return { view: demoAnalytics(), error: null };
  try {
    return {
      view: await fetchAnalytics(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN, query),
      error: null,
    };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { view: null, error: code };
  }
}

export type LoadedMetrics = { view: MetricsView; error: null } | { view: null; error: string };
/** The lead-time and flow metrics of a period, or the fixed code of why they could not be read. */
export async function loadMetrics(query: {
  days: number;
  repository: string | null;
}): Promise<LoadedMetrics> {
  if (demoMode()) return { view: demoMetrics(), error: null };
  try {
    return {
      view: await fetchMetrics(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN, query),
      error: null,
    };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { view: null, error: code };
  }
}

export type InterventionQuery = { days: number; repository: string | null; bucket: Bucket };
export type LoadedInterventions =
  | { rate: InterventionRate; series: InterventionRate; incidents: Incident[]; error: null }
  | { rate: null; series: null; incidents: null; error: string };
/**
 * The intervention rate of the window, its trend (7 days by day or 8 weeks by week) and the latest
 * incidents. A failure is returned as a fixed code and never throws, so the rest of the page renders.
 */
export async function loadInterventions(query: InterventionQuery): Promise<LoadedInterventions> {
  if (demoMode()) return demoInterventions(query);
  try {
    const url = env().FACTORY_RUNTIME_URL,
      token = env().FACTORY_MONITOR_TOKEN;
    const [rate, series, incidents] = await Promise.all([
      fetchInterventionRate(url, token, { days: query.days, bucket: 'day' }),
      fetchInterventionRate(url, token, {
        days: query.bucket === 'week' ? 56 : 7,
        bucket: query.bucket,
      }),
      fetchIncidents(url, token, query),
    ]);
    return { rate, series, incidents, error: null };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { rate: null, series: null, incidents: null, error: code };
  }
}

export type LoadedAcceptances =
  { acceptances: Acceptance[]; error: null } | { acceptances: null; error: string };
/** The acceptance runs of the last `days` days, or the fixed code of why they could not be read. */
export async function loadAcceptances(days = acceptanceDays): Promise<LoadedAcceptances> {
  if (demoMode()) return { acceptances: demoAcceptances(), error: null };
  try {
    const acceptances = await fetchAcceptances(
      env().FACTORY_RUNTIME_URL,
      env().FACTORY_MONITOR_TOKEN,
      { days },
    );
    return { acceptances, error: null };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { acceptances: null, error: code };
  }
}

const scheduleTtlMs = 60_000;
let scheduleCache: { at: number; value: Schedule } | null = null;
let scheduleInflight: Promise<Schedule | null> | null = null;

/** Forgets the cached schedule (for tests). */
export function resetScheduleCache() {
  scheduleCache = null;
  scheduleInflight = null;
}

/**
 * The broker's run schedule; null when it is not available (older broker, invalid reply).
 * The last successful result is kept for 60 s and concurrent calls share one broker request.
 */
export async function loadSchedule(): Promise<Schedule | null> {
  if (demoMode()) return demoSchedule();
  if (scheduleCache && Date.now() - scheduleCache.at < scheduleTtlMs) return scheduleCache.value;
  if (scheduleInflight) return scheduleInflight;
  const request = (async () => {
    try {
      const value = await fetchSchedule(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN);
      scheduleCache = { at: Date.now(), value };
      return value;
    } catch {
      return null;
    } finally {
      scheduleInflight = null;
    }
  })();
  scheduleInflight = request;
  return request;
}

export type LoadedTimeline = { view: Timeline; error: null } | { view: null; error: string };
/** One task's timeline, or the fixed code of why it could not be read. */
export async function loadTimeline(query: TimelineQuery): Promise<LoadedTimeline> {
  if (demoMode()) return { view: demoTimeline(query), error: null };
  try {
    return {
      view: await fetchTimeline(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN, query),
      error: null,
    };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { view: null, error: code };
  }
}

export type LoadedOps = { page: OpsPage; error: null } | { page: null; error: string };
/** One page of the Ops agent's audit log, or the fixed code of why it could not be read. */
export async function loadOps(query: OpsQuery): Promise<LoadedOps> {
  if (demoMode()) return { page: demoOpsAudit(query), error: null };
  try {
    const page = await fetchOpsAudit(env().FACTORY_RUNTIME_URL, env().FACTORY_MONITOR_TOKEN, query);
    return { page, error: null };
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return { page: null, error: code };
  }
}
