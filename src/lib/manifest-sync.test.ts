import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildManifest } from '../../shared/manifest';

const block = (f: string) => /\/\/ <builder>([\s\S]*?)\/\/ <\/builder>/.exec(readFileSync(f, 'utf8'))![1];

describe('web app manifests', () => {
  it('the Vercel function and the local dev server build manifests with the same code', () => {
    expect(block('api/manifest.ts')).toBe(block('shared/manifest.ts'));
  });
  it('gives every app its own address, scope and icons', () => {
    const apps = (['admin', 'staff', 'parent', 'student'] as const).map((a) => buildManifest(a, { name: 'Sample School', brand_primary: '#123456' }));
    expect(new Set(apps.map((m) => m.scope)).size).toBe(4);
    expect(new Set(apps.map((m) => m.icons[0].src)).size).toBe(4);
    expect(apps[0].name).toBe('Gradeva Admin');
    expect(apps[2].name).toBe('Sample School Parents');
    expect(apps[2].theme_color).toBe('#123456');
    expect(apps.every((m) => m.icons.some((i) => i.sizes === '512x512'))).toBe(true);
  });
  it('carries the school in start_url so an installed app opens its own school', () => {
    const m = buildManifest('staff', { name: 'Caritas Secondary School', slug: 'caritas-secondary' });
    expect(m.start_url).toBe('/staff/?school=caritas-secondary');
    expect(m.id).toBe(m.start_url);
    expect(m.scope).toBe('/staff/');
    expect(buildManifest('admin', { name: 'X', slug: 'caritas-secondary' }).start_url).toBe('/admin/');
  });
  it('falls back to plain Gradeva apps when no school is known', () => {
    expect(buildManifest('parent', null).name).toBe('Gradeva Parents');
  });
});
