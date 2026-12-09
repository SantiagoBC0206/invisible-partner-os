import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check, Copy, DatabaseBackup, Download, FlaskConical, KeyRound, ServerCog, ShieldCheck, UserPlus, Users
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader, Select,
  Table, Td, Th, useToast
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  downloadBackup, fetchAudit, fetchMembers, fetchSyncRuns, fetchWorkspace, inviteMember, seedDemo, updateWorkspace
} from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export function SettingsPage() {
  const { workspaceId, role, isAdmin } = useWorkspace();
  const { user, refreshMfa } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();

  const workspace = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => fetchWorkspace(workspaceId) });
  const members = useQuery({ queryKey: ['members', workspaceId], queryFn: () => fetchMembers(workspaceId) });
  const audit = useQuery({ queryKey: ['audit', workspaceId], queryFn: () => fetchAudit(workspaceId) });
  const syncs = useQuery({ queryKey: ['syncs', workspaceId], queryFn: () => fetchSyncRuns(workspaceId) });
  const mfaFactors = useQuery({
    queryKey: ['mfa-factors', user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data;
    }
  });
  const verifiedFactor = mfaFactors.data?.totp?.find((factor) => factor.status === 'verified') ?? null;

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [baseCurrency, setBaseCurrency] = useState('COP');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [mfaDisableOpen, setMfaDisableOpen] = useState(false);
  const [disablingMfa, setDisablingMfa] = useState(false);

  useEffect(() => {
    if (workspace.data) {
      setName(workspace.data.name);
      setLegalName(workspace.data.legal_name ?? '');
      setTaxId(workspace.data.tax_id ?? '');
      setBaseCurrency(workspace.data.base_currency);
    }
  }, [workspace.data]);

  const save = useMutation({
    mutationFn: () => updateWorkspace(workspaceId, {
      name: name.trim(), legal_name: legalName || null, tax_id: taxId || null, base_currency: baseCurrency
    }),
    onSuccess: () => {
      toast.success('Configuración guardada');
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError: (err: Error) => toast.error(err.message)
  });

  const copy = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copiado`);
  };

  if (workspace.isLoading) return <LoadingBlock />;
  if (workspace.error) return <ErrorBlock message={(workspace.error as Error).message} />;

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/hotmart-webhook?ws=${workspaceId}`;

  return (
    <div>
      <PageHeader title="Configuración" description="Espacio de trabajo, equipo, conexiones y respaldos." />

      <div className="grid gap-3 xl:grid-cols-2">
        <Card title="Datos del negocio" description="Aparecen en los documentos y reportes.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre comercial" className="sm:col-span-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} />
            </Field>
            <Field label="Razón social">
              <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} disabled={!isAdmin} />
            </Field>
            <Field label="NIT">
              <Input value={taxId} onChange={(e) => setTaxId(e.target.value)} disabled={!isAdmin} />
            </Field>
            <Field label="Moneda base" hint="Consolida dashboard y reportes.">
              <Select value={baseCurrency} onChange={(e) => setBaseCurrency(e.target.value)} disabled={!isAdmin}>
                {['COP', 'USD', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </Field>
            <div className="flex items-end">
              {isAdmin && <Button onClick={() => save.mutate()} loading={save.isPending}>Guardar cambios</Button>}
            </div>
          </div>
        </Card>

        <Card
          title="Equipo"
          description={`Tu rol: ${role}`}
          actions={isAdmin && <Button size="sm" variant="outline" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => setInviteOpen(true)}>Invitar</Button>}
          bodyClassName="p-0"
        >
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Miembro</Th><Th>Rol</Th><Th>Desde</Th></tr></thead>
            <tbody>
              {(members.data ?? []).map((member) => (
                <tr key={member.user_id} className="table-row">
                  <Td>
                    <p className="text-xs font-medium text-ink-800">{member.profile?.full_name ?? member.profile?.email ?? member.user_id.slice(0, 8)}</p>
                    <p className="text-[11px] text-ink-400">{member.profile?.email ?? ''}{member.user_id === user?.id ? ' · tú' : ''}</p>
                  </Td>
                  <Td><Badge tone={member.role === 'owner' ? 'brand' : 'neutral'}>
                    {({ owner: 'Propietario', admin: 'Administrador', operator: 'Operador', viewer: 'Solo lectura' } as Record<string, string>)[member.role] ?? member.role}
                  </Badge></Td>
                  <Td className="text-xs text-ink-500">{formatDateTime(member.created_at)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Card title="Conexión Hotmart" description="Webhook y sincronización de ventas">
          <div className="space-y-3">
            <div>
              <p className="label">URL de webhook</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-ink-50 px-3 py-2 font-mono text-[11px] text-ink-700">{webhookUrl}</code>
                <Button size="sm" variant="outline" onClick={() => copy(webhookUrl, 'Webhook')} icon={<Copy className="h-3.5 w-3.5" />}>Copiar</Button>
              </div>
            </div>
            <div className="rounded-lg border border-ink-200 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-700"><KeyRound className="h-3.5 w-3.5" /> Secretos requeridos</p>
              <ul className="mt-2 space-y-1 font-mono text-[11px] text-ink-500">
                <li>HOTMART_CLIENT_ID</li>
                <li>HOTMART_CLIENT_SECRET</li>
                <li>HOTMART_WEBHOOK_TOKEN</li>
              </ul>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-400">
                Se configuran en Supabase → Edge Functions → Secrets. Nunca se guardan en el navegador.
                El token del webhook debe coincidir con el header X-HOTMART-HOTTOK.
              </p>
            </div>
            {syncs.data && syncs.data.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-ink-500">Últimas sincronizaciones</p>
                <ul className="space-y-1">
                  {syncs.data.slice(0, 4).map((run) => (
                    <li key={run.id} className="flex items-center justify-between rounded-lg bg-ink-50 px-2.5 py-1.5 text-[11px]">
                      <span className="text-ink-500">{formatDateTime(run.started_at)}</span>
                      <span className={run.status === 'success' ? 'text-emerald-700' : run.status === 'failed' ? 'text-red-600' : 'text-amber-700'}>
                        {run.status} · {formatNumber(run.items_imported)} importadas
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <Card title="Respaldo y recuperación" description="Exportación cifrable desde el agente Windows">
          <div className="space-y-3">
            <div className="flex items-start gap-2.5">
              <DatabaseBackup className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <div>
                <p className="text-xs font-medium text-ink-800">Respaldo completo</p>
                <p className="text-[11px] text-ink-400">Exporta todas las tablas del espacio de trabajo en JSON.</p>
              </div>
            </div>
            <Button
              size="sm" variant="outline" icon={<Download className="h-3.5 w-3.5" />} loading={backingUp}
              onClick={async () => {
                setBackingUp(true);
                try { await downloadBackup(workspaceId); toast.success('Respaldo descargado'); }
                catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo exportar'); }
                finally { setBackingUp(false); }
              }}
            >
              Descargar respaldo
            </Button>
            <div className="rounded-lg bg-ink-50 p-3 text-[11px] leading-relaxed text-ink-500">
              <p className="font-medium text-ink-700">Política sugerida</p>
              <p>Local diario · 14 días. Nube diaria · 14 días. Semanal · 8 semanas. Mensual · 12 meses.</p>
              <p className="mt-1">Una copia no es una estrategia de recuperación hasta probar su restauración.</p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="mt-3" title="Seguridad de la cuenta" description="Verificación en dos pasos con aplicación autenticadora (TOTP)">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <div>
              <p className="text-xs font-medium text-ink-800">
                {verifiedFactor ? '2FA activo' : '2FA no configurado'}
              </p>
              <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-ink-500">
                {verifiedFactor
                  ? 'Tu cuenta exige un código AAL2 para acceder a los datos del espacio. Guárdalo en un lugar seguro y conserva la app autenticadora.'
                  : 'Protege el acceso a información financiera con Google Authenticator, Authy, 1Password o cualquier app TOTP.'}
              </p>
            </div>
          </div>
          {verifiedFactor ? (
            <Button size="sm" variant="outline" onClick={() => setMfaDisableOpen(true)}>Desactivar 2FA</Button>
          ) : (
            <Button size="sm" variant="outline" icon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => setMfaOpen(true)}>Activar 2FA</Button>
          )}
        </div>
      </Card>

      <Card className="mt-3" title="Datos de demostración" description="Carga un negocio completo de ejemplo para validar el producto">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <div>
              <p className="text-xs font-medium text-ink-800">2 creadores · 2 asociaciones · 4 productos · 60 ventas · 3 gastos · 1 liquidación pagada</p>
              <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-ink-500">
                Solo funciona en un espacio vacío. Sirve para probar dashboard, ventas, finanzas y liquidaciones sin cargar datos reales.
              </p>
            </div>
          </div>
          <Button
            size="sm" variant="outline" icon={<FlaskConical className="h-3.5 w-3.5" />}
            disabled={!isAdmin} onClick={() => setDemoOpen(true)}
          >
            Cargar demostración
          </Button>
        </div>
      </Card>

      <Card className="mt-3" title="Registro de actividad" description="Últimos cambios auditables" bodyClassName="p-0">
        {audit.isLoading ? <LoadingBlock /> : (
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Fecha</Th><Th>Acción</Th><Th>Entidad</Th><Th>Actor</Th></tr></thead>
            <tbody>
              {(audit.data ?? []).map((entry) => (
                <tr key={entry.id} className="table-row">
                  <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(entry.created_at)}</Td>
                  <Td><Badge tone="neutral">{entry.action}</Badge></Td>
                  <Td className="text-xs">{entry.entity_type}<span className="ml-1 font-mono text-[10px] text-ink-400">{entry.entity_id?.slice(0, 8)}</span></Td>
                  <Td className="font-mono text-[10px] text-ink-400">{entry.actor_id?.slice(0, 8) ?? 'sistema'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3 text-[11px] text-ink-500">
        <ShieldCheck className="h-4 w-4 text-brand-600" />
        <span>RLS activo en todas las tablas. El libro financiero no admite edición ni borrado.</span>
        <span className="ml-auto flex items-center gap-1"><ServerCog className="h-3.5 w-3.5" /> {import.meta.env.VITE_APP_ENV ?? 'production'}</span>
      </div>

      <ConfirmDialog
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        title="Cargar datos de demostración"
        message="Se crearán creadores, asociaciones, productos, 60 ventas, gastos y una liquidación pagada en este espacio. Solo se permite si el espacio está vacío. ¿Continuar?"
        confirmLabel="Cargar demostración"
        loading={seeding}
        onConfirm={async () => {
          setSeeding(true);
          try {
            const result = await seedDemo(workspaceId);
            toast.success(`Demostración cargada: ${result.sales} ventas y ${result.creators} creadores`);
            setDemoOpen(false);
            queryClient.clear();
            navigate('/');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo cargar la demostración');
          } finally {
            setSeeding(false);
          }
        }}
      />

      {mfaOpen && (
        <MfaEnrollModal
          onClose={() => setMfaOpen(false)}
          onEnabled={() => {
            setMfaOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['mfa-factors'] });
          }}
        />
      )}

      <ConfirmDialog
        open={mfaDisableOpen}
        onClose={() => setMfaDisableOpen(false)}
        title="Desactivar verificación en dos pasos"
        message="La cuenta quedará protegida solo con contraseña. Podrás volver a activar 2FA cuando quieras."
        confirmLabel="Desactivar"
        loading={disablingMfa}
        onConfirm={async () => {
          if (!verifiedFactor) return;
          setDisablingMfa(true);
          try {
            const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedFactor.id });
            if (error) throw error;
            await refreshMfa();
            void queryClient.invalidateQueries({ queryKey: ['mfa-factors'] });
            setMfaDisableOpen(false);
            toast.success('2FA desactivado');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo desactivar 2FA');
          } finally {
            setDisablingMfa(false);
          }
        }}
      />

      {inviteOpen && isAdmin && (
        <InviteModal workspaceId={workspaceId} onClose={() => setInviteOpen(false)} onInvited={() => {
          setInviteOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['members', workspaceId] });
        }} />
      )}
    </div>
  );
}


function InviteModal({ workspaceId, onClose, onInvited }: { workspaceId: string; onClose: () => void; onInvited: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('operator');
  const [saving, setSaving] = useState(false);

  const send = async () => {
    if (saving) return;

    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      return toast.error('Escribe el correo electrónico.');
    }

    if (
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return toast.error('Escribe una dirección de correo válida.');
    }

    if (!['admin', 'operator', 'viewer'].includes(role)) {
      return toast.error('El rol seleccionado no es válido.');
    }

    setSaving(true);

    try {
      const result = await inviteMember(workspaceId, normalizedEmail, role);

      if (result.invited) {
        toast.success('Invitación enviada correctamente.');
      } else {
        toast.success('Miembro agregado al espacio de trabajo.');
      }

      onInvited();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'No se pudo completar la invitación.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title="Invitar miembro"
      description="Si la cuenta no existe, se enviará un enlace de registro."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            onClick={send}
            loading={saving}
            disabled={saving}
            icon={<Users className="h-4 w-4" />}
          >
            Invitar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Correo" required>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="persona@email.com"
            disabled={saving}
          />
        </Field>

        <Field
          label="Rol"
          hint="Operador puede registrar ventas y movimientos. Administrador también puede gestionar el equipo."
        >
          <Select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            disabled={saving}
          >
            <option value="admin">Administrador</option>
            <option value="operator">Operador</option>
            <option value="viewer">Solo lectura</option>
          </Select>
        </Field>

        <p className="flex items-center gap-1.5 text-[11px] text-ink-400">
          <Check className="h-3 w-3" />
          No se comparten tus credenciales.
        </p>
      </div>
    </Modal>
  );
}


function MfaEnrollModal({ onClose, onEnabled }: { onClose: () => void; onEnabled: () => void }) {
  const toast = useToast();
  const { refreshMfa } = useAuth();
  const started = useRef(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const { data: existing } = await supabase.auth.mfa.listFactors();
        for (const factor of existing?.all ?? []) {
          if (factor.status === 'unverified') {
            await supabase.auth.mfa.unenroll({ factorId: factor.id });
          }
        }
        const { data, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: 'INVISIBLE PARTNER OS'
        });
        if (enrollError || !data) throw enrollError ?? new Error('No se pudo iniciar la inscripción.');
        setFactorId(data.id);
        setQr(data.totp.qr_code);
        setSecret(data.totp.secret);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo activar 2FA.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const cancel = async () => {
    if (factorId) {
      await supabase.auth.mfa.unenroll({ factorId });
    }
    onClose();
  };

  const verify = async () => {
    if (!factorId) return;
    setVerifying(true);
    setError(null);
    try {
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: code.trim()
      });
      if (verifyError) throw verifyError;
      await refreshMfa();
      toast.success('2FA activado correctamente');
      onEnabled();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido.');
    } finally {
      setVerifying(false);
    }
  };

  const copySecret = async () => {
    await navigator.clipboard.writeText(secret);
    toast.success('Secreto copiado');
  };

  return (
    <Modal
      open
      onClose={() => { void cancel(); }}
      title="Activar verificación en dos pasos"
      description="Escanea el código con tu app autenticadora y confirma con el código de 6 dígitos."
      footer={
        <>
          <Button variant="ghost" onClick={() => { void cancel(); }}>Cancelar</Button>
          <Button onClick={verify} loading={verifying} disabled={code.length !== 6 || !factorId}>Activar</Button>
        </>
      }
    >
      {loading ? (
        <LoadingBlock label="Generando código QR…" />
      ) : error && !qr ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 rounded-xl bg-ink-50 p-4">
            {qr.startsWith('<svg') ? (
              <div className="h-44 w-44" dangerouslySetInnerHTML={{ __html: qr }} />
            ) : (
              <img src={qr} alt="Código QR para 2FA" className="h-44 w-44 rounded-lg bg-white p-2" />
            )}
            <div className="flex items-center gap-2">
              <code className="max-w-[220px] truncate rounded bg-white px-2 py-1 font-mono text-[11px] text-ink-600">{secret}</code>
              <Button size="sm" variant="ghost" onClick={() => { void copySecret(); }} icon={<Copy className="h-3 w-3" />}>Copiar</Button>
            </div>
          </div>
          <Field label="Código de 6 dígitos" required>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              className="text-center font-mono text-lg tracking-[0.4em]"
            />
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
