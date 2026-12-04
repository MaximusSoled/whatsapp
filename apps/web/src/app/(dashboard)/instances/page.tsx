'use client';

import { useEffect, useState } from 'react';
import { Plus, QrCode, RefreshCw, Trash2, Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Instance {
  id: string;
  name: string;
  provider: 'uazapi' | 'meta_cloud';
  phoneNumber: string | null;
  status: 'connected' | 'disconnected' | 'qr_pending';
  dailyLimit: number;
}

export default function InstancesPage() {
  const [instances, setInstances] = useState<Instance[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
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
          provider: 'uazapi',
          apiToken: apiToken.trim() || undefined,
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
    await apiFetch(`/api/instances/${id}`, { method: 'DELETE' });
    await loadInstances();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Conexão QR Code (Chips)</h1>
        <p className="text-sm text-slate-500">
          Conecte seus números via QR Code ou Pair Code (Uazapi) para grupos e disparos 1x1.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4"
      >
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome do chip (ex: Chip Lançamento 01)"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500"
        />
        <input
          type="text"
          value={apiToken}
          onChange={(e) => setApiToken(e.target.value)}
          placeholder="Token da instância (opcional se usar admintoken)"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500 md:col-span-2"
        />
        <button
          type="submit"
          disabled={creating}
          className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {creating ? 'Criando...' : 'Adicionar Chip'}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Carregando instâncias...</p>
      ) : instances.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Nenhum chip cadastrado ainda. Adicione seu primeiro chip acima.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {instances.map((inst) => (
            <div
              key={inst.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-emerald-500" />
                    <h2 className="font-semibold text-slate-900">{inst.name}</h2>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      inst.status === 'connected'
                        ? 'bg-emerald-100 text-emerald-700'
                        : inst.status === 'qr_pending'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {inst.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Número: {inst.phoneNumber || 'Aguardando conexão'}
                </p>
              </div>

              <div className="mt-5 flex items-center gap-2">
                {inst.status !== 'connected' && (
                  <button
                    onClick={() => handleConnect(inst)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Conectar QR
                  </button>
                )}
                <button
                  onClick={() => handleCheckStatus(inst.id)}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200"
                  title="Atualizar status"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(inst.id)}
                  className="flex items-center justify-center rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600 hover:bg-rose-100"
                  title="Remover chip"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Conectar {qrModal.name}</h3>
            <p className="mt-1 text-xs text-slate-500">
              Abra o WhatsApp no celular → Aparelhos conectados → Conectar aparelho
            </p>

            {qrModal.qrcode ? (
              <div className="my-5 flex justify-center rounded-xl border border-slate-200 bg-white p-3">
                <img src={qrModal.qrcode} alt="QR Code WhatsApp" className="h-56 w-56" />
              </div>
            ) : (
              <p className="my-6 text-sm text-amber-600">QR Code não retornado pela instância.</p>
            )}

            {qrModal.paircode && (
              <p className="mb-4 rounded-xl bg-slate-100 px-3 py-2 font-mono text-sm text-emerald-700">
                Pair Code: {qrModal.paircode}
              </p>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => handleCheckStatus(qrModal.instanceId)}
                className="flex-1 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
              >
                Já escaneei
              </button>
              <button
                onClick={() => setQrModal(null)}
                className="rounded-xl bg-slate-100 px-4 py-2 text-sm text-slate-700 hover:bg-slate-200"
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
