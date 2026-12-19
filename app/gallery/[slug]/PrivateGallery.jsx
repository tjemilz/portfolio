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
      <div className="min-h-screen bg-background pt-32 px-6">
        <div className="max-w-7xl mx-auto">
          <div className="animate-pulse text-center mb-16">
            <div className="h-16 w-80 bg-slate-grey/20 rounded mx-auto" />
          </div>
          <GalleryGridSkeleton count={6} />
        </div>
      </div>
    );
  }

  if (state.status === 'missing') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="text-center">
          <h1 className="font-serif text-3xl text-space-indigo mb-3">Galerie introuvable</h1>
          <p className="text-slate-grey mb-8">
            Cette galerie n&apos;existe pas ou nécessite une connexion avec un compte autorisé.
          </p>
          <div className="flex gap-4 justify-center">
            <Link href={`/login?redirect=/gallery/${encodeURIComponent(slug)}`}
                  className="px-6 py-2.5 bg-space-indigo text-white rounded-full text-sm hover:bg-shadow-grey">
              Se connecter
            </Link>
            <Link href="/galleries" className="px-6 py-2.5 border border-slate-grey/30 rounded-full text-sm">
              Toutes les galeries
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <GalleryView gallery={state.gallery} slug={slug} />;
}
