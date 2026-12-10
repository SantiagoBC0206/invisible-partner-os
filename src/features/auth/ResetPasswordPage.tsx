import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Field, Input } from '@/components/ui';
import { AuthShell } from '@/features/auth/AuthShell';
import { friendlyAuthError } from '@/features/auth/authErrors';

const inputClass =
  'h-11 border-white/10 bg-white/[0.06] pl-10 text-white placeholder:text-white/25 focus:border-brand-400/60 focus:ring-brand-400/20';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}restablecer`
      });
      if (resetError) throw resetError;
      setSent(true);
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : 'No se pudo enviar el enlace.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Recuperación de acceso"
      title="Recupera tu contraseña"
      description="Te enviaremos un enlace seguro y de un solo uso al correo de tu cuenta autorizada."
    >
      {sent ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-sm leading-relaxed text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Enviamos el enlace a <strong>{email}</strong>. Revisa también la carpeta de spam y espera unos minutos
              antes de solicitar otro.
            </span>
          </div>
          <Button
            variant="outline"
            className="w-full border-white/15 bg-white/5 text-white hover:bg-white/10"
            onClick={() => setSent(false)}
          >
            Enviar a otro correo
          </Button>
          <Link to="/login" className="block text-center text-xs text-white/45 transition hover:text-white">
            Volver al inicio de sesión
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Correo electrónico" required>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-white/30" />
              <Input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className={inputClass}
              />
            </div>
          </Field>
          {error && (
            <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200">
              {error}
            </div>
          )}
          <Button
            type="submit"
            size="lg"
            loading={loading}
            className="h-11 w-full bg-brand-500 text-ink-950 hover:bg-brand-400 focus-visible:ring-brand-400/40"
          >
            Enviar enlace de recuperación
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setReady(Boolean(data.session));
      setChecking(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') {
        setReady(true);
        setChecking(false);
      }
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      navigate('/', { replace: true });
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Nueva contraseña"
      title="Define tu nueva contraseña"
      description="Usa al menos 8 caracteres. Recomendamos combinar mayúsculas, números y símbolos."
    >
      {checking ? (
        <p className="text-sm text-white/45">Verificando el enlace seguro…</p>
      ) : !ready ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-100">
            Abre el enlace que enviamos a tu correo para continuar. Si ya expiró, solicita uno nuevo.
          </div>
          <Link
            to="/recuperar"
            className="flex h-10 w-full items-center justify-center rounded-lg border border-white/15 bg-white/5 text-sm font-medium text-white transition hover:bg-white/10"
          >
            Solicitar un enlace nuevo
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Nueva contraseña" required>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-white/30" />
              <Input
                type={showPassword ? 'text' : 'password'}
                minLength={8}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className={`${inputClass} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-2 top-2 rounded-lg p-1.5 text-white/35 transition hover:bg-white/10 hover:text-white"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field label="Confirmar contraseña" required>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-white/30" />
              <Input
                type={showPassword ? 'text' : 'password'}
                minLength={8}
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repite la contraseña"
                className={inputClass}
              />
            </div>
          </Field>
          {error && (
            <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200">
              {error}
            </div>
          )}
          <Button
            type="submit"
            size="lg"
            loading={loading}
            className="h-11 w-full bg-brand-500 text-ink-950 hover:bg-brand-400 focus-visible:ring-brand-400/40"
          >
            Guardar contraseña
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
