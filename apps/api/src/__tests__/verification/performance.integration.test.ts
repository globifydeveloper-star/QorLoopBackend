import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHarness, type Harness } from '../harness.js';
import { processUpload } from '../../../../worker/src/process-upload.js';
import { applyUpload } from '../../../../worker/src/apply-upload.js';
import { recomputeRecon } from '../../../../worker/src/recompute-recon.js';
import { generateFile } from '../../../../worker/src/generate-file.js';
import { ERP_MAPPING, TALABAT_MAPPING, erpFile, talabatFile, largeDataset } from './datasets.js';
import { computeExpected, expectedFile } from './expected.js';
import { pipeline } from './pipeline.js';

/**
 * Step 6: 25,000 and 50,000 products on REAL PostgreSQL (TEST_DATABASE_URL, via scripts/test-real-postgres.mjs).
 * Times every phase and checks the counts against the reference calculator. Writes .cache/verification/performance.json.
 */
const realPostgres = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let h: Harness;
let p: ReturnType<typeof pipeline>;
const results: Record<string, unknown> = {};

realPostgres('performance on real PostgreSQL', () => {
  beforeAll(async () => {
    h = await createHarness();
    p = pipeline(h);
    h.queue.handler = job => processUpload(p.deps(), job).then(() => undefined);
    h.queue.applyHandler = job => applyUpload({ ...p.deps(), recon: h.recon }, job).then(() => undefined);
    h.recon.handler = job => recomputeRecon(p.deps(), job);
    h.generatedFiles.handler = job => generateFile(p.deps(), job);
  }, 120_000);
  afterAll(async () => {
    mkdirSync('.cache/verification', { recursive: true });
    writeFileSync('.cache/verification/performance.json', JSON.stringify(results, null, 1));
    await h?.recon.drain();
    await h?.close();
  });

  for (const n of [25_000, 50_000]) {
    it(`${n.toLocaleString('en')} products: upload, apply, recon and generated files`, async () => {
      const ds = largeDataset(n);
      const t: Record<string, number> = {};
      results[`n${n}`] = { timingsMs: t }; // kept even if a later step fails
      const store = await h.createOwner(ds.slug);
      const manager = await h.member(store, 'catalogue_manager');
      const time = async <T>(name: string, fn: () => Promise<T>) => { const s = Date.now(); const r = await fn(); t[name] = Date.now() - s; return r; };

      const erpBytes = await time('build ERP xlsx (test only)', () => erpFile(ds.erp));
      const erp = await time('ERP upload: create, store, complete, map, process, review', () => p.upload(store, manager, 'erp', erpBytes, ERP_MAPPING));
      expect(erp.status).toBe('needs_review');
      await time('ERP apply (incl. queued recompute)', () => p.apply(store, manager, erp));
      const tBytes = await time('build Talabat xlsx (test only)', () => talabatFile(ds.talabat!));
      const tal = await time('Talabat upload: process and review', () => p.upload(store, manager, 'talabat', tBytes, TALABAT_MAPPING));
      expect(tal.status).toBe('needs_review');
      await time('Talabat apply (incl. queued recompute)', () => p.apply(store, manager, tal));
      await time('recompute, nothing changed', () => recomputeRecon(p.deps(), { tenantId: store.id, reason: 'manual' }));
      // every price moves: the slow case of ADR 009
      await h.fixture.prisma.pricingSettings.upsert({ where: { tenantId: store.id }, create: { tenantId: store.id, defaultRuleMode: 'percent', defaultRuleValue: 10 }, update: { defaultRuleMode: 'percent', defaultRuleValue: 10 } });
      await time('recompute, default rule changed (every price moves)', () => recomputeRecon(p.deps(), { tenantId: store.id, reason: 'manual' }));
      await h.fixture.prisma.pricingSettings.update({ where: { tenantId: store.id }, data: { defaultRuleMode: 'same', defaultRuleValue: 0 } });
      await time('recompute, default rule back', () => recomputeRecon(p.deps(), { tenantId: store.id, reason: 'manual' }));
      await time('GET /api/recon/summary', () => h.request('GET', '/api/recon/summary', store, manager));
      await time('GET /api/recon/rows (first page)', () => h.request('GET', '/api/recon/rows?marketplaceId=talabat', store, manager));
      await time('GET /api/marketplace-values/review', () => h.request('GET', '/api/marketplace-values/review?marketplaceId=talabat', store, manager));
      const files: Record<string, { ms: number; rows: number }> = {};
      const run = { store, manager, now: new Date() };
      for (const kind of ['price', 'stock', 'stock_price'] as const) for (const scope of ['mismatches', 'all'] as const) {
        const s = Date.now();
        const out = await p.generate(store, manager, 'talabat', kind, scope);
        files[`${kind}/${scope}`] = { ms: Date.now() - s, rows: out.rows.length };
      }
      // accuracy at scale: counts and file rows against the reference
      const e = computeExpected(ds, run.now);
      const recon = await p.readRecon(store.id);
      const actual = { rows: recon.length, notListed: recon.filter(r => r.status === 'not_listed').length, price: recon.filter(r => r.priceMismatch).length,
        stock: recon.filter(r => r.stockIssue).length, inSync: recon.filter(r => r.status === 'in_sync').length };
      const tr = e.recon.filter(r => r.marketplaceId === 'talabat');
      const expected = { rows: tr.length, notListed: tr.filter(r => r.status === 'not_listed').length, price: tr.filter(r => r.priceMismatch).length,
        stock: tr.filter(r => r.stockIssue).length, inSync: tr.filter(r => r.status === 'in_sync').length };
      const fileRows = Object.fromEntries(Object.keys(files).map(k => { const [kind, scope] = k.split('/') as ['price', 'mismatches']; return [k, expectedFile(e, 'talabat', kind, scope).rows.length]; }));
      results[`n${n}`] = { timingsMs: t, filesMs: files, counts: { expected, actual }, fileRows: { expected: fileRows, actual: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.rows])) } };
      expect(actual).toEqual(expected);
      expect(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.rows]))).toEqual(fileRows);
    }, 1_800_000);
  }
});
