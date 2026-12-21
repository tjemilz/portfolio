"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { galleriesApi } from "./lib/api";
import { displayUrl, srcSet, thumbUrl } from "./lib/images";
import { pickHomeGalleries, PREVIEW_COUNT } from "./lib/home";
import { galleryTypeLabel, photoCount } from "./lib/galleryTypes";
import Label from "./components/brand/Label";

function useReveal() {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.15 });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, visible];
}

function Reveal({ children, className = "" }) {
  const [ref, visible] = useReveal();
  return <div ref={ref} className={`reveal ${visible ? "revealed" : ""} ${className}`}>{children}</div>;
}

const pad = (n) => String(n).padStart(2, "0");
const isLandscape = (image) => image?.width && image?.height && image.width >= image.height;

/**
 * One "double page" of the issue: a large photograph on one side, the title,
 * a few smaller photos and the link on the other. Sides alternate down the page.
 */
function Spread({ id, plan, label, title, description, meta, photos, href, reverse, onZoom }) {
  const [main, ...rest] = photos;
  return (
    <section id={id} className="scroll-mt-16 border-t border-rule px-6 py-20 md:px-10 md:py-28">
      <Reveal className="mx-auto grid max-w-7xl items-center gap-10 md:grid-cols-12 md:gap-16">
        <div className={`md:col-span-7 ${reverse ? "md:order-2" : ""}`}>
          {main ? (
            <button
              type="button"
              onClick={() => onZoom(main)}
              className={`group frame frame-hover image-hover relative block w-full overflow-hidden bg-rule/40 [--frame-color:#fff] ${isLandscape(main) ? "aspect-[3/2]" : "aspect-[4/5]"}`}
              aria-label={`Agrandir ${main.title || "la photo"}`}
            >
              <img
                src={displayUrl(main)}
                srcSet={srcSet(main)}
                sizes="(max-width: 768px) 100vw, 58vw"
                alt={main.title || ""}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
            </button>
          ) : (
            <div className="aspect-[4/5] bg-rule/40" />
          )}
        </div>

        <div className={`md:col-span-5 ${reverse ? "md:order-1" : ""}`}>
          <Label>Plan {pad(plan)}{label ? ` · ${label}` : ""}</Label>
          <h2 className="mt-5 font-serif text-4xl leading-tight md:text-6xl">{title}</h2>
          {description && <p className="mt-6 font-serif text-xl italic leading-relaxed text-graphite">{description}</p>}
          {meta && <p className="label-caps mt-6 text-graphite">{meta}</p>}

          {rest.length > 0 && (
            <div className="mt-10 grid grid-cols-3 gap-3">
              {rest.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => onZoom(photo)}
                  className="image-hover relative aspect-square overflow-hidden bg-rule/40"
                  aria-label={`Agrandir ${photo.title || "la photo"}`}
                >
                  <img src={thumbUrl(photo)} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

          <Link href={href} className="label-caps link-rule mt-10 inline-block text-ink">Voir la série</Link>
        </div>
      </Reveal>
    </section>
  );
}

/**
 * Home page, laid out like a magazine issue: cover, contents, one spread per
 * series, closing word. Data comes pre-rendered from the server (cached); it is
 * only fetched in the browser when the server could not reach the API.
 */
export default function HomeClient({ initialImages = null, initialGalleries = null, heroId = null }) {
  const [images, setImages] = useState(initialImages || []);
  const [galleries, setGalleries] = useState(initialGalleries || []);
  const [enlarged, setEnlarged] = useState(null);

  useEffect(() => {
    if (initialGalleries !== null && initialImages !== null) return;
    galleriesApi.getImages("best-of")
      .then((data) => setImages(Array.isArray(data) ? data : []))
      .catch(() => setImages([]));
    Promise.all([galleriesApi.getFeatured(), galleriesApi.getPublic()])
      .then(([featured, publicByType]) => Promise.all(pickHomeGalleries(featured, publicByType).map((g) =>
        galleriesApi.getImages(g.slug)
          .then((photos) => ({ ...g, preview: Array.isArray(photos) ? photos.slice(0, PREVIEW_COUNT) : [] }))
          .catch(() => ({ ...g, preview: [] })))))
      .then(setGalleries)
      .catch(() => setGalleries([]));
  }, [initialGalleries, initialImages]);

  useEffect(() => {
    if (!enlarged) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && setEnlarged(null);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [enlarged]);

  // Drawn on the server (rotating cover); else a landscape photo, which fills a
  // wide screen without heavy cropping
  const hero = images.find((i) => i.id === heroId) || images.find(isLandscape) || images[0];
  const selection = images.filter((image) => image !== hero).slice(0, PREVIEW_COUNT);

  // Plan 01 is the cover; the spreads follow in order, then the closing word
  const spreads = [];
  if (selection.length > 0) {
    spreads.push({
      id: "selection", label: "Sélection", title: "Photographies choisies",
      meta: photoCount(images.length), photos: selection, href: "/gallery/best-of",
    });
  }
  galleries.forEach((g) => spreads.push({
    id: g.slug, label: galleryTypeLabel(g), title: g.name || g.title, description: g.description,
    meta: photoCount(g.image_count), photos: g.preview || [], href: `/gallery/${g.slug}`,
  }));
  const closingPlan = spreads.length + 2;

  return (
    <div>
      {/* Cover: one full-bleed photograph behind the transparent header, name set on the image */}
      <section className="relative h-svh max-h-[1100px] min-h-[520px] overflow-hidden bg-ink text-paper">
        {hero && (
          <img
            src={displayUrl(hero)}
            srcSet={srcSet(hero)}
            sizes="100vw"
            alt={hero.title || "Photographie d'Emilien Fourgnier"}
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        {/* Light shades at the top (transparent header) and bottom (text) only */}
        <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-ink/75 via-ink/30 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink/70 to-transparent" />
        <div className="frame absolute inset-x-0 bottom-0 top-16 text-paper [--frame-weight:2px] [--frame-inset:20px] [--frame-size:36px] md:[--frame-inset:32px] md:[--frame-size:56px]" />

        <div className="absolute inset-x-0 bottom-0 px-8 pb-12 md:px-16 md:pb-16">
          <div className="mx-auto flex max-w-[1600px] flex-col gap-8 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="label-caps text-paper/80">Plan 01 · Photographie</p>
              <h1 className="mt-4 font-serif text-5xl leading-none md:text-8xl">Emilien Fourgnier</h1>
              <p className="mt-5 font-serif text-xl italic text-paper/85 md:text-2xl">
                Rue, noir et blanc, lieux abandonnés.
              </p>
            </div>
            <a href="#sommaire" className="label-caps link-rule self-start text-paper md:self-auto">Au sommaire</a>
          </div>
        </div>
      </section>

      {/* Contents: every following plan, as anchors */}
      {spreads.length > 0 && (
        <nav id="sommaire" aria-label="Sommaire" className="scroll-mt-16 px-6 py-16 md:px-10 md:py-20">
          <div className="mx-auto max-w-7xl">
            <Label>Au sommaire</Label>
            <ol className="mt-8 grid border-t border-ink/30 sm:grid-cols-2 lg:grid-cols-3">
              {spreads.map((spread, index) => (
                <li key={spread.id} className="border-b border-ink/30">
                  <a href={`#${spread.id}`} className="group flex items-baseline gap-5 py-5 pr-6">
                    <span className="label-caps text-graphite">{pad(index + 2)}</span>
                    <span className="font-serif text-2xl transition-colors group-hover:text-graphite">{spread.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </nav>
      )}

      {spreads.map((spread, index) => (
        <Spread key={spread.id} plan={index + 2} reverse={index % 2 === 1} onZoom={setEnlarged} {...spread} />
      ))}

      {/* Closing word, in the photographer's own words (from the bio) */}
      <section className="border-t border-rule px-6 py-28 md:px-10 md:py-40">
        <Reveal className="mx-auto max-w-3xl text-center">
          <Label>Plan {pad(closingPlan)} · Le mot de la fin</Label>
          <blockquote className="mt-10 font-serif text-3xl italic leading-snug md:text-5xl">
            «&nbsp;Je cherche à capturer la beauté de ce monde.&nbsp;»
          </blockquote>
          <p className="label-caps mt-8 text-graphite">Emilien Fourgnier</p>
          <div className="mt-12 flex justify-center gap-10">
            <Link href="/galleries" className="label-caps link-rule text-ink">Toutes les collections</Link>
            <Link href="/bio" className="label-caps link-rule text-ink">À propos</Link>
          </div>
        </Reveal>
      </section>

      {enlarged && (
        <div
          className="fade-in fixed inset-0 z-[60] flex items-center justify-center bg-ink/95 p-6"
          onClick={() => setEnlarged(null)}
          role="dialog"
          aria-modal="true"
          aria-label={enlarged.title || "Photo agrandie"}
        >
          <button type="button" onClick={() => setEnlarged(null)} className="label-caps absolute right-6 top-6 text-paper/80 hover:text-paper">
            Fermer
          </button>
          <figure className="max-h-full" onClick={(e) => e.stopPropagation()}>
            <img src={displayUrl(enlarged)} srcSet={srcSet(enlarged)} sizes="100vw" alt={enlarged.title || ""} className="max-h-[85vh] w-auto object-contain" />
            {enlarged.title && <figcaption className="label-caps mt-5 text-center text-paper/70">{enlarged.title}</figcaption>}
          </figure>
        </div>
      )}
    </div>
  );
}
