"use client";

import Link from 'next/link';
import { GalleryGrid } from '../../components/galleries';
import Label from '../../components/brand/Label';

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
}

/**
 * Gallery "cover" header and grid. Rendered on the server for public galleries
 * (cached HTML) and on the client for private ones.
 */
export default function GalleryView({ gallery, slug }) {
  const images = gallery?.images || [];
  const type = gallery?.gallery_type && gallery.gallery_type !== 'OTHER' ? gallery.gallery_type : 'Collection';
  const meta = [
    `${images.length} photo${images.length > 1 ? 's' : ''}`,
    formatDate(gallery?.event_date),
    gallery?.visibility === 'PRIVATE' ? 'Collection privée' : null,
  ].filter(Boolean);

  return (
    <div className="px-6 pb-24 pt-36 md:px-10 md:pt-44">
      <div className="mx-auto max-w-7xl">
        <header className="mx-auto max-w-4xl text-center">
          <Link href="/galleries" className="label-caps link-rule text-graphite hover:text-ink">Collections</Link>
          <p className="mt-10"><Label>{type}</Label></p>
          <h1 className="mt-5 font-serif text-5xl leading-[1.05] md:text-7xl lg:text-8xl">{gallery?.name || slug}</h1>
          {gallery?.description && (
            <p className="mx-auto mt-8 max-w-2xl font-serif text-xl italic leading-relaxed text-graphite md:text-2xl">
              {gallery.description}
            </p>
          )}
          <div className="mx-auto mt-10 h-px w-16 bg-ink" />
          <p className="label-caps mt-6 text-graphite">{meta.join(' · ')}</p>
        </header>

        <section className="mt-20 md:mt-24">
          {images.length > 0 ? (
            <GalleryGrid
              images={images}
              gallerySlug={slug}
              showLightbox={true}
              allowDownload={gallery?.allow_download !== false}
            />
          ) : (
            <p className="py-20 text-center font-serif text-2xl italic text-graphite">
              Cette collection ne contient pas encore de photographies.
            </p>
          )}
        </section>

        <nav className="mt-24 border-t border-rule pt-12 text-center">
          <Link href="/galleries" className="label-caps link-rule text-ink">Toutes les collections</Link>
        </nav>
      </div>
    </div>
  );
}
