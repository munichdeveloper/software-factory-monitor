import { redirect } from 'next/navigation';
import { AcceptanceBoard } from '@/components/acceptance-board';
import { acceptanceFilter } from '@/lib/acceptance';
import { currentUser } from '@/lib/auth';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function Abnahmen({
  searchParams,
}: {
  searchParams: Promise<{ repository?: string | string[]; outcome?: string | string[] }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const filter = acceptanceFilter(await searchParams);
  return <AcceptanceBoard loaded={await loadAcceptances()} filter={filter} login={user.login} />;
}
