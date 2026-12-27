import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FastifyRequest } from 'fastify';
import {
  ALLOWED_PROJECT_COLORS,
  extractRequestedProjectId,
  isValidUuid,
  PROJECT_HEADER,
  slugifyProjectName,
} from './project-context.js';

function makeRequest(headers: Record<string, unknown> = {}, query: Record<string, unknown> = {}): FastifyRequest {
  return { headers, query } as unknown as FastifyRequest;
}

describe('projects isolation helpers (MUST-16)', () => {
  describe('slugifyProjectName', () => {
    it('normalizes accents, uppercase, spaces, and punctuation', () => {
      assert.equal(slugifyProjectName('Cliente Áurea & Cia!'), 'cliente-aurea-cia');
      assert.equal(slugifyProjectName('  Lançamento 2026 — VIP  '), 'lancamento-2026-vip');
    });

    it('falls back to "projeto" for empty or symbol-only input', () => {
      assert.equal(slugifyProjectName(''), 'projeto');
      assert.equal(slugifyProjectName('   !!!   '), 'projeto');
    });

    it('truncates slugs to at most 48 characters', () => {
      const longName = 'Projeto Muito Grande Para Testar O Limite De Caracteres Do Slug 1234567890';
      const slug = slugifyProjectName(longName);
      assert.ok(slug.length <= 48);
      assert.ok(slug.length > 0);
      assert.equal(slug.endsWith('-'), false);
    });
  });

  describe('extractRequestedProjectId', () => {
    it('prioritizes x-project-id header over query parameter', () => {
      const req = makeRequest(
        { [PROJECT_HEADER]: ' 11111111-1111-4111-8111-111111111111 ' },
        { projectId: '22222222-2222-4222-8222-222222222222' },
      );
      assert.deepEqual(extractRequestedProjectId(req), {
        provided: true,
        value: '11111111-1111-4111-8111-111111111111',
      });
    });

    it('uses first value when header is an array', () => {
      const req = makeRequest({
        [PROJECT_HEADER]: ['aaa', 'bbb'],
      });
      assert.deepEqual(extractRequestedProjectId(req), { provided: true, value: 'aaa' });
    });

    it('ignores blank header and falls back to query projectId', () => {
      const req = makeRequest(
        { [PROJECT_HEADER]: '   ' },
        { projectId: ' 22222222-2222-4222-8222-222222222222 ' },
      );
      assert.deepEqual(extractRequestedProjectId(req), {
        provided: true,
        value: '22222222-2222-4222-8222-222222222222',
      });
    });

    it('returns provided: false when header and query are blank or missing', () => {
      assert.deepEqual(extractRequestedProjectId(makeRequest()), { provided: false, value: null });
      assert.deepEqual(extractRequestedProjectId(makeRequest({ [PROJECT_HEADER]: '' }, { projectId: '  ' })), {
        provided: false,
        value: null,
      });
    });
  });

  describe('ALLOWED_PROJECT_COLORS (NO-02)', () => {
    it('excludes forbidden purple, violet, fuchsia, and pink colors', () => {
      assert.ok(ALLOWED_PROJECT_COLORS.length > 0);
      assert.ok(ALLOWED_PROJECT_COLORS.includes('emerald'));
      for (const color of ALLOWED_PROJECT_COLORS) {
        assert.equal(/(purple|violet|fuchsia|pink)/i.test(color), false, `Forbidden color found: ${color}`);
      }
    });
  });

  describe('isValidUuid', () => {
    it('accepts valid UUIDs and rejects malformed values', () => {
      assert.equal(isValidUuid('11111111-1111-4111-8111-111111111111'), true);
      assert.equal(isValidUuid(' 11111111-1111-4111-8111-111111111111 '), true);
      assert.equal(isValidUuid('not-a-uuid'), false);
      assert.equal(isValidUuid(''), false);
    });
  });
});
