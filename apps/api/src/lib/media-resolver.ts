import fs from 'node:fs/promises';
import path from 'node:path';
import { isValidHttpUrl } from './url-safety.js';

export const UPLOAD_PATH_REGEX = /^\/api\/uploads\/([0-9a-f-]{36}\.[a-z0-9]{2,5})$/i;

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
};

/**
 * Accepts only safe http(s) URLs or verified internal `/api/uploads/<uuid>.<ext>` paths.
 */
export function isAllowedMediaRef(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (UPLOAD_PATH_REGEX.test(trimmed)) return true;
  return isValidHttpUrl(trimmed);
}

/**
 * Resolves internal `/api/uploads/...` paths and data URIs into raw base64 so
 * containerized providers (e.g. Evolution API) never fail fetching relative paths.
 */
export async function resolveMediaForProvider(fileUrl: string): Promise<{
  source: string;
  mimeType?: string;
  fileName?: string;
}> {
  const trimmed = fileUrl.trim();
  if (!trimmed) {
    return { source: '' };
  }

  const uploadMatch = UPLOAD_PATH_REGEX.exec(trimmed);
  if (uploadMatch) {
    const safeName = path.basename(uploadMatch[1]);
    const targetPath = path.resolve(UPLOAD_DIR, safeName);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      throw new Error('Caminho de mídia inválido.');
    }
    const buffer = await fs.readFile(targetPath);
    const ext = path.extname(safeName).toLowerCase();
    return {
      source: buffer.toString('base64'),
      mimeType: EXT_TO_MIME[ext] || 'application/octet-stream',
      fileName: safeName,
    };
  }

  const dataUriMatch = /^data:([^;,]+);base64,(.+)$/is.exec(trimmed);
  if (dataUriMatch) {
    return {
      source: dataUriMatch[2].trim(),
      mimeType: dataUriMatch[1].trim().toLowerCase(),
    };
  }

  return { source: trimmed };
}
