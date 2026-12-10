import { describe, expect, it } from '@jest/globals';
import { planErpApply, planListingApply, productProblem, type ApplyProduct } from '../upload/apply.js';
import type { ErpRow, MarketplaceRow } from '../upload/validate.js';

const product = (o: Partial<ApplyProduct> = {}): ApplyProduct => ({
  id: 'p1', normalizedBarcode: '111', sku: 'S1', nameEn: 'Laban', nameAr: null, brand: 'B', erpCategory: 'Dairy',
  erpPrice: 1.5, costPrice: 1, erpStock: 5, erpNegativeStock: null, erpActive: true, inLatestErpFile: true, ...o,
});
const row = (o: Partial<ErpRow> = {}): ErpRow => ({ rowNumber: 2, barcode: '111', nameEn: 'Laban', price: 1.5, stock: 5, active: true, ...o });
const required = ['barcode', 'nameEn', 'price', 'stock'];

describe('planErpApply', () => {
  it('creates unknown barcodes with the given status and leaves unchanged products alone', () => {
    const plan = planErpApply([row(), row({ barcode: '222', nameEn: 'Milk', nameAr: 'حليب' })], [product()], required, 'new');
    expect(plan.create).toEqual([{ normalizedBarcode: '222', sku: null, nameEn: 'Milk', nameAr: 'حليب', brand: null, erpCategory: null, erpPrice: 1.5, costPrice: null, erpStock: 5, erpNegativeStock: null, erpActive: true, status: 'new', rowNumber: 2 }]);
    expect(plan.update).toEqual([]);
    expect(plan.changes).toEqual([]);
    expect(plan.barcodes).toEqual(['111', '222']);
  });

  it('only writes mapped columns: an unmapped column keeps its value, a mapped empty cell clears it', () => {
    const plan = planErpApply([row({ brand: undefined, cost: undefined })], [product()], [...required, 'brand'], 'new');
    expect(plan.changes).toEqual([{ productId: 'p1', field: 'brand', old: 'B', new: null, rowNumber: 2, barcode: '111' }]);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'p1', brand: null, costPrice: 1, sku: 'S1' })]);
  });

  it('fills nameAr only when empty, re-marks a product as in the file, and compares money at 3 decimals', () => {
    const plan = planErpApply(
      [row({ nameAr: 'لبن', price: 1.5004 }), row({ barcode: '333', nameAr: 'new name' })],
      [product({ inLatestErpFile: false }), product({ id: 'p3', normalizedBarcode: '333', nameAr: 'kept' })],
      [...required, 'nameAr'], 'new',
    );
    expect(plan.changes).toEqual([
      { productId: 'p1', field: 'nameAr', old: null, new: 'لبن', rowNumber: 2, barcode: '111' },
      { productId: 'p1', field: 'inLatestErpFile', old: false, new: true, rowNumber: 2, barcode: '111' },
    ]);
    expect(plan.update.map(u => u.id)).toEqual(['p1']);
  });
});

describe('planErpApply keeps a negative ERP stock beside erpStock 0 (negative inventory)', () => {
  const negative = (stock: number) => row({ stock: 0, negativeStockClamped: true, negativeStock: stock });

  it('a new product: erpStock 0 and the ERP value in erpNegativeStock', () => {
    const plan = planErpApply([negative(-7)], [], required, 'active');
    expect(plan.create).toEqual([expect.objectContaining({ erpStock: 0, erpNegativeStock: -7 })]);
    expect(plan.skipped).toEqual([]);
  });

  it('an existing product going below 0: one stock change row (5 -> 0), the value written without its own change row', () => {
    const plan = planErpApply([negative(-3)], [product()], required, 'new');
    expect(plan.changes).toEqual([{ productId: 'p1', field: 'erpStock', old: 5, new: 0, rowNumber: 2, barcode: '111' }]);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'p1', erpStock: 0, erpNegativeStock: -3 })]);
  });

  it('still below 0 by a different amount: updated with no change row; the same amount: left alone', () => {
    const moved = planErpApply([negative(-9)], [product({ erpStock: 0, erpNegativeStock: -3 })], required, 'new');
    expect(moved.changes).toEqual([]);
    expect(moved.update).toEqual([expect.objectContaining({ id: 'p1', erpNegativeStock: -9 })]);
    const same = planErpApply([negative(-3)], [product({ erpStock: 0, erpNegativeStock: -3 })], required, 'new');
    expect(same.update).toEqual([]);
  });

  it('back to 0 or more clears it; a staged row without the value (before it was recorded) clears it too', () => {
    const back = planErpApply([row({ stock: 4 })], [product({ erpStock: 0, erpNegativeStock: -3 })], required, 'new');
    expect(back.update).toEqual([expect.objectContaining({ id: 'p1', erpStock: 4, erpNegativeStock: null })]);
    const legacy = planErpApply([row({ stock: 0, negativeStockClamped: true })], [product({ erpStock: 0, erpNegativeStock: -3 })], required, 'new');
    expect(legacy.update).toEqual([expect.objectContaining({ erpNegativeStock: null })]);
  });

  it('stock not mapped: the stored value is left alone', () => {
    const plan = planErpApply([negative(-9)], [product({ erpStock: 0, erpNegativeStock: -3 })], ['barcode', 'nameEn', 'price'], 'new');
    expect(plan.update).toEqual([]);
  });

  it('productProblem refuses what CHECK product_erp_negative_stock_valid refuses', () => {
    const ok = { normalizedBarcode: '1', nameEn: 'A', erpPrice: 1, costPrice: null, erpStock: 0 };
    expect(productProblem({ ...ok, erpNegativeStock: -1 })).toBeNull();
    expect(productProblem({ ...ok, erpNegativeStock: null })).toBeNull();
    expect(productProblem({ ...ok, erpNegativeStock: 0 })).toBe('Negative stock must be a whole number below 0');
    expect(productProblem({ ...ok, erpNegativeStock: -1.5 })).toBe('Negative stock must be a whole number below 0');
  });
});

describe('planErpApply skips rows the database would refuse', () => {
  it('a negative cost staged before validation ignored it: blank on a new product, existing cost kept, nothing skipped', () => {
    const plan = planErpApply(
      [row({ barcode: '6291069207200', cost: -42.8 }), row({ cost: -1, price: 2 })],
      [product()], [...required, 'cost'], 'active',
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.create).toEqual([expect.objectContaining({ normalizedBarcode: '6291069207200', costPrice: null })]);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'p1', erpPrice: 2, costPrice: 1 })]);
    expect(plan.changes.map(c => c.field)).toEqual(['erpPrice']);
  });

  it('each CHECK constraint and column limit: the row is skipped with its row number and a reason, the rest still applies', () => {
    const plan = planErpApply([
      row({ rowNumber: 2, barcode: '0123' }),
      row({ rowNumber: 3, barcode: '12a' }),
      row({ rowNumber: 4, barcode: '444', price: -1 }),
      row({ rowNumber: 5, barcode: '555', price: 1e12 }),
      row({ rowNumber: 6, barcode: '666', stock: -3 }),
      row({ rowNumber: 7, barcode: '777', stock: 1.5 }),
      row({ rowNumber: 8, barcode: '888', nameEn: '' }),
      row({ rowNumber: 9, price: 1e12 }), // an update of p1
      row({ rowNumber: 10, barcode: '999' }),
    ], [product()], required, 'new');
    expect(plan.skipped).toEqual([
      { rowNumber: 2, reason: 'Barcode must be digits only and not start with 0' },
      { rowNumber: 3, reason: 'Barcode must be digits only and not start with 0' },
      { rowNumber: 4, reason: 'Price must be 0 or more and below 1,000,000,000' },
      { rowNumber: 5, reason: 'Price must be 0 or more and below 1,000,000,000' },
      { rowNumber: 6, reason: 'Stock must be a whole number, 0 or more' },
      { rowNumber: 7, reason: 'Stock must be a whole number, 0 or more' },
      { rowNumber: 8, reason: 'Product name is empty' },
      { rowNumber: 9, reason: 'Price must be 0 or more and below 1,000,000,000' },
    ]);
    expect(plan.create.map(c => c.normalizedBarcode)).toEqual(['999']);
    // a skipped update writes nothing and records no change
    expect(plan.update).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it('productProblem mirrors product_status_valid and product_money_valid on cost', () => {
    const ok = { normalizedBarcode: '1', nameEn: 'A', erpPrice: 0, costPrice: null, erpStock: 0 };
    expect(productProblem(ok)).toBeNull();
    expect(productProblem({ ...ok, costPrice: 0 })).toBeNull();
    expect(productProblem({ ...ok, costPrice: -0.001 })).toBe('Cost must be 0 or more and below 1,000,000,000');
    expect(productProblem({ ...ok, status: 'archived' })).toBe('Product status is not valid');
    expect(productProblem({ ...ok, status: 'inactive' })).toBeNull();
  });
});

describe('planListingApply', () => {
  const mp = (rowNumber: number, o: Partial<MarketplaceRow> = {}): MarketplaceRow => ({ rowNumber, marketplaceProductId: `K${rowNumber}`, barcodes: ['9'], name: 'n', price: 2, available: true, ...o });
  it('keeps unmatched rows with a null product', () => {
    expect(planListingApply([mp(2, { marketplaceProductId: 'K1', name: '', available: false })], []))
      .toEqual({ listings: [{ marketplaceProductId: 'K1', productId: null, barcodes: ['9'], name: null, price: 2, available: false }], skipped: [], matched: 0, unmatched: 1 });
  });
  it('skips a listing that breaks listing_price_valid or has no ID; skipped rows are not counted as matched or unmatched', () => {
    const plan = planListingApply([mp(2, { price: -1 }), mp(3, { marketplaceProductId: '' }), mp(4)], []);
    expect(plan.listings.map(l => l.marketplaceProductId)).toEqual(['K4']);
    expect(plan.skipped).toEqual([
      { rowNumber: 2, reason: 'Price must be 0 or more and below 1,000,000,000' },
      { rowNumber: 3, reason: 'Marketplace product ID is empty' },
    ]);
    expect([plan.matched, plan.unmatched]).toEqual([0, 1]);
  });
  it('matches against the catalogue it is given, with the review\'s rules: barcodes, then the ID as a barcode, then SKU', () => {
    const catalogue = [
      { id: 'p1', normalizedBarcode: '6281000000011', sku: null },
      { id: 'p2', normalizedBarcode: '6291069207200', sku: 'ITEM-2' },
    ];
    const plan = planListingApply([
      mp(2, { barcodes: ['6281000000011'] }),
      mp(3, { marketplaceProductId: '6291069207200', barcodes: ['1234'] }),
      mp(4, { marketplaceProductId: 'ITEM-2', barcodes: ['1'] }),
      mp(5, { barcodes: ['555'] }),
      mp(6, { marketplaceProductId: '6291069207200', barcodes: [] }), // staged without a barcode: no fallback
    ], catalogue);
    expect(plan.listings.map(l => l.productId)).toEqual(['p1', 'p2', 'p2', null, null]);
    expect([plan.matched, plan.unmatched]).toEqual([3, 2]);
  });
  it('a row matching more than one product is written unmatched and counted, never guessed', () => {
    const twins = [{ id: 'a', normalizedBarcode: '1', sku: null }, { id: 'b', normalizedBarcode: '2', sku: null }];
    const plan = planListingApply([mp(2, { barcodes: ['1', '2'] })], twins);
    expect(plan.listings[0]!.productId).toBeNull();
    expect([plan.matched, plan.unmatched]).toEqual([0, 1]);
  });
});
