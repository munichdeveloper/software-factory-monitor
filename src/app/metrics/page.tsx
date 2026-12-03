import { redirect } from 'next/navigation';
import { MetricsBoard } from '@/components/metrics-board';
import { analyticsQuery } from '@/lib/analytics';
import { currentUser } from '@/lib/auth';
import { interventionOptions } from '@/lib/interventions-query';
import { loadInterventions, loadMetrics } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function Metrics({
  searchParams,
}: {
  searchParams: Promise<{
    days?: string | string[];
    repository?: string | string[];
    bucket?: string | string[];
    series?: string | string[];
  }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const params = await searchParams;
  const query = analyticsQuery(params);
  const options = interventionOptions(params);
  const [loaded, interventions] = await Promise.all([
    loadMetrics(query),
    loadInterventions({ ...query, bucket: options.bucket }),
  ]);
  return (
    <MetricsBoard
      loaded={loaded}
      query={query}
      login={user.login}
      interventions={interventions}
      options={options}
    />
  );
}
