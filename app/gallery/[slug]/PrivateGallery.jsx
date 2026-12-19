"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { galleriesApi } from '../../lib/api';
import { GalleryGridSkeleton } from '../../components/galleries';
import GalleryView from './GalleryView';

/**
 * Galleries the cached server render could not show (private, or backend
 * unreachable at build time): fetched in the browser with the user's session.
 */
export default function PrivateGallery({ slug }) {
  const [state, setState] = useState({ status: 'loading', gallery: null });

  useEffect(() => {
    let cancelled = false;
    galleriesApi.getBySlug(slug)
      .then((gallery) => !cancelled && setState({ status: 'ready', gallery }))
      .catch(() => !cancelled && setState({ status: 'missing', gallery: null }));
    return () => { cancelled = true; };
  }, [slug]);

  if (state.status === 'loading') {
    return (
      <div className="min-h-screen px-6 pt-36 md:px-10 md:pt-44">
        <div className="max-w-7xl mx-auto">
          <div className="animate-pulse text-center mb-16">
            <div className="h-16 w-80 bg-graphite/20 mx-auto" />
          </div>
          <GalleryGridSkeleton count={6} />
        </div>
      </div>
    );
  }

  if (state.status === 'missing') {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center px-6">
        <div className="text-center">
          <h1 className="mb-4 font-serif text-4xl">Galerie introuvable</h1>
          <p className="text-graphite mb-8">
            Cette galerie n&apos;existe pas ou nécessite une connexion avec un compte autorisé.
          </p>
          <div className="flex gap-4 justify-center">
            <Link href={`/login?redirect=/gallery/${encodeURIComponent(slug)}`}
                  className="label-caps bg-ink px-7 py-3.5 text-paper hover:bg-ink/85">
              Se connecter
            </Link>
            <Link href="/galleries" className="label-caps border border-ink px-7 py-3.5 text-ink hover:bg-ink hover:text-paper">
              Toutes les galeries
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <GalleryView gallery={state.gallery} slug={slug} />;
}
