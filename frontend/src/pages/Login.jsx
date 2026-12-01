import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { errorMessage } from '../lib/api.js';
import { Brand } from '../components/Layout.jsx';
import { Field, FormError } from '../components/ui.jsx';

export default function Login({ mode }) {
  const isRegister = mode === 'register';
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (isRegister) await register(form.name, form.email, form.password);
      else await login(form.email, form.password);
      navigate('/', { replace: true });
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Brand /></div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div>
            <h1 className="text-lg font-semibold text-white">{isRegister ? 'Create your account' : 'Sign in'}</h1>
            <p className="mt-1 text-sm text-slate-400">{isRegister ? 'New accounts start as viewers; an admin can grant more access.' : 'Track every shipment event, from creation to delivery.'}</p>
          </div>
          {isRegister && <Field label="Name"><input className="input" required minLength={2} value={form.name} onChange={set('name')} autoComplete="name" /></Field>}
          <Field label="Email"><input className="input" type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="Password">
            <input className="input" type="password" required minLength={isRegister ? 8 : 1} value={form.password} onChange={set('password')} autoComplete={isRegister ? 'new-password' : 'current-password'} />
            {isRegister && <span className="mt-1 block text-xs text-slate-500">At least 8 characters, with a letter and a number.</span>}
          </Field>
          <FormError message={error} />
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}</button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-400">
          {isRegister ? 'Already have an account? ' : 'New here? '}
          <Link className="text-accent-soft hover:underline" to={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </div>
    </div>
  );
}
