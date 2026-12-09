import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Button, Card, Field, Input } from '@/components/ui';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}restablecer`
    });
    setLoading(false);
    if (resetError) setError(resetError.message);
    else setSent(true);
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 p-4">
      <Card className="w-full max-w-sm" title="Recuperar contraseña" description="Te enviaremos un enlace seguro a tu correo.">
        {sent ? (
          <div className="space-y-4">
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              Enlace enviado a <strong>{email}</strong>. Revisa también la carpeta de spam.
            </p>
            <Link to="/login"><Button variant="outline" className="w-full">Volver al inicio</Button></Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Correo" required>
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@email.com" />
            </Field>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <Button type="submit" className="w-full" loading={loading}>Enviar enlace</Button>
            <Link to="/login" className="block text-center text-xs text-ink-500 hover:text-ink-800">Volver al inicio</Link>
          </form>
        )}
      </Card>
    </div>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setReady(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    setError(null);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (updateError) setError(updateError.message);
    else navigate('/');
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 p-4">
      <Card className="w-full max-w-sm" title="Nueva contraseña" description="Define una contraseña segura de al menos 8 caracteres.">
        {!ready ? (
          <p className="text-sm text-ink-500">
            Abre el enlace que enviamos a tu correo para continuar. Si ya lo abriste, espera unos segundos.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Nueva contraseña" required>
              <Input type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Confirmar contraseña" required>
              <Input type="password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <Button type="submit" className="w-full" loading={loading}>Guardar contraseña</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
