import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, AtSign, Building2, Globe, Mail, Phone, Plus } from 'lucide-react';
import {
  Badge, Button, Card, EmptyState, ErrorBlock, LoadingBlock, PageHeader, StatusBadge, Table, Td, Th
} from '@/components/ui';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import { fetchCreator, fetchPartnerships } from '@/lib/api';
import { formatDate, formatMoney, formatPctFromBps, initials } from '@/lib/format';

export function CreatorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { workspaceId, canWrite } = useWorkspace();

  const creator = useQuery({ queryKey: ['creator', id], queryFn: () => fetchCreator(id!), enabled: Boolean(id) });
  const partnerships = useQuery({ queryKey: ['partnerships', workspaceId], queryFn: () => fetchPartnerships(workspaceId) });

  if (creator.isLoading) return <LoadingBlock />;
  if (creator.error) return <ErrorBlock message={(creator.error as Error).message} />;
  const data = creator.data!;
  const related = (partnerships.data ?? []).filter((p) => p.creator_id === data.id);

  return (
    <div>
      <Link to="/creadores" className="mb-4 inline-flex items-center gap-1 text-xs text-ink-500 hover:text-ink-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Volver a creadores
      </Link>

      <PageHeader
        title={data.name}
        description={`Creador desde ${formatDate(data.created_at)}`}
        actions={canWrite && <Link to="/asociaciones"><Button size="sm" icon={<Plus className="h-3.5 w-3.5" />}>Nueva asociación</Button></Link>}
      />

      <div className="grid gap-3 lg:grid-cols-[1fr_1.7fr]">
        <Card title="Ficha" actions={<StatusBadge status={data.status} />}>
          <div className="mb-4 flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              {initials(data.name)}
            </span>
            <div>
              <p className="text-sm font-medium text-ink-900">{data.name}</p>
              <p className="text-xs text-ink-400">{data.tax_id ?? 'Sin documento'}</p>
            </div>
          </div>
          <dl className="space-y-2.5 text-sm">
            <DetailRow icon={<Mail className="h-3.5 w-3.5" />} label="Correo" value={data.email ?? '—'} />
            <DetailRow icon={<Phone className="h-3.5 w-3.5" />} label="Teléfono" value={data.phone ?? '—'} />
            <DetailRow icon={<Globe className="h-3.5 w-3.5" />} label="País" value={data.country ?? '—'} />
            <DetailRow icon={<AtSign className="h-3.5 w-3.5" />} label="Instagram" value={data.socials?.instagram ?? '—'} />
            <DetailRow icon={<AtSign className="h-3.5 w-3.5" />} label="YouTube" value={data.socials?.youtube ?? '—'} />
          </dl>
          {data.notes && (
            <div className="mt-4 rounded-lg bg-ink-50 p-3 text-xs leading-relaxed text-ink-600">{data.notes}</div>
          )}
        </Card>

        <Card title="Asociaciones" description="Acuerdos comerciales vinculados a este creador" bodyClassName="p-0">
          {related.length === 0 ? (
            <EmptyState icon={<Building2 className="h-5 w-5" />} title="Sin asociaciones" description="Crea una asociación para definir porcentajes y productos." />
          ) : (
            <Table>
              <thead className="bg-ink-50/70">
                <tr><Th>Asociación</Th><Th>Reparto</Th><Th className="text-right">Capital</Th><Th>Estado</Th><Th>Inicio</Th></tr>
              </thead>
              <tbody>
                {related.map((partnership) => (
                  <tr key={partnership.id} className="table-row">
                    <Td>
                      <Link to={`/asociaciones/${partnership.id}`} className="font-medium text-ink-800 hover:text-brand-700">
                        {partnership.name}
                      </Link>
                    </Td>
                    <Td className="text-xs">
                      {formatPctFromBps(partnership.operator_share_bps, 0)} operador / {formatPctFromBps(partnership.creator_share_bps, 0)} creador
                    </Td>
                    <Td className="text-right text-xs tabular-nums">
                      {formatMoney(partnership.capital_operator_cents, partnership.currency)} / {formatMoney(partnership.capital_creator_cents, partnership.currency)}
                    </Td>
                    <Td><StatusBadge status={partnership.status} /></Td>
                    <Td className="text-xs text-ink-500">{formatDate(partnership.start_date)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone="brand">Historial auditable</Badge>
        <span className="text-xs text-ink-400">Cada cambio en la ficha queda registrado con actor y fecha.</span>
      </div>
    </div>
  );
}

function DetailRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-ink-100 pb-2 last:border-0">
      <dt className="flex items-center gap-1.5 text-xs text-ink-500">{icon}{label}</dt>
      <dd className="truncate text-right text-xs font-medium text-ink-800">{value}</dd>
    </div>
  );
}
