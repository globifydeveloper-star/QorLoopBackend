import { describe, it, expect } from '@jest/globals';
import { buildErpReview, buildMarketplaceReview, marketplaceMatcher, type CatalogProduct } from '../upload/review.js';
import type { ErpRow, MarketplaceRow } from '../upload/validate.js';

const products: CatalogProduct[] = [
  { id: 'p1', normalizedBarcode: '111', sku: 'S1', nameEn: 'One', erpPrice: 10, erpStock: 5, inLatestErpFile: true },
  { id: 'p2', normalizedBarcode: '222', sku: 'S2', nameEn: 'Two', erpPrice: 20, erpStock: 0, inLatestErpFile: true },
  { id: 'p3', normalizedBarcode: '333', sku: null, nameEn: 'Three', erpPrice: 30, erpStock: 1, inLatestErpFile: true },
];
const erp = (rowNumber: number, barcode: string, price: number, stock: number): ErpRow => ({ rowNumber, barcode, nameEn: 'x', price, stock, active: true });

describe('buildErpReview', () => {
  it('finds price/stock changes, new products and (for full files) missing products', () => {
    const r = buildErpReview([erp(2, '111', 11, 5), erp(3, '222', 20, 4), erp(4, '999', 5, 1)], 3, [], products, 'full');
    expect(r.summary).toMatchObject({ rowsRead: 3, matched: 2, newProducts: 1, priceChanges: 1, stockChanges: 1, missingFromFile: 1 });
    expect(r.missing).toEqual([{ productId: 'p3', barcode: '333' }]);
    expect(r.rows.map((x) => x.changeType)).toEqual(['price', 'stock', 'new']);
  });
  it('counts rows whose cost was ignored, once per kept row', () => {
    const r = buildErpReview([{ ...erp(2, '111', 10, 5), costIgnored: true }, erp(3, '999', 5, 1), { ...erp(4, '111', 10, 5), costIgnored: true }], 3, [], products, 'partial');
    expect(r.summary.costIgnored).toBe(1); // the duplicate row 4 is an error, not a kept row
    expect(buildErpReview([erp(2, '111', 10, 5)], 1, [], products, 'partial').summary.costIgnored).toBe(0);
  });
  it('counts rows whose negative stock was stored as 0, once per kept row', () => {
    const clamped = (r: ErpRow): ErpRow => ({ ...r, negativeStockClamped: true });
    const r = buildErpReview([clamped(erp(2, '111', 10, 0)), clamped(erp(3, '999', 5, 0)), clamped(erp(4, '111', 10, 0)), erp(5, '222', 20, 0)], 4, [], products, 'partial');
    expect(r.summary).toMatchObject({ negativeStockClamped: 2, rowsWithErrors: 1, newProducts: 1, matched: 2 });
    expect(r.rows[0]).toMatchObject({ changeType: 'stock', stock: { old: 5, new: 0 } });
    expect(buildMarketplaceReview([], 0, [], products, [], 'partial').summary.negativeStockClamped).toBe(0);
  });
  it('partial files never flag missing products', () => {
    expect(buildErpReview([erp(2, '111', 10, 5)], 1, [], products, 'partial').summary.missingFromFile).toBe(0);
  });
  it('flags duplicate barcodes within a file', () => {
    const r = buildErpReview([erp(2, '111', 10, 5), erp(3, '111', 12, 5)], 2, [], products, 'partial');
    expect(r.errors).toHaveLength(1);
    expect(r.summary.matched).toBe(1);
  });
  describe('duplicate barcodes keep the row whose stock did not need clamping, else the first', () => {
    const clamped = (r: ErpRow): ErpRow => ({ ...r, stock: 0, negativeStockClamped: true });
    const kept = (r: ReturnType<typeof buildErpReview>) => r.rows.map((x) => [x.rowNumber, (x.parsed as ErpRow).price, (x.parsed as ErpRow).stock]);
    const reasons = (r: ReturnType<typeof buildErpReview>) => r.errors.map((e) => [e.row, e.reason]);

    it('the real shape: an oversold row first (price 26, stock -2) loses to a later row with real stock (price 27, stock 5)', () => {
      const r = buildErpReview([clamped(erp(13907, '710535010558', 26, -2)), erp(14037, '710535010558', 27, 5)], 2, [], [], 'partial');
      expect(kept(r)).toEqual([[14037, 27, 5]]);
      expect(reasons(r)).toEqual([[13907, 'Duplicate barcode in this file; kept row 14037']]);
      // the losing row's clamp is not counted: only kept rows are
      expect(r.summary).toMatchObject({ newProducts: 1, rowsWithErrors: 1, negativeStockClamped: 0 });
    });
    it('the other order: the valid row is first and stays', () => {
      const r = buildErpReview([erp(2, '710535010558', 27, 5), clamped(erp(3, '710535010558', 26, -2))], 2, [], [], 'partial');
      expect(kept(r)).toEqual([[2, 27, 5]]);
      expect(reasons(r)).toEqual([[3, 'Duplicate barcode in this file; kept row 2']]);
    });
    it('three copies: the first unclamped row wins over both an earlier clamped one and a later clean one', () => {
      const r = buildErpReview([clamped(erp(2, '111', 26, -2)), erp(3, '111', 27, 5), erp(4, '111', 28, 9)], 3, [], products, 'partial');
      expect(kept(r)).toEqual([[3, 27, 5]]);
      expect(reasons(r)).toEqual([[2, 'Duplicate barcode in this file; kept row 3'], [4, 'Duplicate barcode in this file; kept row 3']]);
      expect(r.summary).toMatchObject({ matched: 1, rowsWithErrors: 2 });
    });
    it('every copy clamped: the first wins', () => {
      const r = buildErpReview([clamped(erp(2, '111', 26, -2)), clamped(erp(3, '111', 27, -1))], 2, [], products, 'partial');
      expect(kept(r)).toEqual([[2, 26, 0]]);
      expect(reasons(r)).toEqual([[3, 'Duplicate barcode in this file; kept row 2']]);
    });
    it('two clean copies: the first wins, as before', () => {
      const r = buildErpReview([erp(2, '111', 26, 3), erp(3, '111', 27, 5)], 2, [], products, 'partial');
      expect(kept(r)).toEqual([[2, 26, 3]]);
      expect(reasons(r)).toEqual([[3, 'Duplicate barcode in this file; kept row 2']]);
    });
  });
  it('names the file\'s own column in review errors, the field key only when nothing is mapped', () => {
    const rows = [erp(2, '111', 10, 5), erp(3, '111', 12, 5)];
    expect(buildErpReview(rows, 2, [], products, 'partial', { barcode: 'UPC', stock: 'Stock' }).errors).toEqual([
      { row: 3, column: 'UPC', value: '111', reason: 'Duplicate barcode in this file; kept row 2' },
    ]);
    expect(buildErpReview(rows, 2, [], products, 'partial').errors[0].column).toBe('barcode');
  });
  it('leaves the columns of row-validation errors as they are', () => {
    const input = [{ row: 4, column: 'barcode', value: '', reason: 'Barcode is empty' }];
    expect(buildErpReview([], 1, input, products, 'partial', { barcode: 'UPC' }).errors).toEqual(input);
  });
});

describe('buildErpReview counts what the apply will change (ADR 017)', () => {
  const one: CatalogProduct[] = [{ id: 'p1', normalizedBarcode: '111', nameEn: 'One', erpPrice: 1.234, costPrice: 1, erpStock: 10, inLatestErpFile: true }];
  it('compares prices at 3 decimals, like the apply: 1.234 -> 1.235 is a price change', () => {
    const r = buildErpReview([{ ...erp(2, '111', 1.235, 10), nameEn: 'One' }], 1, [], one, 'partial');
    expect(r.summary.priceChanges).toBe(1);
    expect(r.rows[0]!.changeType).toBe('price');
    expect(buildErpReview([{ ...erp(2, '111', 1.2340001, 10), nameEn: 'One' }], 1, [], one, 'partial').summary.priceChanges).toBe(0);
  });
  it('counts English name changes and, only when the cost column is mapped, cost changes', () => {
    const rows = [{ ...erp(2, '111', 1.234, 10), nameEn: 'One new', cost: 2 }];
    expect(buildErpReview(rows, 1, [], one, 'partial').summary).toMatchObject({ nameChanges: 1, costChanges: 0 });
    expect(buildErpReview(rows, 1, [], one, 'partial', { cost: 'Cost' }).summary.costChanges).toBe(1);
    // the row carries the old and new cost, for the review's Cost changes list
    expect(buildErpReview(rows, 1, [], one, 'partial', { cost: 'Cost' }).rows[0]!.cost).toEqual({ old: 1, new: 2 });
    expect(buildErpReview(rows, 1, [], one, 'partial').rows[0]!.cost).toBeUndefined();
    // a mapped empty cell clears the cost (a change); an ignored cost leaves it alone (not a change)
    expect(buildErpReview([{ ...erp(2, '111', 1.234, 10), nameEn: 'One' }], 1, [], one, 'partial', { cost: 'Cost' }).summary.costChanges).toBe(1);
    expect(buildErpReview([{ ...erp(2, '111', 1.234, 10), nameEn: 'One', costIgnored: true }], 1, [], one, 'partial', { cost: 'Cost' }).summary.costChanges).toBe(0);
  });
  it('predicts stock conflicts with owner-edited catalogue stock', () => {
    const edited: CatalogProduct[] = [{ ...one[0]!, stockEdit: { stock: 3, erpStockAtEdit: 10, state: 'active' } }];
    const conflict = buildErpReview([{ ...erp(2, '111', 1.234, 12), nameEn: 'One' }], 1, [], edited, 'partial');
    expect(conflict.summary).toMatchObject({ stockChanges: 1, stockConflicts: 1 });
    expect(conflict.rows[0]!.stockConflict).toBe(true);
    // the ERP reaching the owner's value, or an unchanged stock, is no conflict
    expect(buildErpReview([{ ...erp(2, '111', 1.234, 3), nameEn: 'One' }], 1, [], edited, 'partial').summary.stockConflicts).toBe(0);
    expect(buildErpReview([{ ...erp(2, '111', 1.234, 10), nameEn: 'One' }], 1, [], edited, 'partial').summary.stockConflicts).toBe(0);
  });
});

describe('buildMarketplaceReview', () => {
  const mp = (rowNumber: number, id: string, barcodes: string[], price: number, available: boolean): MarketplaceRow => ({ rowNumber, marketplaceProductId: id, barcodes, name: '', price, available });
  const listings = [{ productId: 'p1', marketplaceProductId: 'M1', price: 10, available: true }, { productId: 'p2', marketplaceProductId: 'M2', price: 20, available: true }];
  it('matches on any barcode, detects changes, unmatched, missing', () => {
    const r = buildMarketplaceReview([mp(2, 'M1', ['000', '111'], 12, true), mp(3, 'MX', ['555'], 1, true)], 2, [], products, listings, 'full');
    expect(r.rows[0]).toMatchObject({ productId: 'p1', changeType: 'price' });
    expect(r.rows[1].changeType).toBe('unmatched');
    expect(r.summary).toMatchObject({ matched: 1, unmatched: 1, priceChanges: 1, missingFromFile: 1 });
  });
  it('falls back to SKU when no barcode matches', () => {
    expect(buildMarketplaceReview([mp(2, 'S2', ['000'], 20, false)], 1, [], products, listings, 'partial').rows[0]).toMatchObject({ productId: 'p2', changeType: 'availability' });
  });
  it('falls back to the marketplace product ID read as a barcode (Talabat rows whose sku is the ERP barcode)', () => {
    const erpCatalogue: CatalogProduct[] = [
      { id: 'e1', normalizedBarcode: '6281000000011', sku: 'ITEM-1', nameEn: 'Laban', erpPrice: 2, erpStock: 3, inLatestErpFile: true },
      { id: 'e2', normalizedBarcode: '6291069207200', sku: null, nameEn: 'Juice', erpPrice: 5, erpStock: 1, inLatestErpFile: true },
    ];
    const rows = [
      mp(2, '6281000000011', ['4444'], 2, true), // barcode matches no product
      mp(3, '06291069207200', ['9999999999999'], 5, true), // wrong barcode, sku padded with a zero
      mp(4, '6281000000011.0', ['1234'], 2, true), // Excel-style ".0" (a distinct ID string)
      mp(5, '5555555555555', ['4445'], 1, true), // sku is not an ERP barcode
    ];
    const r = buildMarketplaceReview(rows, 4, [], erpCatalogue, [], 'partial');
    expect(r.rows.map((x) => [x.rowNumber, x.productId, x.changeType])).toEqual([
      [2, 'e1', 'price_availability'], [3, 'e2', 'price_availability'], [4, 'e1', 'price_availability'], [5, null, 'unmatched'],
    ]);
    expect(r.summary).toMatchObject({ matched: 3, unmatched: 1, rowsWithErrors: 0 });
  });
  it('barcodes win over the ID fallback, and the fallback wins over the product\'s own SKU', () => {
    const match = marketplaceMatcher([...products, { id: 'p4', normalizedBarcode: '444', sku: '222', nameEn: 'Four', erpPrice: 1, erpStock: 1, inLatestErpFile: true }]);
    expect(match(mp(2, '333', ['111'], 1, true))).toEqual(['p1']);
    expect(match(mp(2, '222', ['999'], 1, true))).toEqual(['p2']); // barcode 222, not p4 whose SKU is "222"
    expect(match(mp(2, 'S2', ['000'], 1, true))).toEqual(['p2']); // existing SKU rule still applies after both
  });
  it('the ID fallback only reads an all-digit ID, so letters are never stripped into a match', () => {
    const match = marketplaceMatcher(products);
    expect(match(mp(2, 'LBN-111', ['999'], 1, true))).toEqual([]);
    expect(match(mp(2, ' 0111 ', ['999'], 1, true))).toEqual(['p1']);
  });
  it('neither fallback applies to a row without barcodes (one staged before validation required them)', () => {
    const match = marketplaceMatcher(products);
    expect(match(mp(2, '111', [], 1, true))).toEqual([]); // would be p1 by the ID-as-barcode rule
    expect(match(mp(2, 'S2', [], 1, true))).toEqual([]); // would be p2 by the SKU rule
  });
  it('an ID matching several products by barcode is the "more than one product" error, not a guess', () => {
    const twins: CatalogProduct[] = [
      { id: 'a', normalizedBarcode: '777', sku: null, nameEn: 'A', erpPrice: 1, erpStock: 1, inLatestErpFile: true },
      { id: 'b', normalizedBarcode: '777', sku: null, nameEn: 'B', erpPrice: 1, erpStock: 1, inLatestErpFile: true },
    ];
    const r = buildMarketplaceReview([mp(2, '777', ['999'], 1, true)], 1, [], twins, [], 'partial');
    expect(r.errors.map((e) => e.reason)).toEqual(['Matches more than one product; not guessed']);
    expect(r.rows).toHaveLength(0);
  });
  it('refuses to guess when a row matches two products', () => {
    const r = buildMarketplaceReview([mp(2, 'Z', ['111', '222'], 1, true)], 1, [], products, [], 'partial');
    expect(r.errors[0].reason).toMatch(/more than one product/);
    expect(r.rows).toHaveLength(0);
  });
  it('names the file\'s own column in review errors', () => {
    const dup = [mp(2, 'M1', ['111'], 10, true), mp(3, 'M1', ['999'], 10, true)];
    const talabat = { marketplaceProductId: 'sku', barcode1: 'barcode 1', price: 'price', available: 'active' };
    expect(buildMarketplaceReview(dup, 2, [], products, [], 'partial', talabat).errors[0]).toEqual(
      { row: 3, column: 'sku', value: 'M1', reason: 'Duplicate marketplace product ID in this file' },
    );
    // Snoonu has no ID column: the ID is the barcode, so the barcode column is named
    const snoonu = { barcode1: 'Barcode(UniqueIdentifier)', price: 'Price For Branch X(Update)', available: 'Availability for X(Update)' };
    expect(buildMarketplaceReview(dup, 2, [], products, [], 'partial', snoonu).errors[0].column).toBe('Barcode(UniqueIdentifier)');
    expect(buildMarketplaceReview(dup, 2, [], products, [], 'partial').errors[0].column).toBe('marketplaceProductId');
    const twoProducts = [mp(2, 'Z', ['111', '222'], 1, true)];
    expect(buildMarketplaceReview(twoProducts, 1, [], products, [], 'partial', talabat).errors[0].column).toBe('barcode 1');
    expect(buildMarketplaceReview(twoProducts, 1, [], products, [], 'partial').errors[0].column).toBe('barcode');
  });
  it('a product with no current listing is a change', () => {
    expect(buildMarketplaceReview([mp(2, 'M3', ['333'], 30, true)], 1, [], products, [], 'partial').rows[0].changeType).toBe('price_availability');
  });
});
