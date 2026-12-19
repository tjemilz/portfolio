/**
 * Galleries shown on the home page: featured ones, else the first public ones.
 * Shared by the server page and the client fallback.
 */
export function pickHomeGalleries(featured, publicByType) {
  if (Array.isArray(featured) && featured.length > 0) return featured.slice(0, 6);
  const all = Object.values(publicByType || {}).flat()
    .filter((g) => g.slug !== 'bestof' && g.slug !== 'best-of');
  all.sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  return all.slice(0, 6);
}
