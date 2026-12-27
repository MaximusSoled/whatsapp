import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyRequest } from 'fastify';
import {
  ALLOWED_PROJECT_COLORS,
  PROJECT_HEADER,
  extractRequestedProjectId,
  isValidUuid,
  slugifyProjectName,
} from './project-context.js';

function fakeRequest(
  headers: Record<string, string | string[] | undefined> = {},
  query?: Record<string, unknown>,
): FastifyRequest {
  return { headers, query } as unknown as FastifyRequest;
}

describe('project-context', () => {
  it('validates UUIDs strictly', () => {
    assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(isValidUuid('550E8400-E29B-41D4-A716-446655440000'), true);
    assert.equal(isValidUuid('  550e8400-e29b-41d4-a716-446655440000  '), true);
    assert.equal(isValidUuid(''), false);
    assert.equal(isValidUuid('not-a-uuid'), false);
    assert.equal(isValidUuid('550e8400-e29b-41d4-a716-44665544000'), false);
    assert.equal(isValidUuid('550e8400-e29b-41d4-a716-44665544000g'), false);
  });

  it('slugifies project names removing accents, punctuation and falling back safely', () => {
    assert.equal(slugifyProjectName('Cliente Alfa & Beta!'), 'cliente-alfa-beta');
    assert.equal(slugifyProjectName('  Lançamento Saúde 360º  '), 'lancamento-saude-360');
    assert.equal(slugifyProjectName('!!!'), 'projeto');
    assert.equal(slugifyProjectName(''), 'projeto');
    assert.equal(slugifyProjectName('a'.repeat(80)).length, 48);
  });

  it('keeps ALLOWED_PROJECT_COLORS compliant with Obsidian + emerald palette (NO-02)', () => {
    assert.ok(ALLOWED_PROJECT_COLORS.length > 0);
    assert.ok(ALLOWED_PROJECT_COLORS.includes('emerald'));
    const forbidden = ['purple', 'violet', 'fuchsia', 'pink'];
    for (const color of ALLOWED_PROJECT_COLORS) {
      assert.equal(
        forbidden.some((bad) => color.toLowerCase().includes(bad)),
        false,
        `Forbidden color found in ALLOWED_PROJECT_COLORS: ${color}`,
      );
    }
  });

  it('extracts requested project ID from header or query with header precedence', () => {
    assert.deepEqual(extractRequestedProjectId(fakeRequest()), {
      provided: false,
      value: null,
    });

    assert.deepEqual(extractRequestedProjectId(fakeRequest({ [PROJECT_HEADER]: '   ' }, { projectId: '' })), {
      provided: false,
      value: null,
    });

    const headerId = '550e8400-e29b-41d4-a716-446655440000';
    const queryId = '11111111-1111-1111-1111-111111111111';

    assert.deepEqual(
      extractRequestedProjectId(fakeRequest({ [PROJECT_HEADER]: `  ${headerId}  ` }, { projectId: queryId })),
      { provided: true, value: headerId },
    );

    assert.deepEqual(
      extractRequestedProjectId(fakeRequest({ [PROJECT_HEADER]: [headerId, queryId] })),
      { provided: true, value: headerId },
    );

    assert.deepEqual(
      extractRequestedProjectId(fakeRequest({}, { projectId: `  ${queryId}  ` })),
      { provided: true, value: queryId },
    );
  });
});
