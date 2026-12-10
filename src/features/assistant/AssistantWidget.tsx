import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUp, Bot, Check, Loader2, Maximize2, MessageSquarePlus, Minimize2, Sparkles, X
} from 'lucide-react';
import { useWorkspace } from '@/features/auth/WorkspaceProvider';
import {
  askAssistant, cancelAssistantAction, confirmAssistantAction, fetchAccounts, fetchAssistantMessages,
  fetchAssistantThreads
} from '@/lib/api';
import type { AccountBalance, AssistantMessage, AssistantThread } from '@/types/models';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  '¿Cuánto hemos ganado este mes?',
  '¿Cuánto dinero tenemos disponible?',
  'Compara las ventas de este mes con el anterior',
  '¿Cómo está rindiendo mi cartera de acciones?',
  'Registra un gasto de 200.000 pesos en publicidad'
];

interface PendingAction {
  id: string;
  summary: string;
  actionType?: string;
  currency?: string;
  requiresAccount?: boolean;
}

export function AssistantWidget() {
  const { workspaceId } = useWorkspace();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [threads, setThreads] = useState<AssistantThread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [accounts, setAccounts] = useState<AccountBalance[]>([]);
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setLoadingHistory(true);
    fetchAssistantThreads(workspaceId)
      .then((rows) => {
        setThreads(rows);
        if (!threadId && rows[0]) setThreadId(rows[0].id);
      })
      .catch(() => undefined)
      .finally(() => setLoadingHistory(false));
  }, [open, workspaceId]);

  useEffect(() => {
    if (!threadId) {
      setMessages([]);
      return;
    }
    setLoadingHistory(true);
    fetchAssistantMessages(threadId)
      .then(setMessages)
      .catch(() => undefined)
      .finally(() => setLoadingHistory(false));
  }, [threadId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, sending]);

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || sending) return;
    setInput('');
    setError(null);
    setSending(true);
    setPending(null);
    const temporary: AssistantMessage = {
      id: `local-${Date.now()}`,
      thread_id: threadId ?? 'new',
      role: 'user',
      content,
      data: {},
      created_at: new Date().toISOString()
    };
    setMessages((current) => [...current, temporary]);
    try {
      const response = await askAssistant({
        workspaceId,
        threadId,
        message: content,
        context: location.pathname
      });
      setThreadId(response.thread_id);
      setMessages((current) => [
        ...current,
        {
          id: `reply-${Date.now()}`,
          thread_id: response.thread_id,
          role: 'assistant',
          content: response.reply,
          data: (response.data ?? {}) as Record<string, unknown>,
          created_at: new Date().toISOString()
        }
      ]);
      if (response.action) {
        const params = response.action.params ?? {};
        const requiresAccount = response.action.action === 'payable_payment';
        setPending({
          id: response.action.id,
          summary: response.action.summary,
          actionType: response.action.action,
          currency: typeof params.currency === 'string' ? params.currency : undefined,
          requiresAccount
        });
        if (requiresAccount) {
          setAccountId('');
          fetchAccounts(workspaceId)
            .then((rows) => {
              const valid = rows.filter((row) => row.currency === params.currency);
              setAccounts(valid);
              setAccountId(valid[0]?.account_id ?? '');
            })
            .catch(() => setAccounts([]));
        } else {
          setAccounts([]);
        }
      }
      void fetchAssistantThreads(workspaceId).then(setThreads);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'El asistente no pudo responder.');
    } finally {
      setSending(false);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    if (pending.requiresAccount && !accountId) {
      setError('Selecciona la cuenta de pago.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const result = await confirmAssistantAction(pending.id, pending.requiresAccount ? accountId : null);
      setMessages((current) => [
        ...current,
        {
          id: `confirm-${Date.now()}`,
          thread_id: threadId ?? 'new',
          role: 'assistant',
          content: result.reply,
          data: (result.result ?? {}) as Record<string, unknown>,
          created_at: new Date().toISOString()
        }
      ]);
      setPending(null);
      queryClient.invalidateQueries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar la acción.');
    } finally {
      setSending(false);
    }
  };

  const cancel = async () => {
    if (!pending) return;
    try { await cancelAssistantAction(pending.id); } catch { /* noop */ }
    setPending(null);
    setAccounts([]);
    setAccountId('');
    setAccounts([]);
    setAccountId('');
  };

  const newThread = () => {
    setThreadId(null);
    setMessages([]);
    setPending(null);
    setAccounts([]);
    setAccountId('');
    setError(null);
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="no-print fixed bottom-5 right-5 z-[60] flex h-12 items-center gap-2 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white shadow-pop transition hover:bg-brand-700 sm:bottom-6 sm:right-6"
        aria-label="Abrir asistente"
      >
        <Sparkles className="h-4 w-4" />
        Asistente
      </button>
    );
  }

  return (
    <section
      className={cn(
        'no-print fixed z-[70] flex flex-col overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-pop animate-in',
        expanded
          ? 'inset-3 sm:inset-6'
          : 'bottom-3 right-3 h-[min(680px,calc(100dvh-1.5rem))] w-[min(420px,calc(100vw-1.5rem))] sm:bottom-6 sm:right-6'
      )}
    >
      <header className="flex items-center gap-2 border-b border-ink-100 bg-ink-950 px-4 py-3 text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-500/15 text-brand-400"><Bot className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Asistente de Socio Invisible</p>
          <p className="text-[10px] text-white/45">Consulta, prepara y confirma operaciones</p>
        </div>
        <button onClick={newThread} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" title="Nueva conversación"><MessageSquarePlus className="h-4 w-4" /></button>
        <button onClick={() => setExpanded((v) => !v)} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" title={expanded ? 'Contraer' : 'Ampliar'}>
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
        <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" title="Cerrar"><X className="h-4 w-4" /></button>
      </header>

      {threads.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-ink-100 px-3 py-2">
          {threads.slice(0, 8).map((thread) => (
            <button
              key={thread.id}
              onClick={() => setThreadId(thread.id)}
              className={cn(
                'max-w-[180px] shrink-0 truncate rounded-lg px-2.5 py-1 text-[11px]',
                threadId === thread.id ? 'bg-brand-50 font-medium text-brand-700' : 'text-ink-500 hover:bg-ink-50'
              )}
            >
              {thread.title}
            </button>
          ))}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {!messages.length && !loadingHistory && (
          <div className="rounded-2xl bg-ink-50 p-4">
            <p className="text-sm font-semibold text-ink-800">¿Qué necesitas revisar o registrar?</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              Puedo consultar ventas, gastos, saldos, cartera y obligaciones. Para registrar o pagar algo,
              primero te muestro un resumen y espero tu confirmación.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} onClick={() => void send(suggestion)} className="rounded-full border border-ink-200 bg-surface px-2.5 py-1 text-left text-[11px] text-ink-600 transition hover:border-brand-300 hover:text-brand-700">
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {loadingHistory && <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-ink-400" /></div>}

        {messages.map((message) => (
          <div key={message.id} className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn(
              'max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
              message.role === 'user'
                ? 'rounded-br-md bg-ink-950 text-white'
                : 'rounded-bl-md bg-ink-100 text-ink-800'
            )}>
              {message.content}
            </div>
          </div>
        ))}

        {pending && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Pendiente de confirmación</p>
            <p className="mt-1 text-xs text-amber-900">{pending.summary}</p>
            {pending.requiresAccount && (
              <div className="mt-2">
                <label className="mb-1 block text-[10px] font-medium text-amber-900">Cuenta de pago ({pending.currency})</label>
                <select
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  className="w-full rounded-lg border border-amber-200 bg-surface px-2 py-1.5 text-xs text-ink-800"
                >
                  {!accounts.length && <option value="">Sin cuentas activas en {pending.currency}</option>}
                  {accounts.map((account) => (
                    <option key={account.account_id} value={account.account_id}>{account.name} · {account.currency}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="mt-2 flex gap-2">
              <button onClick={confirm} disabled={sending} className="flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
                {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Confirmar
              </button>
              <button onClick={cancel} className="rounded-lg px-2.5 py-1.5 text-[11px] text-amber-800 hover:bg-amber-100">Cancelar</button>
            </div>
          </div>
        )}

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      </div>

      <form
        onSubmit={(event) => { event.preventDefault(); void send(); }}
        className="border-t border-ink-100 p-3"
      >
        <div className="flex items-end gap-2 rounded-xl border border-ink-200 bg-surface px-2 py-1.5 focus-within:border-brand-400">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
            }}
            rows={1}
            placeholder="Escribe una instrucción…"
            className="max-h-28 min-h-[34px] flex-1 resize-none bg-transparent px-1.5 py-1.5 text-sm text-ink-900 outline-none placeholder:text-ink-400"
          />
          <button type="submit" disabled={!input.trim() || sending} className="mb-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white transition hover:bg-brand-700 disabled:opacity-40">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
        <p className="mt-1.5 text-center text-[9px] text-ink-400">
          Consultas con tus permisos. Las acciones financieras requieren confirmación.
        </p>
      </form>
    </section>
  );
}
