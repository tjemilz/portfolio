import HomeClient from './HomeClient';
import { drawCoverId, pickHomeGalleries, PREVIEW_COUNT } from './lib/home';
import { getPublicApi } from './lib/server-api';

// Cached HTML, regenerated at most every 5 minutes or when the backend notifies a change
export const revalidate = 300;

export default async function Home() {
  const [bestOf, featured, publicByType] = await Promise.all([
    getPublicApi('/api/galleries/best-of/images/'),
    getPublicApi('/api/galleries/featured/'),
    getPublicApi('/api/galleries/public/'),
  ]);

  const apiReachable = featured !== null && publicByType !== null;
  const images = Array.isArray(bestOf) ? bestOf : bestOf?.notFound ? [] : null;

  let galleries = null;
  if (apiReachable) {
    galleries = await Promise.all(pickHomeGalleries(featured, publicByType).map(async (gallery) => {
      const photos = await getPublicApi(`/api/galleries/${encodeURIComponent(gallery.slug)}/images/`);
      return { ...gallery, preview: Array.isArray(photos) ? photos.slice(0, PREVIEW_COUNT) : [] };
    }));
  }

  // Runs once per regeneration of the cached page, so the cover rotates every 5 minutes at most
  const heroId = drawCoverId(images);

  return (
    <HomeClient initialImages={apiReachable ? images ?? [] : null} initialGalleries={galleries} heroId={heroId} />
  );
}
