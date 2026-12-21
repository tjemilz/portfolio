import Image from 'next/image';
import Link from 'next/link';
import Label from '../components/brand/Label';

export const metadata = {
  title: 'À propos',
  description: 'Emilien Fourgnier, photographe : rue, noir et blanc, exploration.',
};

const EQUIPMENT = [
  { name: 'Sony a6700', detail: 'Boîtier hybride APS-C, 26 MP, stabilisation 5 axes' },
  { name: 'Sigma 18-50 mm f/2.8', detail: 'Zoom polyvalent, ouverture constante' },
];

const SOCIAL_LINKS = [
  { href: 'https://www.tiktok.com/@emilzlife', label: 'TikTok' },
  { href: 'https://www.linkedin.com/in/emilien-fourgnier-65080a292/', label: 'LinkedIn' },
];

export default function BioPage() {
  return (
    <div className="px-6 pb-24 pt-32 md:px-10 md:pt-40">
      <div className="mx-auto max-w-6xl">
        <header className="border-b border-rule pb-12">
          <Label>À propos</Label>
          <h1 className="mt-4 font-serif text-5xl md:text-7xl">Qui suis-je&nbsp;?</h1>
        </header>

        <section className="grid grid-cols-1 items-start gap-16 py-20 lg:grid-cols-2 lg:gap-24">
          <div className="relative aspect-[4/5] overflow-hidden bg-rule/50">
            <Image
              src="/portrait.webp"
              alt="Portrait d'Emilien Fourgnier"
              fill
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
              priority
            />
          </div>

          <div className="lg:pt-8">
            <h2 className="font-serif text-3xl md:text-4xl">Photographe passionné</h2>
            <div className="mt-8 space-y-6 text-lg leading-relaxed text-graphite">
              <p>
                Moi, c&apos;est <span className="text-ink">Emilien</span>, photographe amateur.
                Ma passion pour la photographie a commencé grâce au club INTv et j&apos;en suis maintenant fan.
              </p>
              <p>
                Mon approche photographique s&apos;inspire de ce que je vois et qui me communique des émotions.
                Je cherche à capturer la <span className="text-ink">beauté de ce monde</span>.
              </p>
              <p>
                À travers mes différentes collections — noir et blanc, scènes urbaines ou exploration —
                je tente de partager ma vision du monde et les émotions que ces instants éphémères évoquent.
              </p>
            </div>

            <blockquote className="mt-14 border-t border-rule pt-8">
              <p className="font-serif text-2xl italic leading-snug">
                «&nbsp;La photographie est une brève complicité entre la prévoyance et le hasard.&nbsp;»
              </p>
              <cite className="label-caps mt-4 block not-italic text-graphite">John Stuart Mill</cite>
            </blockquote>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-12 border-t border-rule py-20 md:grid-cols-2">
          <div>
            <Label>Équipement</Label>
            <h3 className="mt-4 font-serif text-3xl">Sur le terrain</h3>
            <p className="mt-6 max-w-md leading-relaxed text-graphite">
              Un bon équipement ne fait pas le photographe, mais il permet d&apos;exprimer pleinement sa vision.
            </p>
          </div>
          <dl className="divide-y divide-rule border-y border-rule">
            {EQUIPMENT.map(({ name, detail }) => (
              <div key={name} className="py-6">
                <dt className="font-serif text-xl">{name}</dt>
                <dd className="mt-1 text-graphite">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="border-t border-rule py-24 text-center">
          <Label>Contact</Label>
          <h3 className="mt-4 font-serif text-4xl md:text-5xl">Travaillons ensemble</h3>
          <p className="mx-auto mt-6 max-w-xl leading-relaxed text-graphite">
            Pour une question, une collaboration ou simplement pour échanger autour de la photographie.
          </p>
          <a
            href="mailto:efourgnier94370@gmail.com"
            className="label-caps mt-10 inline-block border border-ink bg-ink px-8 py-4 text-paper transition-colors hover:bg-ink/85"
          >
            Écrire un message
          </a>
          <ul className="mt-10 flex justify-center gap-10">
            {SOCIAL_LINKS.map(({ href, label }) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer" className="label-caps link-rule text-graphite hover:text-ink">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <nav className="border-t border-rule pt-12 text-center">
          <Link href="/galleries" className="label-caps link-rule text-ink">Découvrir les collections</Link>
        </nav>
      </div>
    </div>
  );
}
