'use client';

import { useEffect, useState } from 'react';
import { Play, Pause, Send, Users, Smartphone, Database, Upload } from 'lucide-react';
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
  const [msgType, setMsgType] = useState<'text' | 'image' | 'video' | 'audio' | 'ptt' | 'document' | 'poll' | 'menu'>('text');
  const [buttonMode, setButtonMode] = useState<'poll' | 'text_menu' | 'native_buttons'>('poll');
  const [text, setText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [choices, setChoices] = useState('');
  const [minDelay, setMinDelay] = useState(15);
  const [maxDelay, setMaxDelay] = useState(45);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [importingAudience, setImportingAudience] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [groupList, setGroupList] = useState<Array<{ groupJid: string; name: string; memberCount: number }>>([]);
  const [showGroupPicker, setShowGroupPicker] = useState(false);

  async function loadData() {
    const [bRes, iRes] = await Promise.all([
      apiFetch<{ broadcasts: Broadcast[] }>('/api/broadcasts'),
      apiFetch<{ instances: Instance[] }>('/api/instances'),
    ]);
    setBroadcasts(bRes.broadcasts);
    setInstances(iRes.instances);
    if (selectedInstances.length === 0) {
      const connected = iRes.instances.find((i) => i.status === 'connected') || iRes.instances[0];
      if (connected) setSelectedInstances([connected.id]);
    }
  }

  useEffect(() => {
    loadData().catch(() => {});
    try {
      const raw = sessionStorage.getItem('broadcast_prefill');
      if (raw) {
        sessionStorage.removeItem('broadcast_prefill');
        const parsed = JSON.parse(raw) as { name?: string; phones?: string[] };
        if (parsed.name) setName(parsed.name);
        if (Array.isArray(parsed.phones) && parsed.phones.length > 0) {
          setRawContacts(parsed.phones.join('\n'));
          setInfoMsg(`${parsed.phones.length} contato(s) carregado(s) da campanha!`);
        }
      }
    } catch {
      // ignore invalid prefill
    }
  }, []);

  function toggleInstance(id: string) {
    setSelectedInstances((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function mergeContacts(incoming: Array<{ phone: string; name?: string }>) {
    const existingLines = rawContacts
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const map = new Map<string, string>();
    for (const line of existingLines) {
      const [p, n] = line.split(/[,;]/).map((s) => s.trim());
      const clean = (p || '').replace(/\D/g, '');
      if (clean) map.set(clean, n || '');
    }
    let added = 0;
    for (const c of incoming) {
      const clean = c.phone.replace(/\D/g, '');
      if (clean.length >= 10 && !map.has(clean)) {
        map.set(clean, (c.name || '').replace(/[,;]/g, ' ').trim());
        added++;
      }
    }
    const nextLines = Array.from(map.entries()).map(([p, n]) => (n ? `${p},${n}` : p));
    setRawContacts(nextLines.join('\n'));
    return added;
  }

  async function handleImportWhatsappContacts() {
    const instId = selectedInstances[0] || instances[0]?.id;
    if (!instId) {
      setError('Selecione ou conecte um chip primeiro.');
      return;
    }
    setError('');
    setInfoMsg('');
    setImportingAudience(true);
    try {
      const res = await apiFetch<{ contacts: Array<{ phone: string; name?: string }> }>(
        `/api/instances/${instId}/contacts`,
      );
      const added = mergeContacts(res.contacts);
      setInfoMsg(`${added} contato(s) importado(s) do seu WhatsApp.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao puxar contatos do WhatsApp');
    } finally {
      setImportingAudience(false);
    }
  }

  async function handleImportCrmLeads() {
    setError('');
    setInfoMsg('');
    setImportingAudience(true);
    try {
      const res = await apiFetch<{ leads: Array<{ phone: string; name?: string | null }> }>(
        '/api/leads?limit=500',
      );
      const added = mergeContacts(
        res.leads.map((l) => ({ phone: l.phone, name: l.name || undefined })),
      );
      setInfoMsg(`${added} lead(s) importado(s) do CRM.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao puxar leads do CRM');
    } finally {
      setImportingAudience(false);
    }
  }

  async function handleOpenGroupPicker() {
    const instId = selectedInstances[0] || instances[0]?.id;
    if (!instId) {
      setError('Selecione ou conecte um chip primeiro.');
      return;
    }
    setError('');
    setImportingAudience(true);
    try {
      const res = await apiFetch<{ groups: Array<{ groupJid: string; name: string; memberCount: number }> }>(
        `/api/instances/${instId}/groups`,
      );
      setGroupList(res.groups);
      setShowGroupPicker(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao listar grupos do WhatsApp');
    } finally {
      setImportingAudience(false);
    }
  }

  async function handleImportGroupParticipants(groupJid: string, groupName: string) {
    const instId = selectedInstances[0] || instances[0]?.id;
    if (!instId) return;
    setImportingAudience(true);
    try {
      const res = await apiFetch<{ phones: string[] }>(
        `/api/instances/${instId}/groups/${encodeURIComponent(groupJid)}/participants`,
      );
      const added = mergeContacts(res.phones.map((phone) => ({ phone })));
      setShowGroupPicker(false);
      setInfoMsg(`${added} participante(s) puxado(s) do grupo "${groupName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao puxar participantes do grupo');
    } finally {
      setImportingAudience(false);
    }
  }

  async function handleFileUpload(file: File) {
    setUploading(true);
    setError('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64,
        }),
      });
      const fullUrl = res.url.startsWith('http')
        ? res.url
        : `${window.location.origin}${res.url}`;
      setFileUrl(fullUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao subir arquivo');
    } finally {
      setUploading(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfoMsg('');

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
      setFileUrl('');
      setInfoMsg('Fila de disparo criada! Clique no botão ▶ abaixo para iniciar.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar disparo');
    }
  }

  async function handleAction(id: string, action: 'start' | 'pause') {
    await apiFetch(`/api/broadcasts/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    await loadData();
  }

  const contactCount = rawContacts
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">Disparador 1x1 Anti-Ban</h1>
        <p className="text-xs text-zinc-500">
          Puxe contatos direto do seu WhatsApp, grupos ou CRM, com Spintax (&#123;Oi|Olá&#125;), variável &#123;&#123;nome&#125;&#125; e delay aleatório.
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
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">
                Destinatários ({contactCount})
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={importingAudience}
                  onClick={handleImportWhatsappContacts}
                  className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  <Smartphone className="h-3 w-3" /> Puxar do WhatsApp
                </button>
                <button
                  type="button"
                  disabled={importingAudience}
                  onClick={handleOpenGroupPicker}
                  className="flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-400 hover:bg-sky-500/20 disabled:opacity-50"
                >
                  <Users className="h-3 w-3" /> Puxar de Grupo
                </button>
                <button
                  type="button"
                  disabled={importingAudience}
                  onClick={handleImportCrmLeads}
                  className="flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Database className="h-3 w-3" /> Puxar do CRM
                </button>
              </div>
            </div>

            {showGroupPicker && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-zinc-800 bg-[#09090b] p-2">
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Escolha um grupo para extrair os números:</span>
                  <button
                    type="button"
                    onClick={() => setShowGroupPicker(false)}
                    className="text-zinc-500 hover:text-zinc-300"
                  >
                    Fechar
                  </button>
                </div>
                {groupList.map((g) => (
                  <button
                    key={g.groupJid}
                    type="button"
                    onClick={() => handleImportGroupParticipants(g.groupJid, g.name)}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <span className="truncate">{g.name}</span>
                    <span className="text-[11px] text-zinc-500">{g.memberCount}</span>
                  </button>
                ))}
              </div>
            )}

            <textarea
              rows={6}
              required
              value={rawContacts}
              onChange={(e) => setRawContacts(e.target.value)}
              placeholder={'Contatos (um por linha: numero,nome)\n5511999999999,Maria\n5521988888888,João'}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={msgType}
                onChange={(e) => setMsgType(e.target.value as typeof msgType)}
                className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="text">Texto (Spintax + &#123;&#123;nome&#125;&#125;)</option>
                <option value="image">Imagem</option>
                <option value="video">Vídeo</option>
                <option value="ptt">Áudio PTT (Gravado)</option>
                <option value="audio">Áudio MP3</option>
                <option value="document">Documento / PDF</option>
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
                  <option value="native_buttons">Botões Nativos</option>
                </select>
              )}
            </div>

            {['image', 'video', 'audio', 'ptt', 'document'].includes(msgType) && (
              <div className="flex gap-2">
                <input
                  type="url"
                  value={fileUrl}
                  onChange={(e) => setFileUrl(e.target.value)}
                  placeholder="URL do arquivo ou clique em Enviar"
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
                />
                <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800">
                  <Upload className="h-3.5 w-3.5" />
                  {uploading ? 'Subindo...' : 'Anexar'}
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                    }}
                  />
                </label>
              </div>
            )}

            <textarea
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="{Oi|Olá} {{nome}}, tudo bem? Temos uma novidade..."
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

        {infoMsg && <p className="text-xs text-emerald-400">{infoMsg}</p>}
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
