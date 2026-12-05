'use client';

import { useEffect, useState } from 'react';
import { Play, Pause, Send } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Instance {
  id: string;
  name: string;
  status: string;
}

interface Broadcast {
  id: string;
  name: string;
  status: string;
  minDelaySec: number;
  maxDelaySec: number;
  _count: { items: number };
}

export default function BroadcastsPage() {
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedInstances, setSelectedInstances] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [rawContacts, setRawContacts] = useState('');
  const [msgType, setMsgType] = useState<'text' | 'ptt' | 'poll' | 'menu'>('text');
  const [buttonMode, setButtonMode] = useState<'poll' | 'text_menu' | 'native_buttons'>('poll');
  const [text, setText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [choices, setChoices] = useState('');
  const [minDelay, setMinDelay] = useState(15);
  const [maxDelay, setMaxDelay] = useState(45);
  const [error, setError] = useState('');

  async function loadData() {
    const [bRes, iRes] = await Promise.all([
      apiFetch<{ broadcasts: Broadcast[] }>('/api/broadcasts'),
      apiFetch<{ instances: Instance[] }>('/api/instances'),
    ]);
    setBroadcasts(bRes.broadcasts);
    setInstances(iRes.instances);
  }

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  function toggleInstance(id: string) {
    setSelectedInstances((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const contacts = rawContacts
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [phone, contactName] = line.split(/[,;]/).map((s) => s.trim());
        return { phone, name: contactName };
      });

    if (selectedInstances.length === 0) {
      setError('Selecione pelo menos 1 chip para o disparo.');
      return;
    }

    try {
      await apiFetch('/api/broadcasts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          minDelaySec: Number(minDelay),
          maxDelaySec: Number(maxDelay),
          instanceIds: selectedInstances,
          contacts,
          messagePayload: {
            type: msgType,
            text,
            fileUrl: fileUrl || undefined,
            choices: choices ? choices.split('\n').map((s) => s.trim()).filter(Boolean) : undefined,
            buttonMode,
          },
        }),
      });
      setName('');
      setRawContacts('');
      setText('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar disparo');
    }
  }

  async function handleAction(id: string, action: 'start' | 'pause') {
    await apiFetch(`/api/broadcasts/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">Disparador 1x1 Anti-Ban</h1>
        <p className="text-xs text-zinc-500">
          Spintax (&#123;Oi|Olá&#125;), delay aleatório (jitter), rotação de chips e botões otimizados para celular.
        </p>
      </div>

      <form onSubmit={handleCreate} className="space-y-4 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
        <div className="grid gap-3 md:grid-cols-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome da campanha 1x1"
            className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
          />
          <input
            type="number"
            min={3}
            value={minDelay}
            onChange={(e) => setMinDelay(Number(e.target.value))}
            placeholder="Delay mín (seg)"
            className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
          />
          <input
            type="number"
            min={5}
            value={maxDelay}
            onChange={(e) => setMaxDelay(Number(e.target.value))}
            placeholder="Delay máx (seg)"
            className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-zinc-400">Chips para rotação:</p>
          <div className="flex flex-wrap gap-2">
            {instances.map((i) => (
              <button
                type="button"
                key={i.id}
                onClick={() => toggleInstance(i.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  selectedInstances.includes(i.id)
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                    : 'border-zinc-800 bg-[#09090b] text-zinc-400'
                }`}
              >
                {i.name} ({i.status})
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <textarea
            rows={5}
            required
            value={rawContacts}
            onChange={(e) => setRawContacts(e.target.value)}
            placeholder={'Contatos (um por linha: numero,nome)\n5511999999999,Maria\n5521988888888,João'}
            className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
          />
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={msgType}
                onChange={(e) => setMsgType(e.target.value as typeof msgType)}
                className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="text">Texto (Spintax + {'{{nome}}'})</option>
                <option value="ptt">Áudio PTT</option>
                <option value="poll">Enquete Mobile</option>
                <option value="menu">Botões / Menu</option>
              </select>
              {(msgType === 'menu' || msgType === 'poll') && (
                <select
                  value={buttonMode}
                  onChange={(e) => setButtonMode(e.target.value as typeof buttonMode)}
                  className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="poll">Enquete (100% iOS/Android)</option>
                  <option value="text_menu">Menu Numerado 1/2/3 (Seguro)</option>
                  <option value="native_buttons">Botões Uazapi (/send/menu)</option>
                </select>
              )}
            </div>

            {msgType === 'ptt' && (
              <input
                type="url"
                value={fileUrl}
                onChange={(e) => setFileUrl(e.target.value)}
                placeholder="URL pública do áudio (.ogg/.mp3)"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              />
            )}

            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="{Oi|Olá} {{nome}}, tudo bem?"
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
            />

            {(msgType === 'menu' || msgType === 'poll') && (
              <textarea
                rows={2}
                value={choices}
                onChange={(e) => setChoices(e.target.value)}
                placeholder="Opções dos botões (uma por linha)"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              />
            )}
          </div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <button
          type="submit"
          className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          <Send className="h-3.5 w-3.5" /> Criar Fila de Disparo
        </button>
      </form>

      <div className="grid gap-4 md:grid-cols-2">
        {broadcasts.map((b) => (
          <div key={b.id} className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">{b.name}</h3>
              <p className="text-xs text-zinc-500">
                {b._count.items} contatos · Delay {b.minDelaySec}–{b.maxDelaySec}s · Status: {b.status}
              </p>
            </div>
            <div className="flex gap-2">
              {b.status !== 'running' && b.status !== 'completed' && (
                <button
                  onClick={() => handleAction(b.id, 'start')}
                  className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400 hover:bg-emerald-500/25"
                >
                  <Play className="h-4 w-4" />
                </button>
              )}
              {b.status === 'running' && (
                <button
                  onClick={() => handleAction(b.id, 'pause')}
                  className="rounded-lg bg-amber-500/15 p-2 text-amber-400 hover:bg-amber-500/25"
                >
                  <Pause className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
