import { redirect } from 'next/navigation';
import { TestRunBoard } from '@/components/acceptance-board';
import { acceptanceFilter } from '@/lib/acceptance';
import { currentUser } from '@/lib/auth';
import { loadAcceptances, loadSchedule } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function Testlaeufe({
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
  const [loaded, schedule] = await Promise.all([loadAcceptances(), loadSchedule()]);
  return <TestRunBoard loaded={loaded} filter={filter} login={user.login} schedule={schedule} />;
}
