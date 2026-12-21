"use client";

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../providers/AuthProvider';

const itemClass = 'block w-full px-5 py-2.5 text-left text-sm text-graphite transition-colors hover:bg-ink/[0.03] hover:text-ink';

/** `light` is used while the header sits over the home cover photo. */
export default function UserMenu({ light = false }) {
  const { user, isAuthenticated, logout, loading } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);
  const router = useRouter();
  const isAdmin = user?.role === 'ADMIN' || user?.is_superuser;

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    setIsOpen(false);
    await logout();
    router.push('/');
  };

  if (loading) return <span className="block h-3 w-16 bg-rule animate-pulse" />;

  if (!isAuthenticated) {
    return (
      <Link href="/login" className={`label-caps transition-colors ${light ? 'font-semibold text-paper/95 hover:text-paper' : 'text-graphite hover:text-ink'}`}>
        Espace proches
      </Link>
    );
  }

  const triggerClass = light ? 'font-semibold text-paper/95 hover:text-paper' : 'text-graphite hover:text-ink';
  const name = user?.username || user?.email?.split('@')[0];

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className={`label-caps flex items-center gap-2 transition-colors ${triggerClass}`}
      >
        {name}
        <svg className={`h-3 w-3 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="square" strokeWidth={1.5} d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {isOpen && (
        <div className="fade-in absolute left-0 z-50 mt-4 w-60 border border-rule bg-paper py-2 md:left-auto md:right-0">
          <div className="border-b border-rule px-5 pb-3 pt-2">
            <p className="text-sm text-ink">{user?.username}</p>
            <p className="truncate text-xs text-graphite">{user?.email}</p>
          </div>

          <div className="py-2">
            <Link href="/galleries?filter=private" className={itemClass} onClick={() => setIsOpen(false)}>
              Mes galeries privées
            </Link>
            {isAdmin && (
              <>
                <p className="label-caps px-5 pb-1 pt-4 text-graphite/70">Administration</p>
                <Link href="/admin" className={itemClass} onClick={() => setIsOpen(false)}>Tableau de bord</Link>
                <Link href="/admin/galleries" className={itemClass} onClick={() => setIsOpen(false)}>Galeries</Link>
                <Link href="/admin/images" className={itemClass} onClick={() => setIsOpen(false)}>Images</Link>
                <Link href="/admin/users" className={itemClass} onClick={() => setIsOpen(false)}>Utilisateurs</Link>
              </>
            )}
          </div>

          <div className="border-t border-rule pt-2">
            <button type="button" onClick={handleLogout} className={itemClass}>Se déconnecter</button>
          </div>
        </div>
      )}
    </div>
  );
}
