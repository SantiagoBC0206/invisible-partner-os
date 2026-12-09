import { useState } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { Button, Field, Input } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';

export function MfaGate() {
  const { mfaFactorId, refreshMfa, signOut, profile } = useAuth();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mfaFactorId) {
      setError('No se encontró un factor de autenticación verificado.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaFactorId,
        code: code.trim()
      });
      if (verifyError) throw verifyError;
      await refreshMfa();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ink-950 text-brand-400">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-ink-950">Verificación en dos pasos</h1>
          <p className="mt-1 text-sm text-ink-500">
            Ingresa el código de 6 dígitos de tu aplicación autenticadora.
          </p>
          {profile?.email && <p className="mt-1 text-xs text-ink-400">{profile.email}</p>}
        </div>

        <form onSubmit={submit} className="card space-y-4 p-5">
          <Field label="Código de verificación" required>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                className="pl-9 text-center font-mono text-lg tracking-[0.4em]"
                autoFocus
              />
            </div>
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <Button type="submit" className="w-full" size="lg" loading={loading} disabled={code.length !== 6}>
            Verificar
          </Button>
        </form>

        <button
          onClick={() => { void signOut(); }}
          className="mx-auto mt-4 flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-700"
        >
          <LogOut className="h-3.5 w-3.5" /> Usar otra cuenta
        </button>
      </div>
    </div>
  );
}
