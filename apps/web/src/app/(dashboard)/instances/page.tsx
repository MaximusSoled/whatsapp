'use client';

import { useEffect, useState } from 'react';
import { Plus, QrCode, RefreshCw, Trash2, Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Instance {
  id: string;
  name: string;
  provider: 'evolution' | 'uazapi' | 'meta_cloud';
  phoneNumber: string | null;
  status: 'connected' | 'disconnected' | 'qr_pending';
  dailyLimit: number;
}

export default function InstancesPage() {
  const [instances, setInstances] = useState<Instance[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<'evolution' | 'uazapi' | 'meta_cloud'>('evolution');
  const [apiToken, setApiToken] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const [qrModal, setQrModal] = useState<{
    instanceId: string;
    name: string;
    qrcode?: string;
    paircode?: string;
  } | null>(null);

  async function loadInstances() {
    setLoading(true);
    try {
      const data = await apiFetch<{ instances: Instance[] }>('/api/instances');
      setInstances(data.instances);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar instâncias');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInstances();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      await apiFetch('/api/instances', {
        method: 'POST',
        body: JSON.stringify({
          name,
          provider,
          apiToken: provider === 'evolution' ? undefined : apiToken.trim() || undefined,
        }),
      });
      setName('');
      setApiToken('');
      await loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar instância');
    } finally {
      setCreating(false);
    }
  }

  async function handleConnect(instance: Instance) {
    setError('');
    try {
      const res = await apiFetch<{ status: string; qrcode?: string; paircode?: string }>(
        `/api/instances/${instance.id}/connect`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (res.status === 'connected') {
        await loadInstances();
        return;
      }
      setQrModal({
        instanceId: instance.id,
        name: instance.name,
        qrcode: res.qrcode,
        paircode: res.paircode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar QR Code');
    }
  }

  async function handleCheckStatus(id: string) {
    try {
      const res = await apiFetch<{ status: string }>(`/api/instances/${id}/status`);
      if (res.status === 'connected') {
        setQrModal(null);
      }
      await loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao verificar status');
    }
  }

  async function handleDelete(id: string) {
    setError('');
    try {
      await apiFetch(`/api/instances/${id}`, { method: 'DELETE' });
      await loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir instância');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">Conexão QR Code (Chips)</h1>
        <p className="text-xs text-zinc-500">
          Conecte seus números via Evolution API v2 (Grátis na VPS) ou Uazapi para grupos e disparos 1x1.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid gap-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 md:grid-cols-4"
      >
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome do chip (ex: Chip Lançamento 01)"
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
        />
        <select
          value={provider}
          onChange={(e) => setProvider(e.target.value as typeof provider)}
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
        >
          <option value="evolution">Evolution API v2 (Grátis na VPS)</option>
          <option value="uazapi">Uazapi.dev</option>
          <option value="meta_cloud">Meta Cloud API (Oficial 1x1)</option>
        </select>
        <input
          type="text"
          disabled={provider === 'evolution'}
          value={provider === 'evolution' ? '' : apiToken}
          onChange={(e) => setApiToken(e.target.value)}
          placeholder={
            provider === 'evolution'
              ? 'Automático na VPS (não precisa preencher)'
              : 'Token da instância'
          }
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={creating}
          className="flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {creating ? 'Criando...' : 'Adicionar Chip'}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-400">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-zinc-500">Carregando instâncias...</p>
      ) : instances.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-[#111113] p-10 text-center text-xs text-zinc-500">
          Nenhum chip cadastrado ainda. Adicione seu primeiro chip acima.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {instances.map((inst) => (
            <div
              key={inst.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#111113] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-zinc-100">{inst.name}</h2>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      inst.status === 'connected'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : inst.status === 'qr_pending'
                          ? 'bg-amber-500/15 text-amber-400'
                          : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {inst.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-zinc-500">
                  Número: {inst.phoneNumber || 'Aguardando conexão'}
                </p>
              </div>

              <div className="mt-5 flex items-center gap-2">
                {inst.status !== 'connected' && (
                  <button
                    onClick={() => handleConnect(inst)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/25"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Conectar QR
                  </button>
                )}
                <button
                  onClick={() => handleCheckStatus(inst.id)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(inst.id)}
                  className="flex items-center justify-center rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6 text-center shadow-2xl">
            <h3 className="text-base font-semibold text-zinc-100">Conectar {qrModal.name}</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Abra o WhatsApp no celular → Aparelhos conectados → Conectar aparelho
            </p>

            {qrModal.qrcode ? (
              <div className="my-5 flex justify-center rounded-xl border border-zinc-800 bg-white p-3">
                <img src={qrModal.qrcode} alt="QR Code WhatsApp" className="h-56 w-56" />
              </div>
            ) : (
              <p className="my-6 text-sm text-amber-400">QR Code não retornado pela instância.</p>
            )}

            {qrModal.paircode && (
              <p className="mb-4 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 font-mono text-sm text-emerald-400">
                Pair Code: {qrModal.paircode}
              </p>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => handleCheckStatus(qrModal.instanceId)}
                className="flex-1 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Já escaneei
              </button>
              <button
                onClick={() => setQrModal(null)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
