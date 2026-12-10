import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Handshake, Plus, Search, Trash2 } from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Select, StatusBadge, Table, Td, Textarea, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { addPartnershipVersion, fetchCreators, fetchPartnerships, safeDelete, savePartnership } from '@/lib/api';
import { centsToInput, formatDate, formatMoney, formatPctFromBps, parseAmountToCents, todayISO } from '@/lib/format';
import type { Creator, Partnership, PartnershipStatus } from '@/types/models';

export function PartnershipsPage() {
  const { workspaceId, canWrite, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | PartnershipStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partnership | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Partnership | null>(null);
  const [deleteReason, setDeleteReason] = useState('Asociación registrada por error');
  const [deleting, setDeleting] = useState(false);

  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });
  const creators = useQuery({ queryKey: ['creators', workspaceId], queryFn: () => fetchCreators(workspaceId) });

  const filtered = useMemo(() => {
    const list = partnerships.data ?? [];
    return list.filter((item) => {
      if (status !== 'all' && item.status !== status) return false;
      if (!search.trim()) return true;
      const needle = search.toLowerCase();
      return `${item.name} ${item.creators?.name ?? ''}`.toLowerCase().includes(needle);
    });
  }, [partnerships.data, status, search]);

  if (partnerships.isLoading) return <LoadingBlock label="Cargando asociaciones…" />;
  if (partnerships.error) return <ErrorBlock message={(partnerships.error as Error).message} onRetry={() => { void partnerships.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Asociaciones"
        description="Acuerdos comerciales con condiciones independientes por creador y producto."
        actions={canWrite && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => { setEditing(null); setModalOpen(true); }}>Nueva asociación</Button>}
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar asociación o creador" className="h-8 w-64 pl-8 text-xs" />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-8 w-40 text-xs">
            <option value="all">Todos los estados</option>
            <option value="draft">Borrador</option>
            <option value="active">Activas</option>
            <option value="paused">Pausadas</option>
            <option value="ended">Finalizadas</option>
          </Select>
          <span className="ml-auto text-xs text-ink-400">{filtered.length} asociaciones</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Handshake className="h-5 w-5" />}
            title="Sin asociaciones"
            description="Una asociación define porcentajes, capital, gastos y reglas de reparto."
            action={canWrite && creators.data && creators.data.length > 0 && (
              <Button size="sm" onClick={() => { setEditing(null); setModalOpen(true); }}>Crear asociación</Button>
            )}
          />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr><Th>Asociación</Th><Th>Creador</Th><Th>Reparto</Th><Th className="text-right">Capital op. / creador</Th><Th>Vigencia</Th><Th>Estado</Th><Th /></tr>
            </thead>
            <tbody>
              {filtered.map((partnership) => (
                <tr key={partnership.id} className="table-row">
                  <Td>
                    <Link to={`/asociaciones/${partnership.id}`} className="font-medium text-ink-800 hover:text-brand-700">{partnership.name}</Link>
                    <p className="text-[11px] text-ink-400">{partnership.currency}</p>
                  </Td>
                  <Td className="text-xs">{partnership.creators?.name ?? '—'}</Td>
                  <Td>
                    <div className="flex items-center gap-1">
                      <Badge tone="brand">{formatPctFromBps(partnership.operator_share_bps, 0)} op.</Badge>
                      <Badge tone="neutral">{formatPctFromBps(partnership.creator_share_bps, 0)} cr.</Badge>
                    </div>
                  </Td>
                  <Td className="text-right text-xs tabular-nums">
                    {formatMoney(partnership.capital_operator_cents, partnership.currency)} / {formatMoney(partnership.capital_creator_cents, partnership.currency)}
                  </Td>
                  <Td className="text-xs text-ink-500">{formatDate(partnership.start_date)}</Td>
                  <Td><StatusBadge status={partnership.status} /></Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link to={`/asociaciones/${partnership.id}`} className="inline-flex rounded p-1.5 text-ink-300 hover:bg-ink-100 hover:text-ink-700">
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                      {isAdmin && (
                        <button onClick={() => setDeleteTarget(partnership)} className="rounded-lg p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600" title="Eliminar o finalizar asociación">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {modalOpen && creators.data && (
        <PartnershipModal
          workspaceId={workspaceId}
          creators={creators.data}
          partnership={editing}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['partnerships'] });
            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Eliminar o finalizar asociación"
        message={(
          <div className="mt-2 space-y-2">
            <p>
              {deleteTarget?.name}. Si tiene ventas, gastos, liquidaciones o historial financiero, se finalizará y conservará la trazabilidad.
              Si no tiene dependencias, se eliminará físicamente.
            </p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / finalizar"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'partnership', deleteTarget.id, deleteReason);
            toast.success(result.message);
            setDeleteTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['partnerships'] });
            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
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

export function PartnershipModal({
  workspaceId, creators, partnership, onClose, onSaved
}: {
  workspaceId: string; creators: Creator[]; partnership: Partnership | null;
  onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(partnership?.name ?? '');
  const [creatorId, setCreatorId] = useState(partnership?.creator_id ?? creators[0]?.id ?? '');
  const [status, setStatus] = useState<PartnershipStatus>(partnership?.status ?? 'active');
  const [currency, setCurrency] = useState(partnership?.currency ?? 'USD');
  const [startDate, setStartDate] = useState(partnership?.start_date ?? todayISO());
  const [endDate, setEndDate] = useState(partnership?.end_date ?? '');
  const [operatorPct, setOperatorPct] = useState(partnership ? partnership.operator_share_bps / 100 : 40);
  const [capitalOperator, setCapitalOperator] = useState(centsToInput(partnership?.capital_operator_cents ?? 0));
  const [capitalCreator, setCapitalCreator] = useState(centsToInput(partnership?.capital_creator_cents ?? 0));
  const [notes, setNotes] = useState(partnership?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const creatorPct = 100 - operatorPct;

  const save = async () => {
    if (!name.trim()) return toast.error('El nombre es obligatorio.');
    if (!creatorId) return toast.error('Selecciona un creador.');
    if (operatorPct < 0 || operatorPct > 100) return toast.error('El porcentaje debe estar entre 0 y 100.');

    setSaving(true);
    try {
      const values = {
        name: name.trim(),
        creator_id: creatorId,
        status,
        currency,
        start_date: startDate,
        end_date: endDate || null,
        capital_operator_cents: parseAmountToCents(capitalOperator),
        capital_creator_cents: parseAmountToCents(capitalCreator),
        notes: notes || null,
        ...(!partnership ? {
          operator_share_bps: Math.round(operatorPct * 100),
          creator_share_bps: Math.round(creatorPct * 100)
        } : {})
      };
      const id = await savePartnership(workspaceId, values, partnership?.id);
      if (!partnership) {
        await addPartnershipVersion({
          partnershipId: id,
          effectiveFrom: startDate,
          operatorBps: Math.round(operatorPct * 100),
          creatorBps: Math.round(creatorPct * 100),
          deductExpenses: true,
          recoverCapital: true,
          notes: `Condiciones iniciales`
        });
      }
      toast.success(partnership ? 'Asociación actualizada' : 'Asociación creada con su versión inicial');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title={partnership ? 'Editar asociación' : 'Nueva asociación'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Guardar</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre del acuerdo" required className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Academia con María" />
        </Field>
        <Field label="Creador" required>
          <Select value={creatorId} onChange={(e) => setCreatorId(e.target.value)}>
            {creators.map((creator) => <option key={creator.id} value={creator.id}>{creator.name}</option>)}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={status} onChange={(e) => setStatus(e.target.value as PartnershipStatus)}>
            <option value="draft">Borrador</option>
            <option value="active">Activa</option>
            <option value="paused">Pausada</option>
            <option value="ended">Finalizada</option>
          </Select>
        </Field>
        <Field label="Moneda del acuerdo">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['USD', 'COP', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Inicio">
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Fin">
          <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="% Operador" hint={partnership ? 'Los porcentajes se cambian con una nueva versión.' : 'El creador recibe el complemento.'}>
          <Input
            type="number" min={0} max={100} step={0.5}
            value={operatorPct} disabled={Boolean(partnership)}
            onChange={(e) => setOperatorPct(Number(e.target.value))}
          />
        </Field>
        <Field label="% Creador">
          <Input value={creatorPct} disabled />
        </Field>
        <Field label={`Capital operador (${currency})`}>
          <Input value={capitalOperator} onChange={(e) => setCapitalOperator(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label={`Capital creador (${currency})`}>
          <Input value={capitalCreator} onChange={(e) => setCapitalCreator(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Notas / responsabilidades" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Quién produce, quién pauta, quién atiende alumnos…" />
        </Field>
      </div>
      <div className="mt-4 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800">
        Reparto: operador {operatorPct}% · creador {creatorPct}% sobre la utilidad distribuible después de gastos deducibles y recuperación de capital.
      </div>
    </Modal>
  );
}
