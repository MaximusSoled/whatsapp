import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { authenticate } from '../auth/auth.guard.js';

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');

const MIME_TO_EXT: Record<string, string> = {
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
  'application/pdf': '.pdf',
};

const EXT_TO_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(MIME_TO_EXT).map(([m, e]) => [e, m]),
);

export async function uploadsRoutes(app: FastifyInstance) {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });

  app.post('/api/uploads', { preHandler: [authenticate] }, async (request, reply) => {
    const body = (request.body || {}) as {
      filename?: string;
      mimeType?: string;
      dataBase64?: string;
    };

    if (!body.dataBase64) {
      return reply.code(400).send({ error: 'Arquivo vazio' });
    }

    const rawBase64 = body.dataBase64.includes(',')
      ? body.dataBase64.split(',')[1]
      : body.dataBase64;
    const buffer = Buffer.from(rawBase64, 'base64');

    const safeExt =
      (body.mimeType && MIME_TO_EXT[body.mimeType]) ||
      path.extname(body.filename || '') ||
      '.bin';
    const storedName = `${crypto.randomUUID()}${safeExt}`;

    await fs.writeFile(path.join(UPLOAD_DIR, storedName), buffer);

    return reply.code(201).send({
      url: `/api/uploads/${storedName}`,
      filename: body.filename || storedName,
      size: buffer.length,
    });
  });

  app.get('/api/uploads/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    const cleanName = path.basename(filename);
    const filePath = path.join(UPLOAD_DIR, cleanName);

    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(cleanName).toLowerCase();
      const mime = EXT_TO_MIME[ext] || 'application/octet-stream';
      return reply.type(mime).send(data);
    } catch {
      return reply.code(404).send({ error: 'Arquivo não encontrado' });
    }
  });
}
