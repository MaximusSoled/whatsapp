import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_TAG_COLORS,
  createTagSchema,
  mergeProjectTagsWithContacts,
  normalizeTagName,
  removeTagFromList,
  renameTagInList,
} from './tags.service.js';

describe('TagsService', () => {
  it('normalizes tag names and enforces allowed Obsidian palette colors (NO-02)', () => {
    assert.equal(normalizeTagName('  Cliente   VIP  '), 'cliente vip');
    assert.equal(ALLOWED_TAG_COLORS.includes('purple' as never), false);
    assert.equal(ALLOWED_TAG_COLORS.includes('violet' as never), false);
    assert.equal(ALLOWED_TAG_COLORS.includes('pink' as never), false);

    const ok = createTagSchema.safeParse({ name: '  Aluna   Pro ', color: 'emerald' });
    assert.equal(ok.success, true);
    if (ok.success) {
      assert.equal(ok.data.name, 'Aluna Pro');
      assert.equal(ok.data.color, 'emerald');
    }

    const badColor = createTagSchema.safeParse({ name: 'Teste', color: 'purple' });
    assert.equal(badColor.success, false);
  });

  it('merges catalog tags with tags found on contacts and counts unique leads per tag', () => {
    const now = new Date('2026-12-29T00:00:00.000Z');
    const merged = mergeProjectTagsWithContacts(
      [
        {
          id: 't1',
          projectId: 'p1',
          name: 'VIP',
          normalizedName: 'vip',
          color: 'emerald',
          description: 'Clientes VIP',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 't2',
          projectId: 'p1',
          name: 'Comprador',
          normalizedName: 'comprador',
          color: 'teal',
          description: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      [
        ['vip', 'VIP', 'interessado'],
        ['vip', 'comprador'],
        ['Interessado', 'lead-quente'],
      ],
    );

    const vip = merged.find((t) => t.normalizedName === 'vip');
    const comp = merged.find((t) => t.normalizedName === 'comprador');
    const inter = merged.find((t) => t.normalizedName === 'interessado');
    assert.equal(vip?.leadsCount, 2);
    assert.equal(vip?.inCatalog, true);
    assert.equal(comp?.leadsCount, 1);
    assert.equal(inter?.leadsCount, 2);
    assert.equal(inter?.inCatalog, false);
    assert.equal(inter?.color, 'zinc');
  });

  it('renames and removes tags case-insensitively without duplicates', () => {
    assert.deepEqual(
      renameTagInList(['VIP', 'antiga', 'Antiga'], 'antiga', 'Nova'),
      ['VIP', 'Nova'],
    );
    assert.deepEqual(
      removeTagFromList(['VIP', 'Antiga', 'outra'], 'antiga'),
      ['VIP', 'outra'],
    );
  });
});
