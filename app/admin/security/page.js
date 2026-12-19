"use client";

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AdminLayout from '../AdminLayout';
import { authApi } from '../../lib/api';
import { useAuth } from '../../providers/AuthProvider';
import { RecoveryCodes } from '../../components/auth/MfaFlow';

const inputClass =
  'w-full px-4 py-2 border border-slate-grey/20 rounded-sm text-space-indigo focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent';
const buttonClass =
  'px-4 py-2 bg-space-indigo text-white rounded-sm text-sm font-medium hover:bg-shadow-grey disabled:opacity-50';

function Section({ title, description, children }) {
  return (
    <section className="bg-white p-6 rounded-sm border border-slate-grey/10 shadow-sm space-y-4">
      <div>
        <h2 className="font-serif text-xl text-space-indigo">{title}</h2>
        <p className="text-sm text-slate-grey mt-1">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Status({ state }) {
  if (!state) return null;
  const color = state.ok ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50';
  return <p role="status" className={`text-sm p-3 rounded-sm ${color}`}>{state.message}</p>;
}

function PasswordForm() {
  const [form, setForm] = useState({ old: '', next: '', confirm: '' });
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setState(null);
    try {
      await authApi.changePassword(form.old, form.next, form.confirm);
      setForm({ old: '', next: '', confirm: '' });
      setState({ ok: true, message: 'Mot de passe modifié. Vos autres sessions ont été fermées.' });
    } catch (err) {
      setState({ ok: false, message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 max-w-md">
      <Status state={state} />
      <input type="password" autoComplete="current-password" placeholder="Mot de passe actuel" required
             className={inputClass} value={form.old} onChange={(e) => setForm({ ...form, old: e.target.value })} />
      <input type="password" autoComplete="new-password" placeholder="Nouveau mot de passe (12 caractères min. conseillés)"
             required minLength={8} className={inputClass} value={form.next}
             onChange={(e) => setForm({ ...form, next: e.target.value })} />
      <input type="password" autoComplete="new-password" placeholder="Confirmation" required className={inputClass}
             value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
      <button type="submit" disabled={busy} className={buttonClass}>Modifier le mot de passe</button>
    </form>
  );
}

function RecoveryCodesForm() {
  const [remaining, setRemaining] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [state, setState] = useState(null);

  useEffect(() => {
    authApi.getRecoveryCodesStatus().then((d) => setRemaining(d.remaining)).catch(() => {});
  }, [codes]);

  const submit = async (e) => {
    e.preventDefault();
    setState(null);
    try {
      const data = await authApi.regenerateRecoveryCodes(code);
      setCodes(data.recovery_codes);
      setCode('');
    } catch (err) {
      setState({ ok: false, message: err.message });
    }
  };

  if (codes) return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />;

  return (
    <form onSubmit={submit} className="space-y-3 max-w-md">
      {remaining !== null && (
        <p className={`text-sm ${remaining <= 3 ? 'text-red-600' : 'text-slate-grey'}`}>
          Codes de secours restants : {remaining}
        </p>
      )}
      <Status state={state} />
      <input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required
             placeholder="Code de votre application" className={inputClass} value={code}
             onChange={(e) => setCode(e.target.value.trim())} />
      <button type="submit" className={buttonClass}>Générer de nouveaux codes</button>
    </form>
  );
}

function LogoutAll() {
  const router = useRouter();
  const { logout } = useAuth();
  const [state, setState] = useState(null);

  const run = async () => {
    if (!confirm('Fermer toutes les sessions, y compris celle-ci ?')) return;
    try {
      await authApi.logoutAll();
      await logout();
      router.push('/login');
    } catch (err) {
      setState({ ok: false, message: err.message });
    }
  };

  return (
    <div className="space-y-3">
      <Status state={state} />
      <button type="button" onClick={run} className="px-4 py-2 bg-red-700 text-white rounded-sm text-sm hover:bg-red-800">
        Déconnecter tous les appareils
      </button>
    </div>
  );
}

export default function SecurityPage() {
  return (
    <AdminLayout>
      <div className="max-w-3xl space-y-6">
        <h1 className="font-serif text-3xl text-space-indigo">Sécurité du compte</h1>
        <Section title="Mot de passe" description="Changer le mot de passe ferme les sessions ouvertes sur vos autres appareils.">
          <PasswordForm />
        </Section>
        <Section title="Codes de secours" description="Utilisables une seule fois si vous perdez l'accès à votre application d'authentification.">
          <RecoveryCodesForm />
        </Section>
        <Section title="Sessions" description="En cas de doute (appareil perdu, connexion inconnue), révoquez toutes les sessions.">
          <LogoutAll />
        </Section>
      </div>
    </AdminLayout>
  );
}
