/**
 * Server-side reads of public API data for cached (ISR) pages.
 * Anonymous requests only: what is rendered here is shared by every visitor.
 */

const INTERNAL_API_URL = process.env.INTERNAL_API_URL || 'http://127.0.0.1:8000';
export const REVALIDATE_SECONDS = 300;

/**
 * Returns the JSON body, `{ notFound: true }` on 404, or null when the backend is
 * unreachable (e.g. during `next build`): callers then fall back to client fetching.
 */
export async function getPublicApi(path) {
  try {
    const response = await fetch(`${INTERNAL_API_URL}${path}`, {
      headers: { Accept: 'application/json' },
      next: { revalidate: REVALIDATE_SECONDS, tags: ['public-api'] },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return { notFound: true };
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}
