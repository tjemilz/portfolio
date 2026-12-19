import Link from 'next/link';
import Image from 'next/image';

const SOCIAL_LINKS = [
  { href: 'https://www.tiktok.com/@emilzlife', label: 'TikTok' },
  { href: 'https://www.linkedin.com/in/emilien-fourgnier-65080a292/', label: 'LinkedIn' },
];

const NAV_LINKS = [
  { href: '/galleries', label: 'Collections' },
  { href: '/bio', label: 'À propos' },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-rule bg-paper">
      <div className="mx-auto max-w-7xl px-6 py-16 md:px-10">
        <div className="flex flex-col gap-12 md:flex-row md:items-end md:justify-between">
          <div>
            <Image src="/logo.png" alt="Still24" width={357} height={200} className="h-12 w-auto" />
            <p className="mt-6 font-serif text-lg italic text-graphite">Photographie — Emilien Fourgnier</p>
          </div>

          <div className="flex gap-16">
            <ul className="space-y-3">
              {NAV_LINKS.map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className="label-caps link-rule text-graphite hover:text-ink">{label}</Link>
                </li>
              ))}
            </ul>
            <ul className="space-y-3">
              {SOCIAL_LINKS.map(({ href, label }) => (
                <li key={href}>
                  <a href={href} target="_blank" rel="noopener noreferrer" className="label-caps link-rule text-graphite hover:text-ink">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="label-caps mt-16 border-t border-rule pt-8 text-graphite/80">
          © {year} Still24 · Tous droits réservés
        </p>
      </div>
    </footer>
  );
}
