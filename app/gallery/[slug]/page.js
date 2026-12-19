import { getPublicApi } from '../../lib/server-api';
import GalleryView from './GalleryView';
import PrivateGallery from './PrivateGallery';

// Cached HTML, regenerated at most every 5 minutes or when the backend notifies a change
export const revalidate = 300;

// No build-time list: pages are rendered on first visit, then served from cache
export function generateStaticParams() {
  return [];
}

async function loadGallery(slug) {
  if (!/^[\w-]{1,200}$/.test(slug)) return { notFound: true };
  return getPublicApi(`/api/galleries/${slug}/`);
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const gallery = await loadGallery(slug);
  if (!gallery || gallery.notFound) {
    return { title: 'Galerie', robots: { index: false } };
  }
  return {
    title: gallery.title,
    description: gallery.description || `Galerie photo ${gallery.title} - Still24`,
    alternates: { canonical: `/gallery/${slug}` },
    openGraph: {
      title: gallery.title,
      description: gallery.description || undefined,
      images: gallery.cover_url ? [{ url: gallery.cover_url }] : undefined,
    },
  };
}

export default async function GalleryPage({ params }) {
  const { slug } = await params;
  const gallery = await loadGallery(slug);
  if (!gallery || gallery.notFound) {
    // Private (needs the visitor's cookies) or backend unreachable: render in the browser
    return <PrivateGallery slug={slug} />;
  }
  return <GalleryView gallery={gallery} slug={slug} />;
}

export const dynamicParams = true;
