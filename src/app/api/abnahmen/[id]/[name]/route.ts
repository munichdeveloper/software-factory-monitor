import { acceptanceFiles, contentTypeOf, fetchAcceptanceFile } from '@/lib/acceptance';
import { currentUser } from '@/lib/auth';
import { demoMode, env } from '@/lib/env';
import { loadAcceptances } from '@/lib/load';

export const dynamic = 'force-dynamic';
/** How far back a run may be and still be opened by its link. */
const detailDays = 365;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });

/**
 * One file (screenshot, video, trace) of an acceptance run. The broker token stays on the server;
 * only signed-in allowlisted people get the file, and only names the broker lists for that run.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; name: string }> },
) {
  if (!(await currentUser())) return fail('UNAUTHORIZED', 401);
  const { id, name } = await params;
  if (demoMode()) return fail('NOT_FOUND', 404);
  const loaded = await loadAcceptances(detailDays);
  if (!loaded.acceptances) return fail(loaded.error, 502);
  const acceptance = loaded.acceptances.find((a) => a.id === id);
  if (!acceptance || !acceptanceFiles(acceptance).includes(name)) return fail('NOT_FOUND', 404);
  try {
    const upstream = await fetchAcceptanceFile(
      env().FACTORY_RUNTIME_URL,
      env().FACTORY_MONITOR_TOKEN,
      id,
      name,
      request.headers.get('range'),
    );
    const out = new Headers({
      ...headers,
      'Content-Type': contentTypeOf(name),
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `${/\.zip$/i.test(name) ? 'attachment' : 'inline'}; filename="${name.replace(/[^A-Za-z0-9_.-]/g, '_')}"`,
      'Accept-Ranges': 'bytes',
    });
    for (const h of ['content-length', 'content-range'])
      if (upstream.headers.has(h)) out.set(h, upstream.headers.get(h)!);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch (error) {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'RUNTIME_FAILED';
    return fail(code, code === 'RUNTIME_ACCEPTANCE_UNSUPPORTED' ? 404 : 502);
  }
}
