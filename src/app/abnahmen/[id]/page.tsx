import { redirect } from 'next/navigation';
import { AcceptanceDetail } from '@/components/acceptance-board';
import { currentUser } from '@/lib/auth';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function AbnahmeDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const { id } = await params;
  return <AcceptanceDetail loaded={await loadAcceptances(365)} id={id} login={user.login} />;
}
