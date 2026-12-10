import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Fingerprint, Lock, Moon, ShieldCheck, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';

export function AuthShell({
  eyebrow,
  title,
  description,
  children
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { theme, resolved, toggle } = useTheme();

  return (
    <div className="relative min-h-dvh overflow-hidden bg-ink-950">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-brand-500/20 blur-[110px] animate-pulse-soft" />
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-sky-500/10 blur-[120px] animate-float" />
        <div className="absolute bottom-0 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-400/10 blur-[100px]" />
        <div
          className="absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.7) 1px, transparent 1px)',
            backgroundSize: '64px 64px'
          }}
        />
      </div>

      <button
        onClick={toggle}
        className="absolute right-4 top-4 z-20 rounded-xl border border-white/10 bg-white/5 p-2.5 text-white/70 backdrop-blur transition hover:bg-white/10 hover:text-white"
        title={`Cambiar tema (${theme})`}
        aria-label="Cambiar tema visual"
      >
        {resolved === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="relative z-10 grid min-h-dvh lg:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between p-10 text-white lg:flex xl:p-14">
          <div>
            <Link to="/login" className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 text-sm font-bold text-ink-950 shadow-glow">
                IP
              </span>
              <div>
                <p className="text-sm font-semibold tracking-[0.14em]">INVISIBLE PARTNER OS</p>
                <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">Sistema Operativo de Socio Invisible</p>
              </div>
            </Link>

            <div className="mt-20 max-w-xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-white/55">
                <Sparkles className="h-3 w-3 text-brand-400" /> Acceso privado
              </div>
              <h1 className="mt-6 text-balance text-4xl font-semibold leading-[1.08] tracking-tight xl:text-5xl">
                Tu negocio, protegido de principio a fin.
              </h1>
              <p className="mt-5 max-w-lg text-sm leading-relaxed text-white/55">
                Recupera el acceso a tu centro de control. Cada espacio de trabajo mantiene su información
                aislada y sus credenciales cifradas.
              </p>
            </div>
          </div>

          <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
            {[
              { icon: ShieldCheck, title: 'Sesiones protegidas', text: 'Autenticación y 2FA' },
              { icon: Lock, title: 'Datos cifrados', text: 'Aislamiento por workspace' }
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
          <div className="w-full max-w-[430px] rounded-[28px] border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-2xl sm:p-8">
            <Link to="/login" className="mb-8 inline-flex items-center gap-2 text-xs text-white/40 transition hover:text-white">
              <ArrowLeft className="h-3.5 w-3.5" /> Volver al inicio de sesión
            </Link>

            <div className="flex items-center gap-2 text-brand-400">
              <Fingerprint className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em]">{eyebrow}</span>
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-white/45">{description}</p>

            <div className="mt-7 space-y-4">{children}</div>

            <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[10px] leading-relaxed text-white/35">
              El registro público está deshabilitado. Si necesitas acceso, solicita una invitación al propietario
              o administrador del espacio de trabajo.
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
