"use client";

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../providers/AuthProvider';
import MfaFlow from '../components/auth/MfaFlow';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, completeLogin, isAuthenticated, loading: authLoading } = useAuth();
  // { mode: 'verify' | 'setup', ticket } while an admin completes the second factor
  const [mfaStep, setMfaStep] = useState(null);
  
  const [formData, setFormData] = useState({
    username: '',
    password: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  // Redirect to galleries by default, or to the specified redirect URL
  // Only same-site paths: '//evil.com' or 'https://evil.com' would be an open redirect
  const requested = searchParams.get('redirect') || '';
  const redirectUrl = /^\/(?![/\\])/.test(requested) ? requested : '/galleries';

  // Redirect if already authenticated (only after auth check is complete)
  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      router.push(redirectUrl);
    }
  }, [isAuthenticated, authLoading, router, redirectUrl]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const data = await login(formData.username, formData.password);
      if (data.mfa_required || data.mfa_setup_required) {
        setMfaStep({ mode: data.mfa_required ? 'verify' : 'setup', ticket: data.mfa_token });
        setFormData({ username: formData.username, password: '' });
        setLoading(false);
      }
      // Otherwise the useEffect redirects once isAuthenticated becomes true
    } catch (err) {
      setError(err.message || 'Erreur de connexion. Veuillez réessayer.');
      setLoading(false);
    }
  };

  if (authLoading && !mfaStep) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-10 h-10 border-2 border-accent/20 border-t-accent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full">
        {/* Header */}
        <div className="text-center mb-10">
          <Link href="/" className="inline-block">
            <span className="font-serif text-3xl text-space-indigo">Still24</span>
          </Link>
          <h1 className="mt-8 font-serif text-2xl text-space-indigo">
            {mfaStep ? 'Double authentification' : 'Connexion'}
          </h1>
          <p className="mt-2 text-slate-grey font-light">
            {mfaStep ? 'Vérification de votre identité' : 'Accédez à vos galeries privées'}
          </p>
        </div>
        
        {/* Form Card */}
        <div className="bg-white p-8 rounded-sm shadow-sm border border-slate-grey/10">
          {mfaStep ? (
            <MfaFlow
              mode={mfaStep.mode}
              ticket={mfaStep.ticket}
              onSuccess={(user) => { setMfaStep(null); completeLogin(user); }}
              onCancel={() => setMfaStep(null)}
            />
          ) : (
          <form className="space-y-6" onSubmit={handleSubmit}>
            {error && (
              <div className="p-4 bg-red-50 border border-red-100 rounded-sm">
                <p className="text-sm text-red-600">{error}</p>
              </div>
            )}
            
            <div>
              <label htmlFor="username" className="block text-sm font-medium text-shadow-grey mb-2">
                Nom d&apos;utilisateur
              </label>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                required
                className="w-full px-4 py-3 border border-slate-grey/20 rounded-sm text-space-indigo placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition-colors"
                placeholder="Entrez votre identifiant"
                value={formData.username}
                onChange={handleChange}
              />
            </div>
            
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-shadow-grey mb-2">
                Mot de passe
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="w-full px-4 py-3 border border-slate-grey/20 rounded-sm text-space-indigo placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent transition-colors"
                placeholder="Entrez votre mot de passe"
                value={formData.password}
                onChange={handleChange}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 bg-space-indigo text-white rounded-sm font-medium hover:bg-shadow-grey focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? (
                <span className="flex items-center justify-center">
                  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Connexion...
                </span>
              ) : (
                'Se connecter'
              )}
            </button>
          </form>
          )}
        </div>
        
        {/* Footer */}
        <div className="mt-8 text-center">
          <Link 
            href="/" 
            className="inline-flex items-center gap-2 text-slate-grey hover:text-accent transition-colors group"
          >
            <svg className="w-4 h-4 transform group-hover:-translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            Retour au site
          </Link>
        </div>
      </div>
    </div>
  );
}

// Loading fallback for Suspense
function LoginLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-10 h-10 border-2 border-accent/20 border-t-accent rounded-full animate-spin"></div>
    </div>
  );
}

// Main export wrapped in Suspense for useSearchParams
export default function LoginPage() {
  return (
    <Suspense fallback={<LoginLoading />}>
      <LoginForm />
    </Suspense>
  );
}
