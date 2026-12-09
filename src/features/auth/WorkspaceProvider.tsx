import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { Button, Card, Field, Input, Select, Spinner, useToast } from '@/components/ui';
import { createWorkspace, fetchMemberships } from '@/lib/api';
import type { Membership, WorkspaceRole } from '@/types/models';
import { useAuth } from './AuthProvider';

interface WorkspaceContextValue {
  workspaceId: string;
  memberships: Membership[];
  role: WorkspaceRole;
  canWrite: boolean;
  isAdmin: boolean;
  switchWorkspace: (id: string) => void;
  refresh: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const STORAGE_KEY = 'ipo.workspace';

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const { data: memberships, isLoading, error, refetch } = useQuery({
    queryKey: ['memberships', user?.id],
    queryFn: () => fetchMemberships(user!.id),
    enabled: Boolean(user?.id)
  });

  const [selected, setSelected] = useState<string>(() => localStorage.getItem(STORAGE_KEY) ?? '');

  useEffect(() => {
    if (!memberships || memberships.length === 0) return;
    if (!selected || !memberships.some((m) => m.workspace_id === selected)) {
      const next = memberships[0].workspace_id;
      setSelected(next);
      localStorage.setItem(STORAGE_KEY, next);
    }
  }, [memberships, selected]);

  const current = memberships?.find((m) => m.workspace_id === selected) ?? memberships?.[0] ?? null;

  const value = useMemo<WorkspaceContextValue | null>(() => {
    if (!current) return null;
    const role = current.role;
    return {
      workspaceId: current.workspace_id,
      memberships: memberships ?? [],
      role,
      canWrite: ['owner', 'admin', 'operator'].includes(role),
      isAdmin: ['owner', 'admin'].includes(role),
      switchWorkspace: (id: string) => {
        setSelected(id);
        localStorage.setItem(STORAGE_KEY, id);
        queryClient.clear();
      },
      refresh: () => { void refetch(); }
    };
  }, [current, memberships, queryClient, refetch]);

  if (isLoading) {
    return <div className="flex min-h-dvh items-center justify-center"><Spinner className="h-6 w-6" /></div>;
  }
  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div className="max-w-md">
          <p className="text-sm font-medium text-ink-800">No se pudo cargar tu espacio de trabajo</p>
          <p className="mt-1 text-xs text-ink-500">{(error as Error).message}</p>
          <Button className="mt-4" size="sm" onClick={() => { void refetch(); }}>Reintentar</Button>
        </div>
      </div>
    );
  }

  if (!memberships || memberships.length === 0) {
    return <CreateWorkspaceScreen onCreated={() => { void refetch(); }} toast={toast} />;
  }

  if (!value) return null;

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

function CreateWorkspaceScreen({
  onCreated, toast
}: { onCreated: () => void; toast: ReturnType<typeof useToast> }) {
  const [name, setName] = useState('Mi negocio');
  const [currency, setCurrency] = useState('COP');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await createWorkspace(name.trim(), currency);
      toast.success('Espacio de trabajo creado');
      localStorage.removeItem(STORAGE_KEY);
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear el espacio');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-50 p-4">
      <Card className="w-full max-w-md" title="Crea tu espacio de trabajo" description="Es el contenedor privado de tus creadores, asociaciones y finanzas.">
        <div className="space-y-4">
          <Field label="Nombre del negocio" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mi negocio" />
          </Field>
          <Field label="Moneda base" hint="Los reportes consolidados se expresan en esta moneda.">
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="COP">COP — Peso colombiano</option>
              <option value="USD">USD — Dólar</option>
              <option value="EUR">EUR — Euro</option>
              <option value="MXN">MXN — Peso mexicano</option>
            </Select>
          </Field>
          <Button className="w-full" onClick={submit} loading={saving} icon={<Plus className="h-4 w-4" />}>
            Crear espacio
          </Button>
          <p className="flex items-center gap-1.5 text-xs text-ink-400">
            <Building2 className="h-3.5 w-3.5" /> Podrás agregar miembros y más espacios después.
          </p>
        </div>
      </Card>
    </div>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace debe usarse dentro de WorkspaceProvider');
  return ctx;
}
