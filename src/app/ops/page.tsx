import { redirect } from 'next/navigation';
import { OpsBoard } from '@/components/ops-board';
import { currentUser } from '@/lib/auth';
import { loadOps } from '@/lib/load';
import { opsQuery } from '@/lib/ops';

export const dynamic = 'force-dynamic';
export default async function OpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const query = opsQuery(await searchParams);
  return <OpsBoard loaded={await loadOps(query)} query={query} login={user.login} />;
}
