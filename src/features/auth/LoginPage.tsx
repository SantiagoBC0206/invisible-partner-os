
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  TrendingUp,
  Users
} from 'lucide-react';
import { Button, Field, Input } from '@/components/ui';
import { supabase } from '@/lib/supabase';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const { error: signInError } =
        await supabase.auth.signInWithPassword({
          email,
          password
        });

      if (signInError) throw signInError;

      const from =
        (location.state as { from?: string } | null)?.from ?? '/';

      navigate(from, { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar sesión.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-500/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-sky-500/10 blur-3xl" />

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 font-bold text-ink-950">
              IP
            </span>
            <div>
              <p className="text-sm font-semibold tracking-wide">
                INVISIBLE PARTNER OS
              </p>
              <p className="text-xs text-white/50">
                Digital Business & Partnership Management
              </p>
            </div>
          </div>

          <h1 className="mt-16 max-w-lg text-4xl font-semibold leading-tight tracking-tight">
            Todo tu negocio de asociaciones, en un solo lugar.
          </h1>

          <p className="mt-5 max-w-md text-sm leading-relaxed text-white/60">
            Creadores, productos, ventas de Hotmart, finanzas,
            liquidaciones y divisas con trazabilidad completa.
          </p>
        </div>

        <div className="relative grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: Users,
              title: 'Creadores',
              text: 'Fichas, contratos e historial'
            },
            {
              icon: TrendingUp,
              title: 'Rentabilidad',
              text: 'ROI, ROAS y margen real'
            },
            {
              icon: ShieldCheck,
              title: 'Trazabilidad',
              text: 'Libro inmutable y auditoría'
            }
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-white/10 bg-white/5 p-4"
            >
              <item.icon className="h-5 w-5 text-brand-400" />
              <p className="mt-3 text-sm font-medium">{item.title}</p>
              <p className="mt-1 text-xs text-white/50">{item.text}</p>
            </div>
          ))}
        </div>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-950 text-xs font-bold text-brand-400">
              IP
            </span>
            <span className="text-sm font-semibold">
              INVISIBLE PARTNER OS
            </span>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-ink-950">
            Inicia sesión
          </h2>

          <p className="mt-1 text-sm text-ink-500">
            Accede a tu centro de control privado.
          </p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <Field label="Correo" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@email.com"
                  autoComplete="email"
                  className="pl-9"
                />
              </div>
            </Field>

            <Field label="Contraseña" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tu contraseña"
                  autoComplete="current-password"
                  className="pl-9 pr-10"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-2 rounded p-1 text-ink-400 hover:text-ink-700"
                  aria-label={
                    showPassword
                      ? 'Ocultar contraseña'
                      : 'Mostrar contraseña'
                  }
                >
                  {showPassword
                    ? <EyeOff className="h-4 w-4" />
                    : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              size="lg"
              loading={loading}
              icon={<ArrowRight className="h-4 w-4" />}
            >
              Entrar
            </Button>
          </form>

          <div className="mt-5 flex justify-end text-xs">
            <Link
              to="/recuperar"
              className="text-ink-500 hover:text-ink-800"
            >
              Olvidé mi contraseña
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
