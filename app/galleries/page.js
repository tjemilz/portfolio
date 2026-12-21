"use client";

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '../providers/AuthProvider';
import { fetchAll } from '../lib/api';
import CollectionCard from '../components/brand/CollectionCard';
import Label from '../components/brand/Label';

const FILTERS = [
  { key: 'all', label: 'Toutes' },
  { key: 'public', label: 'Publiques' },
  { key: 'private', label: 'Privées' },
];

function matches(gallery, filter) {
  if (filter === 'public') return gallery.visibility === 'PUBLIC';
  if (filter === 'private') return gallery.visibility === 'PRIVATE';
  return true;
}

function GalleriesContent() {
  const searchParams = useSearchParams();
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [state, setState] = useState({ status: 'loading', galleries: [] });
  const [chosenFilter, setChosenFilter] = useState(null);
  const filter = chosenFilter || searchParams.get('filter') || 'all';

  useEffect(() => {
    if (authLoading) return undefined;
    let cancelled = false;
    fetchAll('/api/galleries/')
      .then((all) => !cancelled && setState({
        status: 'ready',
        galleries: all.filter((g) => g.slug !== 'bestof' && g.slug !== 'best-of'),
      }))
      .catch(() => !cancelled && setState({ status: 'error', galleries: [] }));
    return () => { cancelled = true; };
  }, [authLoading]);

  const { status, galleries } = state;
  const visible = galleries.filter((g) => matches(g, filter));
  const hasPrivate = galleries.some((g) => g.visibility === 'PRIVATE');

  return (
    <div className="px-6 pb-28 pt-32 md:px-10 md:pt-40">
      <div className="mx-auto max-w-7xl">
        <header className="border-b border-rule pb-12">
          <Label>Au sommaire</Label>
          <h1 className="mt-4 font-serif text-5xl md:text-7xl">Collections</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-graphite">
            {isAuthenticated
              ? `Bienvenue ${user?.first_name || user?.username || ''}. Vos galeries privées figurent aux côtés des séries publiques.`
              : 'Séries photographiques : rue, noir et blanc, lieux abandonnés.'}
          </p>

          {isAuthenticated && hasPrivate && (
            <nav className="mt-10 flex gap-8" aria-label="Filtrer les collections">
              {FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChosenFilter(key)}
                  aria-pressed={filter === key}
                  className={`label-caps border-b pb-1.5 transition-colors ${
                    filter === key ? 'border-ink text-ink' : 'border-transparent text-graphite hover:text-ink'
                  }`}
                >
                  {label} ({galleries.filter((g) => matches(g, key)).length})
                </button>
              ))}
            </nav>
          )}
        </header>

        <section className="pt-16">
          {status === 'loading' && (
            <div className="grid grid-cols-1 gap-x-10 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => <div key={i} className="aspect-[4/5] animate-pulse bg-rule/60" />)}
            </div>
          )}

          {status === 'error' && (
            <p className="py-16 text-center text-graphite">
              Les collections n&apos;ont pas pu être chargées. Réessayez dans un instant.
            </p>
          )}

          {status === 'ready' && visible.length > 0 && (
            <div className="grid grid-cols-1 gap-x-10 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((gallery, index) => (
                <CollectionCard key={gallery.id} gallery={gallery} index={index} priority={index < 3} />
              ))}
            </div>
          )}

          {status === 'ready' && visible.length === 0 && (
            <p className="py-16 text-center font-serif text-2xl italic text-graphite">Aucune collection pour le moment.</p>
          )}
        </section>

        {status === 'ready' && !isAuthenticated && (
          <aside className="mt-28 border-t border-rule pt-16 text-center">
            <Label>Espace proches</Label>
            <p className="mx-auto mt-4 max-w-xl font-serif text-3xl">Les photos de famille et d&apos;événements sont réservées à mes proches.</p>
            <p className="mx-auto mt-4 max-w-md text-graphite">L&apos;accès se fait uniquement sur invitation.</p>
            <Link
              href="/login?redirect=/galleries"
              className="label-caps mt-10 inline-block border border-ink px-8 py-4 text-ink transition-colors hover:bg-ink hover:text-paper"
            >
              Accéder à l&apos;espace proches
            </Link>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function GalleriesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <GalleriesContent />
    </Suspense>
  );
}
