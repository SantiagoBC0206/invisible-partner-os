import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Search, Trash2 } from 'lucide-react';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, Input, LoadingBlock, Modal, PageHeader,
  Select, StatusBadge, Table, Td, Th, useToast
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { fetchPartnerships, fetchProducts, safeDelete, saveProduct } from '@/lib/api';
import { centsToInput, formatMoney, formatPctFromBps, parseAmountToCents } from '@/lib/format';
import type { Partnership, Product, ProductKind, ProductStatus } from '@/types/models';

const KIND_LABEL: Record<ProductKind, string> = {
  course: 'Curso', ebook: 'Ebook', mentorship: 'Mentoría', membership: 'Membresía', other: 'Otro'
};

export function ProductsPage() {
  const { workspaceId, canWrite, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleteReason, setDeleteReason] = useState('Producto registrado por error');
  const [deleting, setDeleting] = useState(false);

  const products = useQuery({ queryKey: ['products', workspaceId], queryFn: () => fetchProducts(workspaceId) });
  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });

  const filtered = useMemo(() => {
    const list = products.data ?? [];
    if (!search.trim()) return list;
    const needle = search.toLowerCase();
    return list.filter((product) =>
      `${product.name} ${product.hotmart_product_id ?? ''} ${product.partnerships?.name ?? ''}`.toLowerCase().includes(needle)
    );
  }, [products.data, search]);

  if (products.isLoading) return <LoadingBlock label="Cargando catálogo…" />;
  if (products.error) return <ErrorBlock message={(products.error as Error).message} onRetry={() => { void products.refetch(); }} />;

  return (
    <div>
      <PageHeader
        title="Productos"
        description="Catálogo comercial vinculado a asociaciones y a IDs de Hotmart."
        actions={canWrite && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => { setEditing(null); setModalOpen(true); }}>Nuevo producto</Button>}
      />

      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar producto o ID Hotmart" className="h-8 w-64 pl-8 text-xs" />
          </div>
          <span className="ml-auto text-xs text-ink-400">{filtered.length} productos</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="Catálogo vacío"
            description="Registra cursos, ebooks, mentorías o membresías y asígnalos a una asociación."
            action={canWrite && <Button size="sm" onClick={() => { setEditing(null); setModalOpen(true); }}>Crear producto</Button>}
          />
        ) : (
          <Table>
            <thead className="bg-ink-50/70">
              <tr><Th>Producto</Th><Th>Tipo</Th><Th>Asociación</Th><Th>ID Hotmart</Th><Th className="text-right">Precio</Th><Th>Reparto</Th><Th>Estado</Th><Th /></tr>
            </thead>
            <tbody>
              {filtered.map((product) => (
                <tr key={product.id} className="table-row">
                  <Td className="font-medium text-ink-800">{product.name}</Td>
                  <Td><Badge tone="neutral">{KIND_LABEL[product.kind]}</Badge></Td>
                  <Td className="text-xs">{product.partnerships?.name ?? 'Sin asociación'}</Td>
                  <Td className="font-mono text-[11px] text-ink-500">{product.hotmart_product_id ?? '—'}</Td>
                  <Td className="text-right tabular-nums">{product.price_cents ? formatMoney(product.price_cents, product.currency) : '—'}</Td>
                  <Td className="text-xs">
                    {product.operator_share_bps_override != null
                      ? <Badge tone="brand">{formatPctFromBps(product.operator_share_bps_override, 0)} op.</Badge>
                      : <span className="text-ink-400">según asociación</span>}
                  </Td>
                  <Td><StatusBadge status={product.status} /></Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      {canWrite && <Button size="sm" variant="ghost" onClick={() => { setEditing(product); setModalOpen(true); }}>Editar</Button>}
                      {isAdmin && (
                        <button onClick={() => setDeleteTarget(product)} className="rounded-lg p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600" title="Eliminar o retirar producto">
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

      {modalOpen && partnerships.data && (
        <ProductModal
          workspaceId={workspaceId}
          product={editing}
          partnerships={partnerships.data}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            void queryClient.invalidateQueries({ queryKey: ['products'] });
            void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Eliminar o retirar producto"
        message={(
          <div className="mt-2 space-y-2">
            <p>
              {deleteTarget?.name}. Si tiene ventas asociadas, se retirará y conservará el historial.
              Si no tiene operaciones, se eliminará físicamente.
            </p>
            <Input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo" />
          </div>
        )}
        confirmLabel="Eliminar / retirar"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            const result = await safeDelete(workspaceId, 'product', deleteTarget.id, deleteReason);
            toast.success(result.message);
            setDeleteTarget(null);
            void queryClient.invalidateQueries({ queryKey: ['products'] });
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

function ProductModal({
  workspaceId, product, partnerships, onClose, onSaved
}: {
  workspaceId: string; product: Product | null; partnerships: Partnership[];
  onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(product?.name ?? '');
  const [kind, setKind] = useState<ProductKind>(product?.kind ?? 'course');
  const [status, setStatus] = useState<ProductStatus>(product?.status ?? 'live');
  const [partnershipId, setPartnershipId] = useState(product?.partnership_id ?? partnerships[0]?.id ?? '');
  const [hotmartId, setHotmartId] = useState(product?.hotmart_product_id ?? '');
  const [price, setPrice] = useState(centsToInput(product?.price_cents ?? 0));
  const [currency, setCurrency] = useState(product?.currency ?? 'USD');
  const [override, setOverride] = useState(product?.operator_share_bps_override != null ? String(product.operator_share_bps_override / 100) : '');
  const [launchDate, setLaunchDate] = useState(product?.launch_date ?? '');
  const [notes, setNotes] = useState(product?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return toast.error('El nombre es obligatorio.');
    const pct = override ? Number(override) : null;
    if (pct != null && (Number.isNaN(pct) || pct < 0 || pct > 100)) return toast.error('El porcentaje debe estar entre 0 y 100.');

    setSaving(true);
    try {
      await saveProduct(workspaceId, {
        name: name.trim(),
        kind,
        status,
        partnership_id: partnershipId || null,
        hotmart_product_id: hotmartId.trim() || null,
        price_cents: parseAmountToCents(price) || null,
        currency,
        operator_share_bps_override: pct != null ? Math.round(pct * 100) : null,
        launch_date: launchDate || null,
        notes: notes || null
      }, product?.id);
      toast.success(product ? 'Producto actualizado' : 'Producto creado');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} title={product ? 'Editar producto' : 'Nuevo producto'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving}>Guardar</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombre" required className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del producto" />
        </Field>
        <Field label="Tipo">
          <Select value={kind} onChange={(e) => setKind(e.target.value as ProductKind)}>
            {(Object.keys(KIND_LABEL) as ProductKind[]).map((value) => <option key={value} value={value}>{KIND_LABEL[value]}</option>)}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={status} onChange={(e) => setStatus(e.target.value as ProductStatus)}>
            <option value="draft">Borrador</option>
            <option value="live">Publicado</option>
            <option value="paused">Pausado</option>
            <option value="retired">Retirado</option>
          </Select>
        </Field>
        <Field label="Asociación" className="sm:col-span-2">
          <Select value={partnershipId} onChange={(e) => setPartnershipId(e.target.value)}>
            <option value="">Sin asociación</option>
            {partnerships.map((partnership) => <option key={partnership.id} value={partnership.id}>{partnership.name}</option>)}
          </Select>
        </Field>
        <Field label="ID de producto en Hotmart" hint="Se usa para cruzar las ventas del webhook y de la sincronización.">
          <Input value={hotmartId} onChange={(e) => setHotmartId(e.target.value)} placeholder="Ej. 1234567" />
        </Field>
        <Field label="Lanzamiento">
          <Input type="date" value={launchDate} onChange={(e) => setLaunchDate(e.target.value)} />
        </Field>
        <Field label="Precio">
          <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00" />
        </Field>
        <Field label="Moneda">
          <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {['USD', 'COP', 'EUR', 'MXN'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="% Operador (override)" hint="Déjalo vacío para heredar el porcentaje de la asociación.">
          <Input value={override} onChange={(e) => setOverride(e.target.value)} inputMode="decimal" placeholder="Heredar" />
        </Field>
        <Field label="Notas">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
        </Field>
      </div>
    </Modal>
  );
}
