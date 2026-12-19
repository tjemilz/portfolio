"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { galleriesApi } from "./lib/api";
import { displayUrl, srcSet, thumbUrl } from "./lib/images";
import { pickHomeGalleries } from "./lib/home";
import CollectionCard from "./components/brand/CollectionCard";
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

function SectionTitle({ label, title }) {
  return (
    <div className="mb-14 md:mb-20">
      <Label>{label}</Label>
      <h2 className="mt-4 font-serif text-4xl md:text-6xl">{title}</h2>
    </div>
  );
}

/**
 * Home page. Data comes pre-rendered from the server (cached); it is only fetched
 * in the browser when the server could not reach the API (first build).
 */
export default function HomeClient({ initialImages = null, initialGalleries = null }) {
  const [images, setImages] = useState(initialImages || []);
  const [galleries, setGalleries] = useState(initialGalleries || []);
  const [current, setCurrent] = useState(0);
  const [enlarged, setEnlarged] = useState(null);

  useEffect(() => {
    if (initialGalleries !== null && initialImages !== null) return;
    galleriesApi.getImages("best-of")
      .then((data) => setImages(Array.isArray(data) ? data : []))
      .catch(() => setImages([]));
    Promise.all([galleriesApi.getFeatured(), galleriesApi.getPublic()])
      .then(([featured, publicByType]) => setGalleries(pickHomeGalleries(featured, publicByType)))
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

  const hero = images[0];
  const total = images.length;
  const slide = images[current];
  const go = (step) => setCurrent((i) => (i + step + total) % total);
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <div>
      {/* Hero: one photograph in a paper passe-partout, framed by the logo's corners */}
      <section className="px-4 pt-24 md:px-10 md:pt-28">
        <div className="mx-auto max-w-[1600px]">
          {hero ? (
            <div className="frame relative h-[calc(100svh-12rem)] min-h-[360px] text-ink [--frame-inset:-12px] [--frame-size:40px] md:[--frame-inset:-18px] md:[--frame-size:56px]">
              <img
                src={displayUrl(hero)}
                srcSet={srcSet(hero)}
                sizes="100vw"
                alt={hero.title || "Photographie Still24"}
                fetchPriority="high"
                decoding="async"
                className="fade-in absolute inset-0 h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="flex h-[calc(100svh-12rem)] min-h-[360px] items-center justify-center bg-rule/40" />
          )}

          <div className="flex flex-col gap-6 py-8 md:flex-row md:items-end md:justify-between md:py-10">
            <h1 className="font-serif text-4xl italic md:text-5xl">L&apos;instant, arrêté.</h1>
            <Link href="/galleries" className="label-caps link-rule self-start text-ink md:self-auto">
              Découvrir les collections
            </Link>
          </div>
        </div>
      </section>

      {/* Selection */}
      {total > 1 && (
        <section className="border-t border-rule px-6 py-24 md:px-10 md:py-32">
          <div className="mx-auto max-w-7xl">
            <Reveal>
              <div className="flex items-end justify-between">
                <SectionTitle label="Sélection" title="Photographies choisies" />
                <p className="label-caps mb-14 text-graphite md:mb-20">{pad(current + 1)} — {pad(total)}</p>
              </div>

              <button
                type="button"
                onClick={() => setEnlarged(slide)}
                className="group relative block aspect-[3/2] w-full overflow-hidden bg-rule/40 md:aspect-[16/9]"
                aria-label={`Agrandir ${slide?.title || "la photo"}`}
              >
                {images.map((image, index) => {
                  // Only the visible slide and the next one are mounted
                  const isNext = index === (current + 1) % total;
                  if (index !== current && !isNext) return null;
                  return (
                    <img
                      key={image.id || index}
                      src={displayUrl(image)}
                      alt={image.title || ""}
                      loading="lazy"
                      decoding="async"
                      className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-1000 ${index === current ? "opacity-100" : "opacity-0"}`}
                    />
                  );
                })}
              </button>

              <div className="mt-8 flex items-center justify-between gap-6">
                <div className="flex gap-2 overflow-x-auto">
                  {images.map((image, index) => (
                    <button
                      key={image.id || index}
                      type="button"
                      onClick={() => setCurrent(index)}
                      aria-label={`Photo ${index + 1}`}
                      aria-current={index === current}
                      className={`h-14 w-14 shrink-0 overflow-hidden transition-opacity duration-500 md:h-16 md:w-16 ${index === current ? "opacity-100" : "opacity-40 hover:opacity-80"}`}
                    >
                      <img src={thumbUrl(image)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
                <div className="flex shrink-0 gap-6">
                  <button type="button" onClick={() => go(-1)} className="label-caps link-rule text-ink">Précédente</button>
                  <button type="button" onClick={() => go(1)} className="label-caps link-rule text-ink">Suivante</button>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      )}

      {/* Collections */}
      {galleries.length > 0 && (
        <section className="border-t border-rule px-6 py-24 md:px-10 md:py-32">
          <div className="mx-auto max-w-7xl">
            <Reveal>
              <SectionTitle label="Au sommaire" title="Collections" />
            </Reveal>
            <div className="grid grid-cols-1 gap-x-10 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
              {galleries.map((gallery, index) => (
                <Reveal key={gallery.id || gallery.slug}>
                  <CollectionCard gallery={gallery} index={index} />
                </Reveal>
              ))}
            </div>
            <div className="mt-16 text-center">
              <Link href="/galleries" className="label-caps link-rule text-ink">Toutes les collections</Link>
            </div>
          </div>
        </section>
      )}

      {/* Statement */}
      <section className="border-t border-rule px-6 py-28 md:px-10 md:py-40">
        <Reveal className="mx-auto max-w-3xl text-center">
          <blockquote className="font-serif text-3xl italic leading-snug md:text-5xl">
            «&nbsp;Une image fixe, parmi les vingt-quatre qui font une seconde.&nbsp;»
          </blockquote>
          <Link href="/bio" className="label-caps link-rule mt-12 inline-block text-ink">À propos</Link>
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
            <img src={displayUrl(enlarged)} alt={enlarged.title || ""} className="max-h-[85vh] w-auto object-contain" />
            {enlarged.title && <figcaption className="label-caps mt-5 text-center text-paper/70">{enlarged.title}</figcaption>}
          </figure>
        </div>
      )}
    </div>
  );
}
