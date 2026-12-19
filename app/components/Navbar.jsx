"use client";

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import UserMenu from './UserMenu';
import { galleriesApi } from '../lib/api';

/**
 * Site header: logo, gallery links in spaced capitals, the logo's red dot marks
 * the current page. Full-screen menu on mobile.
 */
export default function Navbar() {
  const pathname = usePathname();
  const [galleries, setGalleries] = useState([]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [openedAt, setOpenedAt] = useState(null);
  // The mobile menu closes by itself when the route changes
  const isMenuOpen = openedAt === pathname;

  useEffect(() => {
    galleriesApi.getNavbar()
      .then((data) => setGalleries(Array.isArray(data) ? data : []))
      .catch(() => setGalleries([]));
  }, []);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isMenuOpen]);

  const links = [
    ...galleries.map((g) => ({ href: `/gallery/${g.slug}`, label: g.name || g.title })),
    { href: '/galleries', label: 'Collections' },
    { href: '/bio', label: 'À propos' },
  ];

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 bg-paper/95 backdrop-blur-sm border-b transition-colors duration-500 ${
        isScrolled || isMenuOpen ? 'border-rule' : 'border-transparent'
      }`}
    >
      <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-6 md:px-10" aria-label="Navigation principale">
        <Link href="/" className="shrink-0" aria-label="Still24, accueil">
          <Image src="/logo.png" alt="Still24" width={357} height={200} className="h-11 w-auto" priority />
        </Link>

        <ul className="hidden items-center gap-9 md:flex">
          {links.map(({ href, label }) => {
            const active = pathname === href;
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative label-caps transition-colors duration-300 ${active ? 'text-ink' : 'text-graphite hover:text-ink'}`}
                >
                  {label}
                  {active && (
                    <span className="absolute -bottom-2.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-rec" aria-hidden="true" />
                  )}
                </Link>
              </li>
            );
          })}
          <li className="border-l border-rule pl-9"><UserMenu /></li>
        </ul>

        <button
          type="button"
          className="relative h-10 w-10 md:hidden"
          onClick={() => setOpenedAt(isMenuOpen ? null : pathname)}
          aria-label={isMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={isMenuOpen}
        >
          <span className={`absolute left-2 right-2 h-px bg-ink transition-transform duration-500 ${isMenuOpen ? 'top-1/2 rotate-45' : 'top-[16px]'}`} />
          <span className={`absolute left-2 right-2 h-px bg-ink transition-transform duration-500 ${isMenuOpen ? 'top-1/2 -rotate-45' : 'top-[23px]'}`} />
        </button>
      </nav>

      {isMenuOpen && (
        <div className="fade-in fixed inset-x-0 top-20 bottom-0 overflow-y-auto bg-paper px-6 pb-12 pt-10 md:hidden">
          <ul className="space-y-6">
            {links.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={pathname === href ? 'page' : undefined}
                  className="flex items-center gap-3 font-serif text-4xl text-ink"
                >
                  {label}
                  {pathname === href && <span className="h-1.5 w-1.5 rounded-full bg-rec" aria-hidden="true" />}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-12 border-t border-rule pt-8"><UserMenu /></div>
        </div>
      )}
    </header>
  );
}
