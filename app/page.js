import HomeClient from './HomeClient';
import { pickHomeGalleries } from './lib/home';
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

  return (
    <HomeClient
      initialImages={apiReachable ? images ?? [] : null}
      initialGalleries={apiReachable ? pickHomeGalleries(featured, publicByType) : null}
    />
  );
}
