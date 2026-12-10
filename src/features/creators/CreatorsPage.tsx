import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Phone, Plus, Search, Trash2, UserRound, Users } from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input,
  LoadingBlock, Modal, PageHeader, Select, StatusBadge, Table, Td, Textarea, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { fetchCreators, fetchPartnerships, safeDelete, saveCreator } from '@/lib/api';
import { formatNumber, initials } from '@/lib/format';
import type { Creator, CreatorStatus } from '@/types/models';

interface CreatorForm {
  name: string;
  email: string;
  phone: string;
  country: string;
  tax_id: string;
  instagram: string;
  youtube: string;
  tiktok: string;
  website: string;
  status: CreatorStatus;
  notes: string;
}

const EMPTY: CreatorForm = {
  name: '', email: '', phone: '', country: 'CO', tax_id: '',
  instagram: '', youtube: '', tiktok: '', website: '', status: 'active', notes: ''
};

export function CreatorsPage() {
  const { workspaceId, canWrite, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | CreatorStatus>('all');
  const [editing, setEditing] = useState<Creator | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Creator | null>(null);
  const [deleteReason, setDeleteReason] = useState('Creador registrado por error');
  const [deleting, setDeleting] = useState(false);

  const creators = useQuery({ queryKey: ['creators', workspaceId], queryFn: () => fetchCreators(workspaceId) });
  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });

  const filtered = useMemo(() => {
    const list = creators.data ?? [];
    return list.filter((creator) => {
      if (status !== 'all' && creator.status !== status) return false;
      if (!search.trim()) return true;
      const needle = search.toLowerCase();
      return `${creator.name} ${creator.email ?? ''} ${creator.phone ?? ''}`.toLowerCase().includes(needle);
    });
  }, [creators.data, status, search]);

  if (creators.isLoading) return <LoadingBlock label="Cargando creadores…" />;
  if (creators.error) return <ErrorBlock message={(creators.error as Error).message} onRetry={() => { void creators.refetch(); }} />;

  const openNew = () => { setEditing(null); setModalOpen(true); };
  const openEdit = (creator: Creator) => { setEditing(creator); setModalOpen(true); };

  return (
    <div>
      <PageHeader
        title="Creadores"
        description="Registro central de las personas con quienes operas tus asociaciones."
        actions={canWrite && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={openNew}>Nuevo creador</Button>}
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o correo" className="h-8 w-64 pl-8 text-xs" />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-8 w-40 text-xs">
            <option value="all">Todos</option>
            <option value="active">Activos</option>
            <option value="paused">Pausados</option>
            <option value="ended">Finalizados</option>
          </Select>
          <span className="ml-auto text-xs text-ink-400">{filtered.length} creadores</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="Aún no hay creadores"
            description="Crea la ficha del primer creador para luego configurar una asociación."
            action={canWrite && <Button size="sm" onClick={openNew}>Crear creador</Button>}
          />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr><Th>Creador</Th><Th>Contacto</Th><Th>Asociaciones</Th><Th>Estado</Th><Th /></tr>
            </thead>
            <tbody>
              {filtered.map((creator) => {
                const count = (partnerships.data ?? []).filter((p) => p.creator_id === creator.id).length;
                return (
                  <tr key={creator.id} className="table-row">
                    <Td>
                      <Link to={`/creadores/${creator.id}`} className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-[10px] font-semibold text-brand-700">
                          {initials(creator.name)}
                        </span>
                        <span>
                          <span className="block font-medium text-ink-800">{creator.name}</span>
                          <span className="block text-[11px] text-ink-400">{creator.country ?? '—'}{creator.tax_id ? ` · ${creator.tax_id}` : ''}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td>
                      <span className="flex flex-col gap-0.5 text-xs text-ink-500">
                        {creator.email && <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{creator.email}</span>}
                        {creator.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{creator.phone}</span>}
                      </span>
                    </Td>
                    <Td><Badge tone={count > 0 ? 'brand' : 'neutral'}>{formatNumber(count)}</Badge></Td>
                    <Td><StatusBadge status={creator.status} /></Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-1">
                        {canWrite && <Button size="sm" variant="ghost" onClick={() => openEdit(creator)}>Editar</Button>}
                        {isAdmin && (
                          <button onClick={() => setDeleteTarget(creator)} className="rounded-lg p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600" title="Eliminar o archivar creador">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {modalOpen && (
        <CreatorModal
          workspaceId={workspaceId}
          creator={editing}
          onClose={() => setModalOpen(false)}
          onSaved={(name) => {
            setModalOpen(false);
            toast.success(editing ? 'Creador actualizado' : `Creador "${name}" creado`);
            void queryClient.invalidateQueries({ queryKey: ['creators'] });
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Eliminar o archivar creador"
        message={(
          <div className="mt-2 space-y-2">
            <p>
              {deleteTarget?.name}. Si tiene asociaciones, ventas o historial financiero, se archivará para conservar la trazabilidad.
              Si no tiene dependencias, se eliminará físicamente.
            </p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / archivar"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'creator', deleteTarget.id, deleteReason);
            toast.success(result.message);
            setDeleteTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['creators'] });
            void queryClient.invalidateQueries({ queryKey: ['partnerships'] });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'No se pudo eliminar');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}

function CreatorModal({
  workspaceId, creator, onClose, onSaved
}: { workspaceId: string; creator: Creator | null; onClose: () => void; onSaved: (name: string) => void }) {
  const toast = useToast();
  const [form, setForm] = useState<CreatorForm>(() => creator ? {
    name: creator.name,
    email: creator.email ?? '',
    phone: creator.phone ?? '',
    country: creator.country ?? 'CO',
    tax_id: creator.tax_id ?? '',
    instagram: creator.socials?.instagram ?? '',
    youtube: creator.socials?.youtube ?? '',
    tiktok: creator.socials?.tiktok ?? '',
    website: creator.socials?.website ?? '',
    status: creator.status,
    notes: creator.notes ?? ''
  } : EMPTY);

  const update = <K extends keyof CreatorForm>(key: K, value: CreatorForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const mutation = useMutation({
    mutationFn: () => saveCreator(workspaceId, {
      name: form.name.trim(),
      email: form.email || null,
      phone: form.phone || null,
      country: form.country || null,
      tax_id: form.tax_id || null,
      socials: {
        ...(form.instagram ? { instagram: form.instagram } : {}),
        ...(form.youtube ? { youtube: form.youtube } : {}),
        ...(form.tiktok ? { tiktok: form.tiktok } : {}),
        ...(form.website ? { website: form.website } : {})
      },
      status: form.status,
      notes: form.notes || null
    }, creator?.id),
    onSuccess: () => onSaved(form.name.trim()),
    onError: (err: Error) => toast.error(err.message)
  });

  const submit = () => {
    if (!form.name.trim()) return toast.error('El nombre es obligatorio.');
    mutation.mutate();
  };

  return (
    <Modal
      open onClose={onClose} title={creator ? 'Editar creador' : 'Nuevo creador'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={mutation.isPending}>Guardar</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre completo" required className="sm:col-span-2">
          <Input value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="Nombre del creador" />
        </Field>
        <Field label="Correo"><Input type="email" value={form.email} onChange={(e) => update('email', e.target.value)} /></Field>
        <Field label="Teléfono"><Input value={form.phone} onChange={(e) => update('phone', e.target.value)} /></Field>
        <Field label="País"><Input value={form.country} onChange={(e) => update('country', e.target.value.toUpperCase().slice(0, 2))} placeholder="CO" /></Field>
        <Field label="NIT / Documento"><Input value={form.tax_id} onChange={(e) => update('tax_id', e.target.value)} /></Field>
        <Field label="Instagram"><Input value={form.instagram} onChange={(e) => update('instagram', e.target.value)} placeholder="@usuario" /></Field>
        <Field label="YouTube"><Input value={form.youtube} onChange={(e) => update('youtube', e.target.value)} placeholder="@canal" /></Field>
        <Field label="TikTok"><Input value={form.tiktok} onChange={(e) => update('tiktok', e.target.value)} placeholder="@usuario" /></Field>
        <Field label="Sitio web"><Input value={form.website} onChange={(e) => update('website', e.target.value)} placeholder="https://" /></Field>
        <Field label="Estado">
          <Select value={form.status} onChange={(e) => update('status', e.target.value as CreatorStatus)}>
            <option value="active">Activo</option>
            <option value="paused">Pausado</option>
            <option value="ended">Finalizado</option>
          </Select>
        </Field>
        <Field label="Notas" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(e) => update('notes', e.target.value)} placeholder="Contexto, acuerdos informales, historial…" />
        </Field>
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-ink-400">
        <UserRound className="h-3.5 w-3.5" /> Los documentos y contratos se adjuntan desde Documentos.
      </div>
    </Modal>
  );
}
