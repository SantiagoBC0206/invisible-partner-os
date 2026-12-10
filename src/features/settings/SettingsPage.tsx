import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check, Copy, DatabaseBackup, Download, Eye, EyeOff, FlaskConical, KeyRound,
  Link2, Monitor, Moon, Plus, RefreshCw, ShieldCheck, Sun, Trash2,
  Upload, UserPlus, Users, Sparkles
} from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader, Select,
  Table, Tabs, Td, Th, useToast
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  deleteHotmartConnection, downloadBackup, fetchAiStatus, fetchAudit, fetchHotmartConnections,
  fetchMembers, fetchSecurityEvents, fetchSyncRuns, fetchWorkspace, inviteMember, removeWorkspaceMember,
  restoreBackup, runHotmartSync, saveAiCredential, saveHotmartConnection, saveProfilePreferences,
  seedDemo, updateMemberRole, updateWorkspace
} from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useTheme, type ThemeMode } from '@/lib/theme';
import { cn } from '@/lib/utils';

type SettingsTab = 'general' | 'team' | 'hotmart' | 'ai' | 'security' | 'backups' | 'activity';

const TABS: { value: SettingsTab; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'team', label: 'Equipo' },
  { value: 'hotmart', label: 'Hotmart' },
  { value: 'ai', label: 'Asistente IA' },
  { value: 'security', label: 'Seguridad' },
  { value: 'backups', label: 'Respaldos' },
  { value: 'activity', label: 'Actividad' }
];

export function SettingsPage() {
  const { workspaceId, role, isAdmin } = useWorkspace();
  const { user, refreshMfa } = useAuth();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<SettingsTab>('general');

  const workspace = useQuery({ queryKey: ['workspace', workspaceId], queryFn: () => fetchWorkspace(workspaceId) });
  const members = useQuery({ queryKey: ['members', workspaceId], queryFn: () => fetchMembers(workspaceId) });
  const audit = useQuery({ queryKey: ['audit', workspaceId], queryFn: () => fetchAudit(workspaceId) });
  const security = useQuery({ queryKey: ['security-events', workspaceId], queryFn: () => fetchSecurityEvents(workspaceId) });
  const syncs = useQuery({ queryKey: ['syncs', workspaceId], queryFn: () => fetchSyncRuns(workspaceId) });
  const connections = useQuery({ queryKey: ['hotmart-connections', workspaceId], queryFn: () => fetchHotmartConnections(workspaceId) });
  const aiStatus = useQuery({ queryKey: ['ai-status', workspaceId], queryFn: () => fetchAiStatus(workspaceId) });

  if (workspace.isLoading) return <LoadingBlock />;
  if (workspace.error) return <ErrorBlock message={(workspace.error as Error).message} />;

  return (
    <div>
      <PageHeader title="Configuración" description="Espacio de trabajo, equipo, conexiones, seguridad y respaldos." />
      <div className="mb-4 overflow-x-auto">
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((item) => ({ ...item }))} />
      </div>

      {tab === 'general' && (
        <GeneralSettings
          workspaceId={workspaceId}
          data={workspace.data!}
          isAdmin={isAdmin}
          theme={theme}
          setTheme={setTheme}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
            void queryClient.invalidateQueries({ queryKey: ['memberships'] });
          }}
          onDemo={() => { queryClient.clear(); navigate('/'); }}
        />
      )}
      {tab === 'team' && (
        <TeamSettings
          workspaceId={workspaceId}
          role={role}
          isAdmin={isAdmin}
          currentUserId={user?.id ?? ''}
          members={members.data ?? []}
          onChanged={() => void queryClient.invalidateQueries({ queryKey: ['members', workspaceId] })}
        />
      )}
      {tab === 'hotmart' && (
        <HotmartSettings
          workspaceId={workspaceId}
          connections={connections.data ?? []}
          syncs={syncs.data ?? []}
          isAdmin={isAdmin}
          onChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ['hotmart-connections', workspaceId] });
            void queryClient.invalidateQueries({ queryKey: ['syncs', workspaceId] });
          }}
        />
      )}
      {tab === 'ai' && (
        <AiSettings workspaceId={workspaceId} status={aiStatus.data} isAdmin={isAdmin} onSaved={() => void queryClient.invalidateQueries({ queryKey: ['ai-status', workspaceId] })} />
      )}
      {tab === 'security' && (
        <SecuritySettings
          user={user}
          refreshMfa={refreshMfa}
          events={security.data ?? []}
          onSignOutAll={async () => {
            await supabase.auth.signOut({ scope: 'global' });
            navigate('/login', { replace: true });
          }}
          onSignOutOthers={async () => {
            const { error } = await supabase.auth.signOut({ scope: 'others' });
            if (error) throw error;
          }}
        />
      )}
      {tab === 'backups' && <BackupSettings workspaceId={workspaceId} />}
      {tab === 'activity' && <ActivitySettings audit={audit.data ?? []} security={security.data ?? []} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function GeneralSettings({
  workspaceId, data, isAdmin, theme, setTheme, onSaved, onDemo
}: {
  workspaceId: string; data: NonNullable<Awaited<ReturnType<typeof fetchWorkspace>>>; isAdmin: boolean;
  theme: ThemeMode; setTheme: (theme: ThemeMode) => void; onSaved: () => void; onDemo: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(data.name);
  const [legalName, setLegalName] = useState(data.legal_name ?? '');
  const [taxId, setTaxId] = useState(data.tax_id ?? '');
  const [country, setCountry] = useState(data.country ?? 'CO');
  const [timezone, setTimezone] = useState(data.timezone ?? 'America/Bogota');
  const [locale, setLocale] = useState(data.locale ?? 'es-CO');
  const [baseCurrency, setBaseCurrency] = useState(data.base_currency);
  const [brandColor, setBrandColor] = useState(data.brand_color ?? '#10b981');
  const [logoUrl, setLogoUrl] = useState(data.logo_url ?? '');
  const [documentPrefix, setDocumentPrefix] = useState(data.document_prefix ?? 'IPO');
  const [inApp, setInApp] = useState(data.notification_prefs?.in_app !== false);
  const [email, setEmail] = useState(data.notification_prefs?.email === true);
  const [weekly, setWeekly] = useState(data.notification_prefs?.weekly_digest !== false);
  const [saving, setSaving] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    setName(data.name);
    setLegalName(data.legal_name ?? '');
    setTaxId(data.tax_id ?? '');
    setCountry(data.country ?? 'CO');
    setTimezone(data.timezone ?? 'America/Bogota');
    setLocale(data.locale ?? 'es-CO');
    setBaseCurrency(data.base_currency);
    setBrandColor(data.brand_color ?? '#10b981');
    setLogoUrl(data.logo_url ?? '');
    setDocumentPrefix(data.document_prefix ?? 'IPO');
  }, [data]);

  const save = async () => {
    if (!name.trim()) return toast.error('El nombre comercial es obligatorio.');
    setSaving(true);
    try {
      await updateWorkspace(workspaceId, {
        name: name.trim(),
        legal_name: legalName || null,
        tax_id: taxId || null,
        country,
        timezone,
        locale,
        base_currency: baseCurrency,
        brand_color: brandColor,
        logo_url: logoUrl || null,
        document_prefix: documentPrefix || 'IPO',
        notification_prefs: { in_app: inApp, email, weekly_digest: weekly }
      });
      await saveProfilePreferences({
        theme,
        locale,
        timezone,
        notification_prefs: { in_app: inApp, email }
      });
      toast.success('Configuración guardada');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-3 xl:grid-cols-[1.25fr_0.75fr]">
      <Card title="Datos del negocio" description="Se usan en documentos, reportes y cálculos de consolidación.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre comercial" required className="sm:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} /></Field>
          <Field label="Razón social"><Input value={legalName} onChange={(e) => setLegalName(e.target.value)} disabled={!isAdmin} /></Field>
          <Field label="NIT / identificación fiscal"><Input value={taxId} onChange={(e) => setTaxId(e.target.value)} disabled={!isAdmin} /></Field>
          <Field label="País">
            <Select value={country} onChange={(e) => setCountry(e.target.value)} disabled={!isAdmin}>
              {['CO','MX','US','ES','AR','CL','PE','EC','PA','CR'].map((code) => <option key={code} value={code}>{code}</option>)}
            </Select>
          </Field>
          <Field label="Zona horaria">
            <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={!isAdmin}>
              {['America/Bogota','America/Mexico_City','America/New_York','Europe/Madrid','America/Argentina/Buenos_Aires','America/Santiago','America/Lima','UTC'].map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </Select>
          </Field>
          <Field label="Configuración regional">
            <Select value={locale} onChange={(e) => setLocale(e.target.value)} disabled={!isAdmin}>
              {['es-CO','es-MX','es-ES','en-US'].map((value) => <option key={value} value={value}>{value}</option>)}
            </Select>
          </Field>
          <Field label="Moneda base" hint="Consolida dashboard y reportes.">
            <Select value={baseCurrency} onChange={(e) => setBaseCurrency(e.target.value)} disabled={!isAdmin}>
              {['COP','USD','EUR','MXN'].map((currency) => <option key={currency} value={currency}>{currency}</option>)}
            </Select>
          </Field>
          <Field label="Prefijo de documentos"><Input value={documentPrefix} onChange={(e) => setDocumentPrefix(e.target.value.toUpperCase())} disabled={!isAdmin} maxLength={8} /></Field>
          <Field label="Logo (URL)" hint="Opcional. Se muestra en documentos."><Input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} disabled={!isAdmin} placeholder="https://…" /></Field>
          <Field label="Color de marca"><Input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} disabled={!isAdmin} className="h-10 p-1" /></Field>
          <div className="flex items-end sm:col-span-2">
            {isAdmin && <Button onClick={save} loading={saving}>Guardar cambios</Button>}
          </div>
        </div>
      </Card>

      <div className="space-y-3">
        <Card title="Apariencia" description="Se guarda en este dispositivo y en tu perfil.">
          <div className="grid grid-cols-3 gap-2">
            {([
              ['light', 'Claro', Sun],
              ['dark', 'Oscuro', Moon],
              ['system', 'Sistema', Monitor]
            ] as [ThemeMode, string, typeof Sun][]).map(([value, label, Icon]) => (
              <button key={value} onClick={() => {
                setTheme(value);
                void saveProfilePreferences({ theme: value }).catch(() => {
                  // La preferencia local sigue funcionando aunque falle el guardado remoto.
                });
              }} className={cn(
                'flex flex-col items-center gap-2 rounded-xl border p-3 text-xs transition',
                theme === value ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-ink-200 text-ink-500 hover:border-ink-300'
              )}>
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Notificaciones" description="Preferencias del espacio de trabajo.">
          <div className="space-y-2.5 text-xs text-ink-600">
            <Toggle label="Alertas dentro de la aplicación" checked={inApp} onChange={setInApp} />
            <Toggle label="Resumen semanal por correo" checked={weekly} onChange={setWeekly} />
            <Toggle label="Avisos por correo" checked={email} onChange={setEmail} />
          </div>
        </Card>

        <Card title="Datos de demostración" description="Negocio completo de ejemplo">
          <p className="text-[11px] leading-relaxed text-ink-500">2 creadores, 2 asociaciones, 4 productos, 60 ventas, gastos y un pago histórico de demostración. Solo en un espacio vacío.</p>
          <Button className="mt-3" size="sm" variant="outline" icon={<FlaskConical className="h-3.5 w-3.5" />} onClick={() => setDemoOpen(true)} disabled={!isAdmin}>
            Cargar demostración
          </Button>
        </Card>
      </div>

      <ConfirmDialog
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        title="Cargar datos de demostración"
        message="Se crearán creadores, asociaciones, productos, ventas, gastos y un pago histórico de demostración. Solo se permite si el espacio está vacío. ¿Continuar?"
        confirmLabel="Cargar demostración"
        loading={seeding}
        onConfirm={async () => {
          setSeeding(true);
          try {
            const result = await seedDemo(workspaceId);
            toast.success(`Demostración cargada: ${result.sales} ventas y ${result.creators} creadores`);
            setDemoOpen(false);
            onDemo();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo cargar la demostración');
          } finally {
            setSeeding(false);
          }
        }}
      />
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span>{label}</span>
      <button
        type="button" onClick={() => onChange(!checked)}
        className={cn('relative h-5 w-9 rounded-full transition', checked ? 'bg-brand-500' : 'bg-ink-200')}
        aria-pressed={checked}
      >
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

/* -------------------------------------------------------------------------- */
function TeamSettings({
  workspaceId, role, isAdmin, currentUserId, members, onChanged
}: {
  workspaceId: string; role: string; isAdmin: boolean; currentUserId: string;
  members: Awaited<ReturnType<typeof fetchMembers>>; onChanged: () => void;
}) {
  const toast = useToast();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <Card
        title="Miembros del espacio"
        description={`Tu rol: ${role}. Los propietarios y administradores gestionan accesos.`}
        actions={isAdmin && <Button size="sm" variant="outline" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => setInviteOpen(true)}>Invitar</Button>}
        bodyClassName="p-0"
      >
        <Table>
          <thead className="bg-ink-50/70"><tr><Th>Miembro</Th><Th>Rol</Th><Th>Desde</Th><Th /></tr></thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.user_id} className="table-row">
                <Td>
                  <p className="text-xs font-medium text-ink-800">{member.profile?.full_name ?? member.profile?.email ?? member.user_id.slice(0, 8)}</p>
                  <p className="text-[11px] text-ink-400">{member.profile?.email ?? ''}{member.user_id === currentUserId ? ' · tú' : ''}</p>
                </Td>
                <Td>
                  {isAdmin && member.user_id !== currentUserId ? (
                    <Select
                      value={member.role}
                      className="h-8 w-40 text-xs"
                      disabled={changing === member.user_id}
                      onChange={async (event) => {
                        setChanging(member.user_id);
                        try {
                          await updateMemberRole(workspaceId, member.user_id, event.target.value);
                          toast.success('Rol actualizado');
                          onChanged();
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'No se pudo cambiar el rol');
                        } finally {
                          setChanging(null);
                        }
                      }}
                    >
                      <option value="owner">Propietario</option>
                      <option value="admin">Administrador</option>
                      <option value="operator">Operador</option>
                      <option value="viewer">Solo lectura</option>
                    </Select>
                  ) : (
                    <Badge tone={member.role === 'owner' ? 'brand' : 'neutral'}>
                      {({ owner: 'Propietario', admin: 'Administrador', operator: 'Operador', viewer: 'Solo lectura' } as Record<string, string>)[member.role] ?? member.role}
                    </Badge>
                  )}
                </Td>
                <Td className="text-xs text-ink-500">{formatDateTime(member.created_at)}</Td>
                <Td className="text-right">
                  {isAdmin && member.user_id !== currentUserId && (
                    <button onClick={() => setRemoveTarget(member.user_id)} className="rounded-lg p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600" title="Retirar miembro">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="flex items-start gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3 text-[11px] text-ink-500">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
        El registro público está deshabilitado. Las nuevas cuentas solo entran mediante invitación y el rol se aplica al unirse.
      </div>

      {inviteOpen && <InviteModal workspaceId={workspaceId} onClose={() => setInviteOpen(false)} onInvited={() => { setInviteOpen(false); onChanged(); }} />}
      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Retirar miembro"
        message="La persona perderá acceso a este espacio de inmediato. Su cuenta de Vento/Supabase no se elimina, solo la membresía. ¿Continuar?"
        confirmLabel="Retirar acceso"
        onConfirm={async () => {
          if (!removeTarget) return;
          try {
            await removeWorkspaceMember(workspaceId, removeTarget);
            toast.success('Miembro retirado');
            setRemoveTarget(null);
            onChanged();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo retirar');
          }
        }}
      />
    </div>
  );
}

function InviteModal({ workspaceId, onClose, onInvited }: { workspaceId: string; onClose: () => void; onInvited: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('operator');
  const [saving, setSaving] = useState(false);
  return (
    <Modal open onClose={onClose} title="Invitar miembro" description="Si la cuenta no existe, se envía un enlace de registro privado."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} icon={<Users className="h-4 w-4" />} onClick={async () => {
        if (!email.trim()) return toast.error('Escribe el correo.');
        setSaving(true);
        try {
          const result = await inviteMember(workspaceId, email.trim(), role);
          toast.success(result.invited ? 'Invitación enviada' : 'Miembro agregado al espacio');
          onInvited();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo invitar'); } finally { setSaving(false); }
      }}>Invitar</Button></>}>
      <div className="space-y-3">
        <Field label="Correo" required><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@email.com" /></Field>
        <Field label="Rol" hint="Operador registra movimientos; administrador también gestiona el equipo.">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="admin">Administrador</option>
            <option value="operator">Operador</option>
            <option value="viewer">Solo lectura</option>
          </Select>
        </Field>
        <p className="flex items-center gap-1.5 text-[11px] text-ink-400"><Check className="h-3 w-3" /> No se comparten tus credenciales.</p>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function HotmartSettings({
  workspaceId, connections, syncs, isAdmin, onChanged
}: {
  workspaceId: string; connections: Awaited<ReturnType<typeof fetchHotmartConnections>>;
  syncs: Awaited<ReturnType<typeof fetchSyncRuns>>; isAdmin: boolean; onChanged: () => void;
}) {
  const toast = useToast();
  const [connectionModal, setConnectionModal] = useState(false);
  const [syncConnection, setSyncConnection] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const copy = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copiado`);
  };

  return (
    <div className="space-y-3">
      <Card
        title="Cuentas de Hotmart"
        description="Cada conexión guarda sus credenciales cifradas y solo puede leer las ventas de este espacio."
        actions={isAdmin && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setConnectionModal(true)}>Conectar cuenta</Button>}
      >
        {!connections.length ? (
          <div className="rounded-xl border border-dashed border-ink-200 p-6 text-center">
            <KeyRound className="mx-auto h-5 w-5 text-ink-300" />
            <p className="mt-2 text-sm font-medium text-ink-700">Sin cuentas conectadas</p>
            <p className="mt-1 text-xs text-ink-400">Conecta tu cuenta de Hotmart para recibir ventas por webhook y sincronizar el historial.</p>
            {isAdmin && <Button size="sm" className="mt-3" onClick={() => setConnectionModal(true)}>Conectar Hotmart</Button>}
          </div>
        ) : (
          <div className="space-y-2">
            {connections.map((connection) => {
              const webhook = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/hotmart-webhook?connection=${connection.id}`;
              return (
                <div key={connection.id} className="rounded-xl border border-ink-200 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-2 text-sm font-semibold text-ink-800">{connection.label}<Badge tone={connection.status === 'connected' ? 'success' : 'danger'}>{connection.status === 'connected' ? 'Conectada' : 'Con error'}</Badge></p>
                      <p className="mt-0.5 font-mono text-[10px] text-ink-400">Client ID {connection.client_id_masked}</p>
                      {connection.last_sync_at && <p className="text-[10px] text-ink-400">Última sincronización: {formatDateTime(connection.last_sync_at)}</p>}
                      {connection.last_error && <p className="mt-1 text-[10px] text-red-600">{connection.last_error}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="outline" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setSyncConnection(connection.id)}>Sincronizar</Button>
                      <Button size="sm" variant="outline" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(webhook, 'Webhook')}>Webhook</Button>
                      {isAdmin && <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(connection.id)}>Desconectar</Button>}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-ink-50 px-2.5 py-1.5">
                    <Link2 className="h-3 w-3 shrink-0 text-ink-400" />
                    <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-ink-500">{webhook}</code>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Historial de sincronizaciones" description="Eventos, importaciones y errores recientes." bodyClassName="p-0">
        {!syncs.length ? (
          <p className="px-5 py-6 text-xs text-ink-400">Aún no hay sincronizaciones registradas.</p>
        ) : (
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Inicio</Th><Th>Estado</Th><Th className="text-right">Vistas</Th><Th className="text-right">Importadas</Th><Th className="text-right">Fallidas</Th><Th>Error</Th></tr></thead>
            <tbody>
              {syncs.slice(0, 12).map((run) => (
                <tr key={run.id} className="table-row">
                  <Td className="text-xs text-ink-500">{formatDateTime(run.started_at)}</Td>
                  <Td><Badge tone={run.status === 'success' ? 'success' : run.status === 'failed' ? 'danger' : 'warning'}>{run.status}</Badge></Td>
                  <Td className="text-right text-xs tabular-nums">{formatNumber(run.items_seen)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatNumber(run.items_imported)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatNumber(run.items_failed)}</Td>
                  <Td className="max-w-[320px] truncate text-[11px] text-red-600">{run.error ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="flex items-start gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-3 text-[11px] text-ink-500">
        <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
        Las credenciales se cifran con AES/PGP en el servidor. Nunca se muestran de nuevo en el navegador. El webhook debe enviar el header <code className="kbd">X-HOTMART-HOTTOK</code> con el token de esa conexión.
      </div>

      {connectionModal && <ConnectionModal workspaceId={workspaceId} onClose={() => setConnectionModal(false)} onSaved={() => { setConnectionModal(false); onChanged(); }} />}
      {syncConnection && <SyncModal workspaceId={workspaceId} connectionId={syncConnection} onClose={() => setSyncConnection(null)} onSynced={() => { setSyncConnection(null); onChanged(); }} />}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Desconectar cuenta Hotmart"
        message="Se eliminarán las credenciales cifradas de esta conexión. Las ventas y eventos históricos se conservan. ¿Continuar?"
        confirmLabel="Desconectar"
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteHotmartConnection(deleteTarget);
            toast.success('Conexión eliminada');
            setDeleteTarget(null);
            onChanged();
          } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo desconectar'); }
        }}
      />
    </div>
  );
}

function ConnectionModal({ workspaceId, onClose, onSaved }: { workspaceId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [label, setLabel] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [webhookToken, setWebhookToken] = useState(() => crypto.randomUUID().replace(/-/g, ''));
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; token: string } | null>(null);
  const webhookUrl = saved
    ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/hotmart-webhook?connection=${saved.id}`
    : '';

  if (saved) {
    return (
      <Modal open onClose={onSaved} title="Cuenta conectada" size="lg"
        description="Guarda estos datos en Hotmart. El token no se volverá a mostrar."
        footer={<Button onClick={onSaved}>Listo, ya los guardé</Button>}>
        <div className="space-y-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            La conexión quedó guardada con cifrado en el servidor.
          </div>
          <Field label="URL del webhook" hint="Pégala en Hotmart como URL de notificación.">
            <div className="flex gap-2">
              <Input readOnly value={webhookUrl} className="font-mono text-[11px]" />
              <Button size="sm" variant="outline" icon={<Copy className="h-3.5 w-3.5" />}
                onClick={async () => { await navigator.clipboard.writeText(webhookUrl); toast.success('URL copiada'); }}>
                Copiar
              </Button>
            </div>
          </Field>
          <Field label="Token X-HOTMART-HOTTOK" hint="Configúralo como header en el webhook de Hotmart.">
            <div className="flex gap-2">
              <Input readOnly value={saved.token} className="font-mono text-[11px]" />
              <Button size="sm" variant="outline" icon={<Copy className="h-3.5 w-3.5" />}
                onClick={async () => { await navigator.clipboard.writeText(saved.token); toast.success('Token copiado'); }}>
                Copiar
              </Button>
            </div>
          </Field>
          <p className="text-[11px] text-ink-500">
            Hotmart enviará cada compra a esta URL. Las ventas se relacionan por el ID de producto de Hotmart y las desconocidas quedan en revisión.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Conectar cuenta Hotmart" size="lg"
      description="Crea una credencial OAuth en Hotmart y pega aquí los datos. Se guardan cifrados."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={async () => {
        if (!label.trim() || !clientId.trim() || !clientSecret.trim() || !webhookToken.trim()) return toast.error('Completa todos los campos.');
        setSaving(true);
        try {
          const id = await saveHotmartConnection({ workspaceId, label, clientId, clientSecret, webhookToken });
          setSaved({ id, token: webhookToken });
          toast.success('Cuenta conectada');
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo conectar'); } finally { setSaving(false); }
      }}>Guardar conexión</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre de la cuenta" required className="sm:col-span-2"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Hotmart principal" /></Field>
        <Field label="Client ID" required className="sm:col-span-2"><Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Identificador OAuth" /></Field>
        <Field label="Client Secret" required className="sm:col-span-2">
          <div className="relative">
            <Input type={showSecret ? 'text' : 'password'} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} className="pr-10" />
            <button type="button" onClick={() => setShowSecret((v) => !v)} className="absolute right-2 top-2 rounded p-1 text-ink-400 hover:text-ink-700">
              {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>
        <Field label="Token del webhook" required className="sm:col-span-2" hint="Cópialo y configúralo en Hotmart como header X-HOTMART-HOTTOK. No se podrá ver de nuevo.">
          <div className="flex gap-2">
            <Input value={webhookToken} onChange={(e) => setWebhookToken(e.target.value)} className="font-mono text-xs" />
            <Button size="sm" variant="outline" onClick={() => { setWebhookToken(crypto.randomUUID().replace(/-/g, '')); }}>Generar</Button>
            <Button size="sm" variant="outline" icon={<Copy className="h-3.5 w-3.5" />} onClick={async () => { await navigator.clipboard.writeText(webhookToken); toast.success('Token copiado'); }}>Copiar</Button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function SyncModal({ workspaceId, connectionId, onClose, onSynced }: { workspaceId: string; connectionId: string; onClose: () => void; onSynced: () => void }) {
  const toast = useToast();
  const today = new Date();
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  const [from, setFrom] = useState(first.toISOString().slice(0, 10));
  const [to, setTo] = useState(today.toISOString().slice(0, 10));
  const [loading, setLoading] = useState(false);
  return (
    <Modal open onClose={onClose} title="Sincronizar ventas de Hotmart" description="Se importarán ventas del periodo. Las transacciones duplicadas se omiten por identificador externo."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={loading} icon={<RefreshCw className="h-4 w-4" />} onClick={async () => {
        setLoading(true);
        try {
          const result = await runHotmartSync(workspaceId, from, to, connectionId);
          toast.success(`Sincronización: ${result.imported} importadas, ${result.skipped} omitidas`);
          onSynced();
        } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo sincronizar'); } finally { setLoading(false); }
      }}>Sincronizar</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Desde"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Hasta"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
function AiSettings({
  workspaceId, status, isAdmin, onSaved
}: {
  workspaceId: string; status: Awaited<ReturnType<typeof fetchAiStatus>> | undefined;
  isAdmin: boolean; onSaved: () => void;
}) {
  const toast = useToast();
  const [provider, setProvider] = useState(status?.provider || 'openai');
  const [endpoint, setEndpoint] = useState(status?.endpoint || 'https://api.openai.com/v1');
  const [model, setModel] = useState(status?.model || 'gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (status) {
      setProvider(status.provider || 'openai');
      setEndpoint(status.endpoint || 'https://api.openai.com/v1');
      setModel(status.model || 'gpt-4o-mini');
    }
  }, [status]);

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card title="Motor del asistente" description="El asistente funciona con un motor integrado de consultas y acciones. Opcionalmente puedes conectar un modelo de lenguaje.">
        <div className="flex items-start gap-3 rounded-xl bg-ink-50 p-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 text-brand-700"><Sparkles className="h-4 w-4" /></span>
          <div>
            <p className="text-xs font-semibold text-ink-800">{status?.configured ? 'Modelo de lenguaje conectado' : 'Motor integrado activo'}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-500">
              {status?.configured
                ? `${status.provider} · ${status.model}. Las acciones financieras siguen requiriendo confirmación.`
                : 'Puede consultar ventas, saldos, cartera y obligaciones, y preparar operaciones para que las confirmes. No necesita clave para funcionar.'}
            </p>
          </div>
        </div>
        <div className="mt-4 space-y-3">
          <Field label="Proveedor">
            <Select value={provider} onChange={(e) => setProvider(e.target.value)} disabled={!isAdmin}>
              <option value="openai">OpenAI / compatible</option>
              <option value="openrouter">OpenRouter</option>
              <option value="custom">Otro compatible</option>
            </Select>
          </Field>
          <Field label="Endpoint API"><Input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} disabled={!isAdmin} placeholder="https://api.openai.com/v1" /></Field>
          <Field label="Modelo"><Input value={model} onChange={(e) => setModel(e.target.value)} disabled={!isAdmin} placeholder="gpt-4o-mini" /></Field>
          <Field label="API key" hint={status?.configured ? 'Déjala vacía para conservar la clave actual.' : 'Se guarda cifrada en el servidor.'}>
            <div className="relative">
              <Input type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => setApiKey(e.target.value)} disabled={!isAdmin} placeholder={status?.configured ? '••••••••••••' : 'sk-…'} className="pr-10" />
              <button type="button" onClick={() => setShowKey((v) => !v)} className="absolute right-2 top-2 rounded p-1 text-ink-400 hover:text-ink-700">
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          {isAdmin && (
            <Button loading={saving} onClick={async () => {
              if (!apiKey.trim() && !status?.configured) return toast.error('Escribe la API key.');
              if (!apiKey.trim()) return toast.success('No hay cambios de clave para guardar.');
              setSaving(true);
              try {
                await saveAiCredential({ workspaceId, provider, endpoint, model, apiKey });
                setApiKey('');
                toast.success('Credencial de IA guardada cifrada');
                onSaved();
              } catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo guardar'); } finally { setSaving(false); }
            }}>Guardar configuración</Button>
          )}
        </div>
      </Card>

      <Card title="Qué puede hacer" description="Capacidades del asistente con tus permisos">
        <ul className="space-y-2 text-xs leading-relaxed text-ink-600">
          {[
            'Consultar ventas, ingresos, gastos, utilidad y saldos.',
            'Comparar periodos y explicar indicadores.',
            'Consultar cartera, posiciones y rendimiento.',
            'Preparar ventas, gastos, ingresos y operaciones de cartera.',
            'Clasificar ventas pendientes y crear documentos.',
            'Preparar pagos; nunca paga sin confirmación explícita.',
            'Responder con datos del espacio actual, respetando RLS y roles.'
          ].map((item) => <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />{item}</li>)}
        </ul>
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-[11px] text-amber-800">
          El asistente no ejecuta compras reales de acciones, no transfiere dinero y no recibe credenciales de Hotmart.
        </div>
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function SecuritySettings({
  user, refreshMfa, events, onSignOutAll, onSignOutOthers
}: {
  user: { email?: string | null; last_sign_in_at?: string | null } | null;
  refreshMfa: () => Promise<void>; events: Awaited<ReturnType<typeof fetchSecurityEvents>>;
  onSignOutAll: () => Promise<void>;
  onSignOutOthers: () => Promise<void>;
}) {
  const toast = useToast();
  const [mfaOpen, setMfaOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signOutOthersOpen, setSignOutOthersOpen] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const mfaFactors = useQuery({
    queryKey: ['mfa-factors', user?.email],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data;
    }
  });
  const verified = mfaFactors.data?.totp?.find((factor) => factor.status === 'verified') ?? null;

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card title="Verificación en dos pasos" description="TOTP con aplicación autenticadora">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
            <div>
              <p className="text-xs font-medium text-ink-800">{verified ? '2FA activo' : '2FA no configurado'}</p>
              <p className="mt-1 max-w-md text-[11px] leading-relaxed text-ink-500">
                {verified ? 'Tu cuenta exige un código AAL2 para acceder a los datos del espacio.' : 'Protege el acceso a información financiera con Google Authenticator, Authy o 1Password.'}
              </p>
            </div>
          </div>
          {verified ? <Button size="sm" variant="outline" onClick={() => setDisableOpen(true)}>Desactivar</Button> : <Button size="sm" variant="outline" onClick={() => setMfaOpen(true)}>Activar 2FA</Button>}
        </div>
      </Card>

      <Card title="Sesiones" description="Control de la sesión actual">
        <div className="space-y-2 text-xs text-ink-600">
          <p><span className="text-ink-400">Cuenta:</span> {user?.email ?? '—'}</p>
          <p><span className="text-ink-400">Último acceso:</span> {user?.last_sign_in_at ? formatDateTime(user.last_sign_in_at) : '—'}</p>
          <p><span className="text-ink-400">Protección:</span> {verified ? 'AAL2 · 2FA' : 'AAL1 · contraseña'}</p>
          <p><span className="text-ink-400">Dispositivo actual:</span> {currentDeviceLabel()}</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setSignOutOthersOpen(true)}>Cerrar las demás sesiones</Button>
          <Button size="sm" variant="outline" onClick={() => setSignOutOpen(true)}>Cerrar todas las sesiones</Button>
        </div>
      </Card>

      <Card className="xl:col-span-2" title="Eventos de seguridad" description="Accesos, invitaciones y cambios sensibles" bodyClassName="p-0">
        {!events.length ? <p className="px-5 py-6 text-xs text-ink-400">Sin eventos registrados.</p> : (
          <Table>
            <thead className="bg-ink-50/70"><tr><Th>Fecha</Th><Th>Evento</Th><Th>Severidad</Th><Th>Detalle</Th></tr></thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="table-row">
                  <Td className="text-xs text-ink-500">{formatDateTime(event.created_at)}</Td>
                  <Td className="font-mono text-[11px] text-ink-700">{event.event}</Td>
                  <Td><Badge tone={event.severity === 'error' ? 'danger' : event.severity === 'warning' ? 'warning' : 'neutral'}>{event.severity}</Badge></Td>
                  <Td className="max-w-[420px] truncate text-[11px] text-ink-400">{JSON.stringify(event.details)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {mfaOpen && <MfaEnrollModal onClose={() => setMfaOpen(false)} onEnabled={() => { setMfaOpen(false); void mfaFactors.refetch(); void refreshMfa(); }} />}
      <ConfirmDialog
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="Desactivar verificación en dos pasos"
        message="La cuenta quedará protegida solo con contraseña. Podrás volver a activar 2FA cuando quieras."
        confirmLabel="Desactivar"
        loading={disabling}
        onConfirm={async () => {
          if (!verified) return;
          setDisabling(true);
          try {
            const { error } = await supabase.auth.mfa.unenroll({ factorId: verified.id });
            if (error) throw error;
            await refreshMfa();
            void mfaFactors.refetch();
            setDisableOpen(false);
            toast.success('2FA desactivado');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo desactivar 2FA');
          } finally { setDisabling(false); }
        }}
      />
      <ConfirmDialog
        open={signOutOthersOpen}
        onClose={() => setSignOutOthersOpen(false)}
        title="Cerrar las demás sesiones"
        message="Se cerrará la sesión en los otros dispositivos, pero este dispositivo permanecerá conectado."
        confirmLabel="Cerrar las demás"
        loading={signingOutOthers}
        onConfirm={async () => {
          setSigningOutOthers(true);
          try {
            await onSignOutOthers();
            setSignOutOthersOpen(false);
            toast.success('Las demás sesiones se cerraron');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudieron cerrar las demás sesiones');
          } finally {
            setSigningOutOthers(false);
          }
        }}
      />
      <ConfirmDialog
        open={signOutOpen}
        onClose={() => setSignOutOpen(false)}
        title="Cerrar todas las sesiones"
        message="Se cerrará la sesión en todos los dispositivos. Tendrás que iniciar sesión de nuevo."
        confirmLabel="Cerrar sesiones"
        onConfirm={() => { void onSignOutAll(); }}
      />
    </div>
  );
}

function currentDeviceLabel() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Microsoft Edge'
    : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\//.test(ua) ? 'Chrome'
        : /Safari\//.test(ua) ? 'Safari'
          : 'Navegador';
  const platform = /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Windows/.test(ua) ? 'Windows'
        : /Mac OS X/.test(ua) ? 'macOS'
          : /Linux/.test(ua) ? 'Linux'
            : 'dispositivo';
  return `${browser} · ${platform}`;
}

/* -------------------------------------------------------------------------- */
function BackupSettings({ workspaceId }: { workspaceId: string }) {
  const toast = useToast();
  const [backingUp, setBackingUp] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [result, setResult] = useState<{ workspace_id: string; restored: Record<string, number>; warnings: string[] } | null>(null);

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card title="Exportar respaldo" description="JSON completo del espacio de trabajo">
        <div className="flex items-start gap-2.5">
          <DatabaseBackup className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <p className="text-[11px] leading-relaxed text-ink-500">
            Incluye creadores, asociaciones, productos, ventas, finanzas, cartera, pagos, documentos y auditoría.
            El agente Windows puede cifrarlo con AES-256-GCM y programar retención.
          </p>
        </div>
        <Button className="mt-3" size="sm" variant="outline" icon={<Download className="h-3.5 w-3.5" />} loading={backingUp} onClick={async () => {
          setBackingUp(true);
          try { await downloadBackup(workspaceId); toast.success('Respaldo descargado'); }
          catch (err) { toast.error(err instanceof Error ? err.message : 'No se pudo exportar'); }
          finally { setBackingUp(false); }
        }}>Descargar respaldo</Button>
        <div className="mt-3 rounded-xl bg-ink-50 p-3 text-[11px] leading-relaxed text-ink-500">
          <p className="font-medium text-ink-700">Política sugerida</p>
          <p>Local diario · 14 días. Nube diaria · 14 días. Semanal · 8 semanas. Mensual · 12 meses.</p>
        </div>
      </Card>

      <Card title="Restaurar respaldo" description="Crea un espacio nuevo con los datos del archivo">
        <div className="flex items-start gap-2.5">
          <Upload className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <p className="text-[11px] leading-relaxed text-ink-500">
            La restauración no sobrescribe el espacio actual: crea uno nuevo para que puedas verificar los datos
            antes de usarlo. Requiere un respaldo generado por Invisible Partner OS.
          </p>
        </div>
        <label className="mt-3 flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-ink-300 bg-ink-50 px-4 py-5 text-xs text-ink-500 hover:border-brand-400 hover:text-brand-700">
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { setRestoreFile(e.target.files?.[0] ?? null); setResult(null); }} />
          {restoreFile ? restoreFile.name : 'Seleccionar archivo JSON'}
        </label>
        <Button className="mt-3" size="sm" variant="outline" disabled={!restoreFile} onClick={() => setRestoreOpen(true)}>Restaurar en espacio nuevo</Button>
        {result && (
          <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-[11px] text-emerald-800">
            <p className="font-semibold">Restauración completada</p>
            <p className="mt-1">Espacio creado: <code className="kbd">{result.workspace_id.slice(0, 8)}</code></p>
            <p className="mt-1">{Object.entries(result.restored).map(([table, count]) => `${table}: ${count}`).join(' · ')}</p>
            {result.warnings.length > 0 && <p className="mt-1 text-amber-700">{result.warnings.join(' · ')}</p>}
            <Button className="mt-2" size="sm" variant="ghost" onClick={() => window.location.reload()}>Recargar espacios</Button>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Restaurar respaldo"
        message={`Se creará un espacio nuevo con los datos de "${restoreFile?.name ?? ''}". No se modificará el espacio actual. ¿Continuar?`}
        confirmLabel="Restaurar"
        loading={restoring}
        onConfirm={async () => {
          if (!restoreFile) return;
          setRestoring(true);
          try {
            const response = await restoreBackup(restoreFile);
            setResult(response);
            setRestoreOpen(false);
            toast.success('Respaldo restaurado en un espacio nuevo');
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo restaurar');
          } finally { setRestoring(false); }
        }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function ActivitySettings({
  audit, security
}: {
  audit: Awaited<ReturnType<typeof fetchAudit>>;
  security: Awaited<ReturnType<typeof fetchSecurityEvents>>;
}) {
  const [kind, setKind] = useState<'audit' | 'security'>('audit');
  return (
    <Card title="Registro de actividad" description="Historial auditable de cambios y eventos" bodyClassName="p-0"
      actions={<Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-8 w-40 text-xs"><option value="audit">Cambios</option><option value="security">Seguridad</option></Select>}>
      {kind === 'audit' ? (
        <Table>
          <thead className="bg-ink-50/70"><tr><Th>Fecha</Th><Th>Acción</Th><Th>Entidad</Th><Th>Actor</Th></tr></thead>
          <tbody>
            {audit.map((entry) => (
              <tr key={entry.id} className="table-row">
                <Td className="whitespace-nowrap text-xs text-ink-500">{formatDateTime(entry.created_at)}</Td>
                <Td><Badge tone="neutral">{entry.action}</Badge></Td>
                <Td className="text-xs">{entry.entity_type}<span className="ml-1 font-mono text-[10px] text-ink-400">{entry.entity_id?.slice(0, 8)}</span></Td>
                <Td className="font-mono text-[10px] text-ink-400">{entry.actor_id?.slice(0, 8) ?? 'sistema'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <Table>
          <thead className="bg-ink-50/70"><tr><Th>Fecha</Th><Th>Evento</Th><Th>Severidad</Th><Th>Detalle</Th></tr></thead>
          <tbody>
            {security.map((event) => (
              <tr key={event.id} className="table-row">
                <Td className="text-xs text-ink-500">{formatDateTime(event.created_at)}</Td>
                <Td className="font-mono text-[11px]">{event.event}</Td>
                <Td><Badge tone="neutral">{event.severity}</Badge></Td>
                <Td className="max-w-[420px] truncate text-[11px] text-ink-400">{JSON.stringify(event.details)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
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
          if (factor.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'INVISIBLE PARTNER OS' });
        if (enrollError || !data) throw enrollError ?? new Error('No se pudo iniciar la inscripción.');
        setFactorId(data.id);
        setQr(data.totp.qr_code);
        setSecret(data.totp.secret);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo activar 2FA.');
      } finally { setLoading(false); }
    })();
  }, []);

  const cancel = async () => {
    if (factorId) await supabase.auth.mfa.unenroll({ factorId });
    onClose();
  };

  return (
    <Modal open onClose={() => { void cancel(); }} title="Activar verificación en dos pasos" description="Escanea el código con tu app autenticadora y confirma con el código de 6 dígitos."
      footer={<><Button variant="ghost" onClick={() => { void cancel(); }}>Cancelar</Button><Button loading={verifying} disabled={code.length !== 6 || !factorId} onClick={async () => {
        if (!factorId) return;
        setVerifying(true);
        setError(null);
        try {
          const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
          if (verifyError) throw verifyError;
          await refreshMfa();
          toast.success('2FA activado correctamente');
          onEnabled();
        } catch (err) { setError(err instanceof Error ? err.message : 'Código inválido.'); } finally { setVerifying(false); }
      }}>Activar</Button></>}>
      {loading ? <LoadingBlock label="Generando código QR…" /> : error && !qr ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 rounded-xl bg-ink-50 p-4">
            {qr.startsWith('<svg') ? <div className="h-44 w-44 bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} /> : <img src={qr} alt="Código QR para 2FA" className="h-44 w-44 rounded-lg bg-white p-2" />}
            <div className="flex items-center gap-2">
              <code className="max-w-[220px] truncate rounded bg-surface px-2 py-1 font-mono text-[11px] text-ink-600">{secret}</code>
              <Button size="sm" variant="ghost" icon={<Copy className="h-3 w-3" />} onClick={async () => { await navigator.clipboard.writeText(secret); toast.success('Secreto copiado'); }}>Copiar</Button>
            </div>
          </div>
          <Field label="Código de 6 dígitos" required>
            <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className="text-center font-mono text-lg tracking-[0.4em]" />
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
