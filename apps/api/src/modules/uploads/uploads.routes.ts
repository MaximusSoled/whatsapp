import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.guard.js';

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB decoded limit
const SAFE_FILENAME_REGEX = /^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i;

export const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'application/pdf': '.pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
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

const uploadSchema = z.object({
  filename: z.string().max(200).optional(),
  mimeType: z.string().max(100).optional(),
  dataBase64: z.string().min(1),
});

/**
 * Verifies file magic bytes match the declared MIME type to prevent MIME spoofing
 * (e.g., uploading HTML/SVG/JS disguised as image/jpeg).
 */
export function matchesMagicBytes(mimeType: string, buf: Buffer): boolean {
  if (buf.length < 4) return false;
  switch (mimeType) {
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case 'image/gif':
      return buf.subarray(0, 4).toString('ascii') === 'GIF8';
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/pdf':
      return buf.subarray(0, 4).toString('ascii') === '%PDF';
    case 'audio/ogg':
      return buf.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/wav':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/mpeg':
      return (
        buf.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
      );
    case 'video/mp4':
    case 'audio/mp4':
      return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'video/webm':
    case 'audio/webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    default:
      return false;
  }
}

export function extractDeclaredMime(dataBase64: string, explicitMime?: string): string | null {
  if (explicitMime) {
    return explicitMime.split(';')[0].trim().toLowerCase();
  }
  const match = dataBase64.match(/^data:([^;,]+)[;,]/i);
  return match ? match[1].trim().toLowerCase() : null;
}

export async function uploadsRoutes(app: FastifyInstance) {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });

  app.post(
    '/api/uploads',
    {
      preHandler: [authenticate],
      bodyLimit: 25 * 1024 * 1024,
    },
    async (request, reply) => {
      const parsed = uploadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Arquivo inválido ou vazio' });
      }

      const { filename, mimeType, dataBase64 } = parsed.data;
      const declaredMime = extractDeclaredMime(dataBase64, mimeType);
      if (!declaredMime || !MIME_TO_EXT[declaredMime]) {
        return reply.code(400).send({
          error: `Tipo de arquivo não permitido (${declaredMime || 'desconhecido'}). Permitidos: imagem, áudio, vídeo MP4/WebM e PDF.`,
        });
      }

      const rawBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
      const buffer = Buffer.from(rawBase64, 'base64');

      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return reply.code(400).send({
          error: `Arquivo fora do limite permitido (máx ${MAX_UPLOAD_BYTES / (1024 * 1024)}MB).`,
        });
      }

      if (!matchesMagicBytes(declaredMime, buffer)) {
        return reply.code(400).send({
          error: 'Conteúdo do arquivo não corresponde ao tipo MIME informado.',
        });
      }

      const safeExt = MIME_TO_EXT[declaredMime];
      const storedName = `${crypto.randomUUID()}${safeExt}`;
      const targetPath = path.resolve(UPLOAD_DIR, storedName);
      if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
        return reply.code(400).send({ error: 'Caminho de arquivo inválido.' });
      }

      await fs.writeFile(targetPath, buffer);

      return reply.code(201).send({
        url: `/api/uploads/${storedName}`,
        filename: filename ? path.basename(filename) : storedName,
        size: buffer.length,
        mimeType: declaredMime,
      });
    },
  );

  app.get('/api/uploads/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    const cleanName = path.basename(filename);

    if (!SAFE_FILENAME_REGEX.test(cleanName)) {
      return reply.code(400).send({ error: 'Nome de arquivo inválido' });
    }

    const filePath = path.resolve(UPLOAD_DIR, cleanName);
    if (!filePath.startsWith(UPLOAD_DIR + path.sep)) {
      return reply.code(400).send({ error: 'Caminho inválido' });
    }

    try {
      await fs.access(filePath);
      const ext = path.extname(cleanName).toLowerCase();
      const mime = EXT_TO_MIME[ext] || 'application/octet-stream';

      reply
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .type(mime);

      return reply.send(createReadStream(filePath));
    } catch {
      return reply.code(404).send({ error: 'Arquivo não encontrado' });
    }
  });
}
