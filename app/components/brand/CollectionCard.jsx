import Link from 'next/link';
import { coverUrl } from '../../lib/images';
import { galleryTypeLabel, photoCount } from '../../lib/galleryTypes';

/**
 * Table-of-contents entry for a gallery: 4:5 cover, issue number, serif title.
 * On hover the cover zooms slightly and the viewfinder corners appear.
 */
export default function CollectionCard({ gallery, index, priority = false }) {
  const cover = coverUrl(gallery);
  const title = gallery.name || gallery.title;
  const type = galleryTypeLabel(gallery);

  return (
    <Link href={`/gallery/${gallery.slug}`} className="group block">
      <div className="frame frame-hover image-hover relative aspect-[4/5] bg-rule/60 [--frame-color:#fff] [--frame-size:22px]">
        {cover && (
          <img
            src={cover}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        {gallery.visibility === 'PRIVATE' && (
          <span className="label-caps absolute left-4 top-4 z-[3] bg-paper/90 px-2.5 py-1 text-ink">Privée</span>
        )}
      </div>

      <div className="mt-5 flex items-baseline justify-between gap-4 border-t border-rule pt-4">
        <span className="label-caps text-graphite">N° {String(index + 1).padStart(2, '0')}</span>
        <span className="label-caps text-graphite">
          {[type, photoCount(gallery.image_count)].filter(Boolean).join(' · ')}
        </span>
      </div>
      <h3 className="mt-3 font-serif text-2xl leading-tight text-ink">{title}</h3>
    </Link>
  );
}
