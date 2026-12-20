import { redirect } from 'next/navigation';
import { AcceptanceBoard } from '@/components/acceptance-board';
import { acceptanceFilter } from '@/lib/acceptance';
import { currentUser } from '@/lib/auth';
import { StreamedSchedule } from '@/components/schedule-stream';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function Abnahmen({
  searchParams,
}: {
  searchParams: Promise<{
    repository?: string | string[];
    outcome?: string | string[];
    role?: string | string[];
  }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const filter = acceptanceFilter(await searchParams);
  const loaded = await loadAcceptances();
  return (
    <AcceptanceBoard
      loaded={loaded}
      filter={filter}
      login={user.login}
      scheduleSlot={<StreamedSchedule section="acceptance" base="/abnahmen" />}
    />
  );
}
