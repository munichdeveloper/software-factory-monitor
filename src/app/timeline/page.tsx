import { redirect } from 'next/navigation';
import { TimelineBoard } from '@/components/timeline-board';
import { currentUser } from '@/lib/auth';
import { loadQueue, loadTimeline } from '@/lib/load';
import { axisOf, recentTasks, timelineQuery } from '@/lib/timeline';

export const dynamic = 'force-dynamic';
export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{
    repository?: string | string[];
    issue?: string | string[];
    axis?: string | string[];
  }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const params = await searchParams;
  const query = timelineQuery(params);
  const [loaded, queue] = await Promise.all([
    query ? loadTimeline(query) : null,
    // Without a task picked, list the latest ones to choose from.
    query ? null : loadQueue(),
  ]);
  return (
    <TimelineBoard
      loaded={loaded}
      query={query}
      axis={axisOf(params.axis)}
      recent={queue?.view ? recentTasks(queue.view) : []}
      login={user.login}
    />
  );
}
