/** Photos shown in a gallery's spread on the home page (one large, the rest small). */
export const PREVIEW_COUNT = 4;

/**
 * Galleries shown on the home page: featured ones, else the first public ones.
 * Shared by the server page and the client fallback.
 */
export function pickHomeGalleries(featured, publicByType) {
  const isBestOf = (g) => g.slug === 'bestof' || g.slug === 'best-of';
  if (Array.isArray(featured) && featured.length > 0) return featured.filter((g) => !isBestOf(g)).slice(0, 6);
  const all = Object.values(publicByType || {}).flat().filter((g) => !isBestOf(g));
  all.sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  return all.slice(0, 6);
}

/**
 * Random cover photo, landscape preferred (it fills a wide screen). Called by the
 * server page, whose cached HTML gives every visitor the same draw until it is rebuilt.
 */
export function drawCoverId(images) {
  const all = Array.isArray(images) ? images : [];
  const landscapes = all.filter((i) => i.width && i.height && i.width >= i.height);
  const pool = landscapes.length > 0 ? landscapes : all;
  return pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)].id : null;
}
