'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Link2, Mic, Pause, Play, Square, Trash2, UploadCloud } from 'lucide-react';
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

const WAVE_BARS = [
  6, 12, 18, 10, 20, 14, 22, 11, 16, 8, 15, 21, 13, 9, 19, 14, 10, 17, 12, 8, 14, 18, 11, 7,
];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function MediaUploadField({
  kind,
  value,
  fileName,
  onChange,
  label,
}: MediaUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [error, setError] = useState('');

  // Clean up audio element, MediaRecorder, and microphone stream on unmount
  useEffect(() => {
    return () => {
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Reset playback state when media URL changes
  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [value]);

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
      streamRef.current = stream;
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
        streamRef.current = null;
        if (recTimerRef.current) {
          clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        const blobMime = recorder.mimeType || 'audio/webm';
        const baseMime = blobMime.split(';')[0];
        const ext = baseMime.includes('ogg') ? 'ogg' : baseMime.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type: baseMime });
        if (blob.size > 0) {
          const file = new File([blob], `gravacao-${Date.now()}.${ext}`, { type: baseMime });
          await uploadFile(file);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecSeconds(0);
      setRecording(true);
      recTimerRef.current = setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Permissão de microfone negada ou indisponível neste navegador.');
    }
  }

  function stopRecording(cancel = false) {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (cancel) {
      chunksRef.current = [];
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    setRecSeconds(0);
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }

  function seekToBar(barIdx: number) {
    const el = audioRef.current;
    if (!el || !duration) return;
    el.currentTime = ((barIdx + 0.5) / WAVE_BARS.length) * duration;
    setCurrentTime(el.currentTime);
  }

  const safeUrl = sanitizeImageUrl(value);
  const isAudioKind = kind === 'audio' || kind === 'ptt';
  const progressPct = duration > 0 ? Math.min(1, currentTime / duration) : 0;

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
        isAudioKind && safeUrl ? (
          <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2.5">
            <audio
              ref={audioRef}
              src={safeUrl}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = (e.currentTarget as HTMLAudioElement).duration;
                if (Number.isFinite(d)) setDuration(d);
              }}
              onTimeUpdate={(e) => setCurrentTime((e.currentTarget as HTMLAudioElement).currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => {
                setPlaying(false);
                setCurrentTime(0);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={togglePlay}
              title={playing ? 'Pausar' : 'Ouvir'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 transition hover:bg-emerald-400"
            >
              {playing ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              )}
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex h-6 items-center gap-[3px]">
                {WAVE_BARS.map((h, i) => {
                  const filled = i / WAVE_BARS.length <= progressPct && progressPct > 0;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => seekToBar(i)}
                      aria-label={`Ir para ${Math.round((i / WAVE_BARS.length) * 100)}%`}
                      style={{ height: `${h}px` }}
                      className={`w-[3px] shrink-0 rounded-full transition-colors ${
                        filled ? 'bg-emerald-400' : 'bg-zinc-700 hover:bg-zinc-500'
                      }`}
                    />
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                <span className="truncate">{fileName || value.split('/').pop() || 'Áudio pronto'}</span>
                <span className="shrink-0 font-mono tabular-nums text-zinc-400">
                  {playing || currentTime > 0 ? `${fmtTime(currentTime)} / ` : ''}
                  {duration > 0 ? fmtTime(duration) : '—'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                audioRef.current?.pause();
                onChange('', '');
              }}
              title="Remover áudio"
              className="shrink-0 rounded-lg border border-zinc-800 p-2 text-zinc-400 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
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
        )
      ) : recording ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-rose-500" />
            <span className="font-mono text-xs font-semibold tabular-nums text-rose-200">
              {fmtTime(recSeconds)}
            </span>
            <span className="truncate text-[11px] text-rose-200/80">Gravando áudio...</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => stopRecording(true)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => stopRecording(false)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              Parar
            </button>
          </div>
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
            {isAudioKind && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => void startRecording()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Mic className="h-3.5 w-3.5" />
                Gravar áudio
              </button>
            )}
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
            >
              <UploadCloud className="h-3.5 w-3.5 text-emerald-400" />
              {uploading ? 'Enviando...' : 'Escolher arquivo'}
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">
            Máximo 15 MB ·{' '}
            {kind === 'image'
              ? 'JPG, PNG, WebP ou GIF'
              : kind === 'video'
                ? 'MP4 ou WebM'
                : kind === 'document'
                  ? 'PDF'
                  : 'OGG, MP3, M4A ou WAV'}
          </p>
        </div>
      )}

      {showUrlInput && (
        <input
          type="text"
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
