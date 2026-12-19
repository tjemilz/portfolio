import React from 'react';
import Link from 'next/link';
import Image from 'next/image';

const Footer = () => {
  const currentYear = new Date().getFullYear();
  
  // Liens réseaux sociaux - À personnaliser
  const socialLinks = {
    tiktok: 'https://www.tiktok.com/@emilzlife',
    linkedin: 'https://www.linkedin.com/in/emilien-fourgnier-65080a292/'
  };
  
  return (
    <footer className="w-full py-12 px-6 bg-space-indigo text-white">
      <div className="max-w-6xl mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
          {/* Logo & Description */}
          <div>
            <div className="mb-4">
              <Image 
                src="/Logo HD.png" 
                alt="Still24 Logo" 
                width={200} 
                height={200}
                className="h-16 w-auto brightness-0 invert"
              />
            </div>
            <p className="text-slate-grey text-sm leading-relaxed">
              Photographe passionné capturant les moments uniques de la vie à travers un regard artistique.
            </p>
          </div>
          
          {/* Navigation */}
          <div>
            <h4 className="text-sm font-medium uppercase tracking-wider mb-4 text-white/80">Navigation</h4>
            <ul className="space-y-2">
              <li>
                <Link href="/galleries" className="text-slate-grey hover:text-white transition-colors text-sm">
                  Galeries
                </Link>
              </li>
              <li>
                <Link href="/bio" className="text-slate-grey hover:text-white transition-colors text-sm">
                  À propos
                </Link>
              </li>
              <li>
                <Link href="/login" className="text-slate-grey hover:text-white transition-colors text-sm">
                  Connexion
                </Link>
              </li>
            </ul>
          </div>
          
          {/* Contact & Social */}
          <div>
            <h4 className="text-sm font-medium uppercase tracking-wider mb-4 text-white/80">Contact</h4>
            <div className="flex space-x-4">
              <a 
                href={socialLinks.tiktok} 
                target="_blank" 
                rel="noopener noreferrer" 
                className="text-slate-grey hover:text-accent transition-colors" 
                aria-label="TikTok"
              >
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/>
                </svg>
              </a>
              <a 
                href={socialLinks.linkedin} 
                target="_blank" 
                rel="noopener noreferrer" 
                className="text-slate-grey hover:text-accent transition-colors" 
                aria-label="LinkedIn"
              >
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                </svg>
              </a>
            </div>
          </div>
        </div>
        
        {/* Copyright */}
        <div className="pt-8 border-t border-white/10 text-center">
          <p className="text-slate-grey text-sm">
            &copy; {currentYear} Still24 - Emilien Fourgnier. Tous droits réservés.
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;