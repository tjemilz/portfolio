import { timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';

/**
 * Called by Django when galleries or images change, so cached public pages are
 * rebuilt immediately. Blocked by Nginx from outside; also protected by a secret.
 */
export async function POST(request) {
  const expected = process.env.REVALIDATE_SECRET || '';
  const provided = request.headers.get('x-revalidate-secret') || '';
  const valid = expected.length >= 32
    && provided.length === expected.length
    && timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  if (!valid) {
    return Response.json({ detail: 'Forbidden' }, { status: 403 });
  }
  revalidatePath('/', 'layout');
  return Response.json({ revalidated: true });
}
