import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Eye, EyeOff, Fingerprint, Lock, Mail, Moon, ShieldCheck, Sparkles, Sun, Users
} from 'lucide-react';
import { Button, Field, Input } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { friendlyAuthError } from '@/features/auth/authErrors';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, resolved, toggle } = useTheme();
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
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo iniciar sesión.';
      setError(friendlyAuthError(message));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh overflow-hidden bg-ink-950">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-brand-500/20 blur-[110px] animate-pulse-soft" />
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-sky-500/10 blur-[120px] animate-float" />
        <div className="absolute bottom-0 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-400/10 blur-[100px]" />
        <div className="absolute inset-0 opacity-[0.035]" style={{
          backgroundImage: 'linear-gradient(rgba(255,255,255,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.7) 1px, transparent 1px)',
          backgroundSize: '64px 64px'
        }} />
      </div>

      <button
        onClick={toggle}
        className="absolute right-4 top-4 z-20 rounded-xl border border-white/10 bg-white/5 p-2.5 text-white/70 backdrop-blur transition hover:bg-white/10 hover:text-white"
        title={`Cambiar tema (${theme})`}
      >
        {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="relative z-10 grid min-h-dvh lg:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between p-10 text-white lg:flex xl:p-14">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 text-sm font-bold text-ink-950 shadow-glow">IP</span>
              <div>
                <p className="text-sm font-semibold tracking-[0.14em]">INVISIBLE PARTNER OS</p>
                <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">Sistema Operativo de Socio Invisible</p>
              </div>
            </div>

            <div className="mt-20 max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-white/55">
                <Sparkles className="h-3 w-3 text-brand-400" /> Centro privado de control
              </div>
              <h1 className="mt-6 text-balance text-4xl font-semibold leading-[1.08] tracking-tight xl:text-5xl">
                Todo tu negocio digital, con la precisión de un socio invisible.
              </h1>
              <p className="mt-5 max-w-lg text-sm leading-relaxed text-white/55">
                Creadores, asociaciones, ventas, finanzas, inversiones y documentos en un solo lugar.
                Con trazabilidad completa y decisiones basadas en datos reales.
              </p>
            </div>
          </div>

          <div className="grid max-w-2xl gap-3 sm:grid-cols-3">
            {[
              { icon: BarChart3, title: 'Rentabilidad real', text: 'ROI, ROAS y margen' },
              { icon: ShieldCheck, title: 'Datos protegidos', text: 'RLS y 2FA' },
              { icon: Users, title: 'Multiworkspace', text: 'Cada negocio aislado' }
            ].map((item) => (
              <div key={item.title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
                <item.icon className="h-4 w-4 text-brand-400" />
                <p className="mt-3 text-xs font-semibold">{item.title}</p>
                <p className="mt-1 text-[10px] text-white/40">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-[420px] rounded-[28px] border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-2xl sm:p-8">
            <div className="mb-8 lg:hidden">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-xs font-bold text-ink-950">IP</span>
                <div>
                  <p className="text-xs font-semibold tracking-wide text-white">INVISIBLE PARTNER OS</p>
                  <p className="text-[9px] uppercase tracking-[0.16em] text-white/40">Socio Invisible</p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-brand-400">
              <Fingerprint className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em]">Acceso privado</span>
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">Bienvenido de vuelta</h2>
            <p className="mt-1 text-sm text-white/45">Ingresa con las credenciales de tu cuenta autorizada.</p>

            <form onSubmit={submit} className="mt-7 space-y-4">
              <Field label="Correo" required>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-white/30" />
                  <Input
                    type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu@email.com" autoComplete="email"
                    className="h-11 border-white/10 bg-white/[0.06] pl-10 text-white placeholder:text-white/25 focus:border-brand-400/60 focus:ring-brand-400/20"
                  />
                </div>
              </Field>
              <Field label="Contraseña" required>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-white/30" />
                  <Input
                    type={showPassword ? 'text' : 'password'} required minLength={8}
                    value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña"
                    autoComplete="current-password"
                    className="h-11 border-white/10 bg-white/[0.06] pl-10 pr-11 text-white placeholder:text-white/25 focus:border-brand-400/60 focus:ring-brand-400/20"
                  />
                  <button
                    type="button" onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-2 rounded-lg p-1.5 text-white/35 transition hover:bg-white/10 hover:text-white"
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>

              {error && (
                <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200">
                  {error}
                </div>
              )}

              <Button
                type="submit" size="lg" loading={loading}
                className="h-11 w-full bg-brand-500 text-ink-950 hover:bg-brand-400 focus-visible:ring-brand-400/40"
                icon={<ArrowRight className="h-4 w-4" />}
              >
                Entrar al centro de control
              </Button>
            </form>

            <div className="mt-5 flex items-center justify-between text-xs">
              <Link to="/recuperar" className="text-white/45 transition hover:text-white">Olvidé mi contraseña</Link>
              <span className="flex items-center gap-1 text-[10px] text-white/25"><Lock className="h-3 w-3" /> Conexión segura</span>
            </div>

            <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[10px] leading-relaxed text-white/35">
              El registro público está deshabilitado. Si necesitas acceso, solicita una invitación al propietario o administrador del espacio de trabajo.
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
