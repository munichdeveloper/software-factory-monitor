import { redirect } from 'next/navigation';
import { TimelineBoard } from '@/components/timeline-board';
import { currentUser } from '@/lib/auth';
import { loadTimeline } from '@/lib/load';
import { timelineQuery } from '@/lib/timeline';

export const dynamic = 'force-dynamic';
export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{ repository?: string | string[]; issue?: string | string[] }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const query = timelineQuery(await searchParams);
  const loaded = query ? await loadTimeline(query) : null;
  return <TimelineBoard loaded={loaded} query={query} login={user.login} />;
}
