"use client";

import { useEffect, useState } from 'react';
import { authApi } from '../../lib/api';

const inputClass =
  'w-full px-4 py-3 border border-slate-grey/20 rounded-sm text-space-indigo text-center tracking-[0.3em] text-lg focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent';
const buttonClass =
  'w-full py-3 px-4 bg-space-indigo text-white rounded-sm font-medium hover:bg-shadow-grey disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="p-4 bg-red-50 border border-red-100 rounded-sm" role="alert">
      <p className="text-sm text-red-600">{message}</p>
    </div>
  );
}

/**
 * Shows recovery codes once and waits for an explicit acknowledgement.
 */
export function RecoveryCodes({ codes, onDone }) {
  const [saved, setSaved] = useState(false);
  const download = () => {
    const blob = new Blob([`Still24 - codes de secours\n\n${codes.join('\n')}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'still24-codes-de-secours.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-grey">
        Conservez ces codes dans un endroit sûr (gestionnaire de mots de passe). Chacun permet une seule
        connexion si vous perdez votre téléphone. Ils ne seront plus affichés.
      </p>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm text-space-indigo bg-slate-grey/5 p-4 rounded-sm">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <button type="button" onClick={download} className="w-full py-2 border border-slate-grey/30 rounded-sm text-sm">
        Télécharger les codes
      </button>
      <label className="flex items-center gap-2 text-sm text-shadow-grey">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        J&apos;ai enregistré mes codes de secours
      </label>
      <button type="button" disabled={!saved} onClick={onDone} className={buttonClass}>
        Continuer
      </button>
    </div>
  );
}

/**
 * Second login step for administrators.
 * mode 'verify': enter a TOTP or recovery code. mode 'setup': scan a QR code, confirm, save recovery codes.
 */
export default function MfaFlow({ mode, ticket, onSuccess, onCancel }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [enrolment, setEnrolment] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [useRecovery, setUseRecovery] = useState(false);

  useEffect(() => {
    if (mode !== 'setup') return;
    let cancelled = false;
    authApi.mfa('setup', { mfa_token: ticket })
      .then((data) => {
        if (cancelled) return;
        const secret = new URL(data.otpauth_uri).searchParams.get('secret');
        setEnrolment({ qr: data.qr_code, secret });
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => { cancelled = true; };
  }, [mode, ticket]);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await authApi.mfa(mode === 'setup' ? 'confirm' : 'verify', { mfa_token: ticket, code });
      if (data.recovery_codes) {
        setRecovery({ codes: data.recovery_codes, user: data.user });
      } else {
        onSuccess(data.user);
      }
    } catch (err) {
      setError(err.message);
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  if (recovery) {
    return <RecoveryCodes codes={recovery.codes} onDone={() => onSuccess(recovery.user)} />;
  }

  return (
    <form className="space-y-6" onSubmit={submit}>
      <ErrorBox message={error} />

      {mode === 'setup' && (
        <div className="space-y-4 text-sm text-slate-grey">
          <p>
            La double authentification est obligatoire pour les administrateurs. Scannez ce QR code avec une
            application d&apos;authentification (Aegis, 2FAS, Google Authenticator…), puis saisissez le code affiché.
          </p>
          {enrolment ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enrolment.qr} alt="QR code de configuration" width={220} height={220} className="mx-auto" />
              <p className="text-center">
                Saisie manuelle : <code className="font-mono text-space-indigo break-all">{enrolment.secret}</code>
              </p>
            </>
          ) : (
            !error && <div className="mx-auto w-8 h-8 border-2 border-accent/20 border-t-accent rounded-full animate-spin" />
          )}
        </div>
      )}

      {mode === 'verify' && (
        <p className="text-sm text-slate-grey">
          {useRecovery
            ? 'Saisissez un de vos codes de secours (XXXX-XXXX-XXXX-XXXX).'
            : 'Saisissez le code à 6 chiffres de votre application d\'authentification.'}
        </p>
      )}

      <input
        name="code"
        autoComplete="one-time-code"
        inputMode={useRecovery ? 'text' : 'numeric'}
        pattern={useRecovery ? undefined : '[0-9]{6}'}
        maxLength={useRecovery ? 19 : 6}
        required
        autoFocus
        className={inputClass}
        value={code}
        onChange={(e) => setCode(e.target.value.trim())}
        aria-label="Code de vérification"
      />

      <button type="submit" disabled={loading || (mode === 'setup' && !enrolment)} className={buttonClass}>
        {loading ? 'Vérification…' : 'Valider'}
      </button>

      <div className="flex justify-between text-sm">
        <button type="button" onClick={onCancel} className="text-slate-grey hover:text-accent">
          Annuler
        </button>
        {mode === 'verify' && (
          <button type="button" onClick={() => { setUseRecovery(!useRecovery); setCode(''); }}
                  className="text-slate-grey hover:text-accent">
            {useRecovery ? 'Utiliser l\'application' : 'Utiliser un code de secours'}
          </button>
        )}
      </div>
    </form>
  );
}
