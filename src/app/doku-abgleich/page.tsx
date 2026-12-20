import { redirect } from 'next/navigation';
import { DocCheckBoard } from '@/components/acceptance-board';
import { docFilter } from '@/lib/acceptance';
import { currentUser } from '@/lib/auth';
import { StreamedSchedule } from '@/components/schedule-stream';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function DokuAbgleich({
  searchParams,
}: {
  searchParams: Promise<{
    repository?: string | string[];
    document?: string | string[];
    docStatus?: string | string[];
  }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const filter = docFilter(await searchParams);
  const loaded = await loadAcceptances();
  return (
    <DocCheckBoard
      loaded={loaded}
      filter={filter}
      login={user.login}
      scheduleSlot={<StreamedSchedule section="docs" base="/doku-abgleich" />}
    />
  );
}
