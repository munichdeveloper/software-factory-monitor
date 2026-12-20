import { redirect } from 'next/navigation';
import { AcceptanceDetail } from '@/components/acceptance-board';
import { currentUser } from '@/lib/auth';
import { detailRedirect } from '@/lib/acceptance';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
export default async function DokuAbgleichDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const { id } = await params;
  const loaded = await loadAcceptances(365);
  const target = detailRedirect(loaded.acceptances, id, 'doku-abgleich');
  if (target) redirect(target);
  return <AcceptanceDetail loaded={loaded} id={id} login={user.login} section="docs" />;
}
