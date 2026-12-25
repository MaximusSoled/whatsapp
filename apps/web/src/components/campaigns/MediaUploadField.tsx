'use client';

import { useRef, useState } from 'react';
import { FileText, Link2, Mic, Square, Trash2, UploadCloud } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { sanitizeImageUrl } from '@/lib/format';

interface MediaUploadFieldProps {
  kind: 'image' | 'video' | 'audio' | 'ptt' | 'document';
  value: string;
  fileName?: string;
  onChange: (url: string, name?: string) => void;
  label?: string;
}

const ACCEPT_BY_KIND: Record<MediaUploadFieldProps['kind'], string> = {
  image: 'image/jpeg,image/png,image/webp,image/gif',
  video: 'video/mp4,video/webm',
  audio: 'audio/ogg,audio/mpeg,audio/mp4,audio/wav,audio/webm',
  ptt: 'audio/ogg,audio/mpeg,audio/mp4,audio/wav,audio/webm',
  document: 'application/pdf',
};

const LABEL_BY_KIND: Record<MediaUploadFieldProps['kind'], string> = {
  image: 'Arraste uma imagem ou clique para enviar',
  video: 'Arraste um vídeo MP4/WebM ou clique para enviar',
  audio: 'Envie um áudio ou grave na hora',
  ptt: 'Envie um áudio ou grave na hora',
  document: 'Envie um arquivo PDF',
};

export function MediaUploadField({
  kind,
  value,
  fileName,
  onChange,
  label,
}: MediaUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [error, setError] = useState('');

  async function uploadFile(file: File) {
    if (file.size > 15 * 1024 * 1024) {
      setError('Arquivo maior que 15 MB. Reduza o tamanho e tente novamente.');
      return;
    }

    setError('');
    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
        reader.readAsDataURL(file);
      });

      const extFromName = file.name.split('.').pop()?.toLowerCase() || '';
      const extMimeMap: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        gif: 'image/gif',
        mp4: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm',
        mp3: 'audio/mpeg',
        ogg: 'audio/ogg',
        opus: 'audio/ogg',
        m4a: 'audio/mp4',
        wav: 'audio/wav',
        pdf: 'application/pdf',
      };
      const resolvedMime = file.type || extMimeMap[extFromName] || undefined;

      const res = await apiFetch<{ url: string; filename: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: resolvedMime,
          dataBase64,
        }),
      });
      onChange(res.url, res.filename || file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar arquivo.');
    } finally {
      setUploading(false);
    }
  }

  async function startRecording() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blobMime = recorder.mimeType || 'audio/webm';
        const baseMime = blobMime.split(';')[0];
        const ext = baseMime.includes('ogg') ? 'ogg' : baseMime.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type: baseMime });
        const file = new File([blob], `gravacao-${Date.now()}.${ext}`, { type: baseMime });
        await uploadFile(file);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Permissão de microfone negada ou indisponível neste navegador.');
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  const safeUrl = sanitizeImageUrl(value);
  const isAudioKind = kind === 'audio' || kind === 'ptt';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-400">
          {label || LABEL_BY_KIND[kind]}
        </span>
        <button
          type="button"
          onClick={() => setShowUrlInput((prev) => !prev)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition hover:text-zinc-300"
        >
          <Link2 className="h-3 w-3" />
          {showUrlInput ? 'Ocultar link externo' : 'Usar link externo'}
        </button>
      </div>

      {value ? (
        <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
          {kind === 'image' && safeUrl && (
            <img
              src={safeUrl}
              alt="Mídia enviada"
              referrerPolicy="no-referrer"
              className="h-12 w-12 shrink-0 rounded-lg border border-zinc-800 object-cover"
            />
          )}
          {kind === 'document' && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-sky-400">
              <FileText className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-xs font-medium text-zinc-200">
              {fileName || value.split('/').pop() || 'Mídia anexada'}
            </p>
            {isAudioKind && safeUrl && (
              <audio src={safeUrl} controls className="h-8 w-full max-w-xs" />
            )}
            <p className="truncate text-[10px] text-emerald-400">Pronto para envio</p>
          </div>
          <button
            type="button"
            onClick={() => onChange('', '')}
            title="Remover mídia"
            className="shrink-0 rounded-lg border border-zinc-800 p-2 text-zinc-400 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void uploadFile(file);
          }}
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition ${
            dragOver
              ? 'border-emerald-500 bg-emerald-500/10'
              : 'border-zinc-700 bg-zinc-950/60 hover:border-zinc-600'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT_BY_KIND[kind]}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={uploading || recording}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5 text-emerald-400" />
              {uploading ? 'Enviando...' : 'Escolher arquivo'}
            </button>

            {isAudioKind && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => (recording ? stopRecording() : void startRecording())}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                  recording
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                }`}
              >
                {recording ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    Parar gravação
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    Gravar áudio
                  </>
                )}
              </button>
            )}
          </div>
          <p className="text-[11px] text-zinc-500">
            Máximo 15 MB · {kind === 'image' ? 'JPG, PNG, WebP ou GIF' : kind === 'video' ? 'MP4 ou WebM' : kind === 'document' ? 'PDF' : 'OGG, MP3, M4A ou WAV'}
          </p>
        </div>
      )}

      {showUrlInput && (
        <input
          type="url"
          value={value}
          onChange={(e) => onChange(e.target.value, '')}
          placeholder="https://exemplo.com/arquivo"
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
        />
      )}

      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
