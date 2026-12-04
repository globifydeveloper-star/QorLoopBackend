import { normalizeBarcode } from '../barcode.js';
import { toFils } from '../money.js';
import { stockAfterErpChange, type StockEdit } from '../catalogue-stock.js';
import type { ErpRow, MarketplaceRow, RowError } from './validate.js';

export interface CatalogProduct {
  id: string;
  normalizedBarcode: string;
  sku?: string | null;
  nameEn: string;
  erpPrice: number;
  /** ERP review only: counted as a cost change when the cost column is mapped */
  costPrice?: number | null;
  erpStock: number;
  inLatestErpFile: boolean;
  /** ERP review only: the owner's catalogue stock edit, to predict stock conflicts (ADR 017) */
  stockEdit?: StockEdit | null;
  /** Blocked (migration 202611170001): the row still updates the product, but it is never a change to review or missing */
  isBlocked?: boolean;
}

export interface CatalogListing {
  productId: string | null;
  marketplaceProductId: string;
  price: number;
  available: boolean;
}

export type ChangeType = 'new' | 'price' | 'stock' | 'price_stock' | 'availability' | 'price_availability' | 'none' | 'unmatched';

export interface ReviewRow {
  rowNumber: number;
  changeType: ChangeType;
  productId: string | null;
  parsed: ErpRow | MarketplaceRow;
  /** old/new values for the review tabs */
  price?: { old: number | null; new: number };
  stock?: { old: number | null; new: number };
  availability?: { old: boolean | null; new: boolean };
  /** ERP: the cost will change (counted in costChanges); null is no cost */
  cost?: { old: number | null; new: number | null };
  /** ERP: the stock change will meet an owner-edited catalogue stock and raise a conflict */
  stockConflict?: boolean;
  /** The row matches a blocked product: shown as no change (changeType none), never counted as a change */
  isBlocked?: true;
}

export interface ReviewSummary {
  rowsRead: number;
  matched: number;
  newProducts: number;
  rowsWithErrors: number;
  /** ERP price compared at 3 decimals, as the apply does */
  priceChanges: number;
  stockChanges: number;
  /** ERP: English name changes */
  nameChanges: number;
  /** ERP: cost changes (only when the cost column is mapped) */
  costChanges: number;
  /** ERP: stock changes that will raise a conflict with an owner-edited catalogue stock (predicted at review time) */
  stockConflicts: number;
  missingFromFile: number;
  unmatched: number;
  /** ERP rows kept without their cost because it was negative or not a number */
  costIgnored: number;
  /** ERP rows whose negative stock was stored as 0 */
  negativeStockClamped: number;
  /** Rows matching a blocked product: they update it (ERP) or its listing (marketplace) but count as no change */
  blockedProducts: number;
}

/** The summary stored on an upload at review time and returned by the API (older uploads may lack the optional counts). */
export type StoredReviewSummary = Omit<ReviewSummary, 'costIgnored' | 'negativeStockClamped' | 'nameChanges' | 'costChanges' | 'stockConflicts' | 'blockedProducts'> & {
  blockedProducts?: number;
  costIgnored?: number;
  negativeStockClamped?: number;
  nameChanges?: number;
  costChanges?: number;
  stockConflicts?: number;
  /** Written by the apply (ADR 017): what it really changed; changesRecorded = the per-row change list exists. */
  applied?: { changesRecorded: boolean; changes: number; stockConflicts: number; stockEditsCleared: number };
  contains: 'full' | 'partial';
  firstImport: boolean;
  missingSample: { productId: string; barcode: string }[];
};

export interface Review {
  rows: ReviewRow[];
  missing: { productId: string; barcode: string }[];
  errors: RowError[];
  summary: ReviewSummary;
}

/** At 3 decimals (fils), like the apply and the recon: 1.234 -> 1.235 is a change. */
const sameMoney = (a: number | null, b: number) => a !== null && toFils(a) === toFils(b);

/**
 * The file's own header for a review error, like row-validation errors report it: the header of the
 * first mapped field in `keys`, else `fallback` (the field key the error was reported under before).
 */
const columnOf = (fields: Record<string, string>, keys: string[], fallback = keys[0]) => keys.map((k) => fields[k]).find(Boolean) ?? fallback;

/**
 * Compare a validated ERP file with the current catalogue (docs 5.6). Pure: the worker persists the result.
 * `fields` is the confirmed mapping (field key -> file header), used to name the column in errors.
 * Duplicate barcodes keep one row: one whose stock did not need clamping (an oversold row loses to a later
 * row with real stock), else the first. Every other copy is a "Duplicate barcode" error naming the kept row.
 */
export function buildErpReview(
  rows: ErpRow[],
  rowsRead: number,
  inputErrors: RowError[],
  products: CatalogProduct[],
  contains: 'full' | 'partial',
  fields: Record<string, string> = {},
): Review {
  const byBarcode = new Map(products.map((p) => [p.normalizedBarcode, p] as const));
  const errors = [...inputErrors];
  const out: ReviewRow[] = [];
  const seenProducts = new Set<string>();
  let matched = 0, priceChanges = 0, stockChanges = 0, newProducts = 0, costIgnored = 0, negativeStockClamped = 0;
  let nameChanges = 0, costChanges = 0, stockConflicts = 0, blockedProducts = 0;
  const costMapped = Boolean(fields.cost);

  const kept = new Map<string, ErpRow>();
  for (const r of rows) {
    const k = kept.get(r.barcode);
    if (!k || (k.negativeStockClamped && !r.negativeStockClamped)) kept.set(r.barcode, r);
  }

  for (const r of rows) {
    const k = kept.get(r.barcode)!;
    if (k !== r) {
      errors.push({ row: r.rowNumber, column: columnOf(fields, ['barcode']), value: r.barcode, reason: `Duplicate barcode in this file; kept row ${k.rowNumber}` });
      continue;
    }
    if (r.costIgnored) costIgnored++;
    if (r.negativeStockClamped) negativeStockClamped++;
    const p = byBarcode.get(r.barcode);
    if (!p) {
      newProducts++;
      out.push({ rowNumber: r.rowNumber, changeType: 'new', productId: null, parsed: r });
      continue;
    }
    matched++;
    seenProducts.add(p.id);
    if (p.isBlocked) {
      // still applied to the product (planErpApply), never a change to review
      blockedProducts++;
      out.push({ rowNumber: r.rowNumber, changeType: 'none', productId: p.id, parsed: r, isBlocked: true });
      continue;
    }
    const priceChanged = !sameMoney(p.erpPrice, r.price);
    const stockChanged = p.erpStock !== r.stock;
    if (priceChanged) priceChanges++;
    if (stockChanged) stockChanges++;
    if (p.nameEn !== r.nameEn) nameChanges++;
    // as planErpApply: an ignored (negative / not a number) cost leaves the cost alone; a mapped empty cell clears it
    const costSkipped = r.costIgnored === true || (r.cost !== undefined && !(r.cost >= 0));
    let cost: ReviewRow['cost'];
    if (costMapped && !costSkipped && p.costPrice !== undefined) {
      const next = r.cost ?? null, old = p.costPrice;
      if (old === null ? next !== null : next === null || toFils(old) !== toFils(next)) { costChanges++; cost = { old, new: next }; }
    }
    const stockConflict = stockChanged && !!p.stockEdit && stockAfterErpChange(p.stockEdit, r.stock) === 'conflict';
    if (stockConflict) stockConflicts++;
    out.push({
      rowNumber: r.rowNumber,
      changeType: priceChanged && stockChanged ? 'price_stock' : priceChanged ? 'price' : stockChanged ? 'stock' : 'none',
      productId: p.id,
      parsed: r,
      price: priceChanged ? { old: p.erpPrice, new: r.price } : undefined,
      stock: stockChanged ? { old: p.erpStock, new: r.stock } : undefined,
      ...(cost ? { cost } : {}),
      ...(stockConflict ? { stockConflict: true } : {}),
    });
  }

  const missing =
    contains === 'full'
      ? products.filter((p) => p.inLatestErpFile && !p.isBlocked && !seenProducts.has(p.id)).map((p) => ({ productId: p.id, barcode: p.normalizedBarcode }))
      : [];

  return {
    rows: out,
    missing,
    errors,
    summary: {
      rowsRead, matched, newProducts, rowsWithErrors: errors.length,
      priceChanges, stockChanges, nameChanges, costChanges, stockConflicts, missingFromFile: missing.length, unmatched: 0, costIgnored, negativeStockClamped, blockedProducts,
    },
  };
}

/** What marketplace matching needs from a product. */
export type MatchProduct = Pick<CatalogProduct, 'id' | 'normalizedBarcode' | 'sku'>;

/** A marketplace product ID that is a barcode as written (Excel may add ".0"). */
const DIGITS = /^[0-9]+(\.0+)?$/;

/**
 * Marketplace matching (docs 5.5), shared by the review and the apply so the two cannot drift.
 * Returns the ids of every product the row matches under the first rule that matches any:
 * 1. any of the row's barcodes;
 * 2. the row's marketplace product ID (Talabat's sku) read as a barcode, when it is all digits;
 * 3. the marketplace product ID equal to a product's own SKU.
 * Rules 2 and 3 apply only to a row that has barcodes, none of which matched; a row without barcodes
 * (validation reports it, but one may be staged from before) matches nothing.
 * More than one id is ambiguous and never guessed.
 */
export function marketplaceMatcher(products: MatchProduct[]): (r: MarketplaceRow) => string[] {
  const byBarcode = new Map<string, string[]>();
  const bySku = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, key: string, id: string) => m.set(key, [...(m.get(key) ?? []), id]);
  for (const p of products) {
    add(byBarcode, p.normalizedBarcode, p.id);
    if (p.sku) add(bySku, p.sku, p.id);
  }
  return (r) => {
    const byRowBarcodes = [...new Set(r.barcodes.flatMap((b) => byBarcode.get(b) ?? []))];
    if (byRowBarcodes.length || !r.barcodes.length) return byRowBarcodes;
    // digits only: normalising strips letters, so a code like "LBN-500" would otherwise match barcode 500
    const idAsBarcode = DIGITS.test(r.marketplaceProductId.trim()) ? normalizeBarcode(r.marketplaceProductId) : '';
    const byId = idAsBarcode ? byBarcode.get(idAsBarcode) ?? [] : [];
    if (byId.length) return byId;
    return bySku.get(r.marketplaceProductId) ?? [];
  };
}

/**
 * Compare a validated marketplace file with the current listings (docs 5.5/5.6).
 * Matching is marketplaceMatcher's; a row matching two products is an error.
 * `fields` is the confirmed mapping (field key -> file header), used to name the column in errors.
 */
export function buildMarketplaceReview(
  rows: MarketplaceRow[],
  rowsRead: number,
  inputErrors: RowError[],
  products: CatalogProduct[],
  listings: CatalogListing[],
  contains: 'full' | 'partial',
  fields: Record<string, string> = {},
): Review {
  const match = marketplaceMatcher(products);
  const byId = new Map(products.map((p) => [p.id, p] as const));
  const current = new Map(listings.filter((l) => l.productId).map((l) => [l.productId as string, l] as const));
  const errors = [...inputErrors];
  const out: ReviewRow[] = [];
  const seenProducts = new Set<string>();
  const seenIds = new Set<string>();
  let matched = 0, priceChanges = 0, availChanges = 0, unmatched = 0, blockedProducts = 0;

  for (const r of rows) {
    if (seenIds.has(r.marketplaceProductId)) {
      // without a mapped ID column (Snoonu) the ID is the row's first barcode
      errors.push({ row: r.rowNumber, column: columnOf(fields, ['marketplaceProductId', 'barcode1']), value: r.marketplaceProductId, reason: 'Duplicate marketplace product ID in this file' });
      continue;
    }
    seenIds.add(r.marketplaceProductId);

    const candidates = match(r);
    if (candidates.length > 1) {
      errors.push({ row: r.rowNumber, column: columnOf(fields, ['barcode1'], 'barcode'), value: r.barcodes.join(', '), reason: 'Matches more than one product; not guessed' });
      continue;
    }
    const p = candidates[0] === undefined ? undefined : byId.get(candidates[0]);
    if (!p) {
      unmatched++;
      out.push({ rowNumber: r.rowNumber, changeType: 'unmatched', productId: null, parsed: r });
      continue;
    }
    matched++;
    seenProducts.add(p.id);
    if (p.isBlocked) {
      // the listing is still stored, but a blocked product is never a change, a mismatch or missing
      blockedProducts++;
      out.push({ rowNumber: r.rowNumber, changeType: 'none', productId: p.id, parsed: r, isBlocked: true });
      continue;
    }
    const old = current.get(p.id);
    const priceChanged = !old || !sameMoney(old.price, r.price);
    const availChanged = !old || old.available !== r.available;
    if (priceChanged) priceChanges++;
    if (availChanged) availChanges++;
    out.push({
      rowNumber: r.rowNumber,
      changeType: priceChanged && availChanged ? 'price_availability' : priceChanged ? 'price' : availChanged ? 'availability' : 'none',
      productId: p.id,
      parsed: r,
      price: priceChanged ? { old: old?.price ?? null, new: r.price } : undefined,
      availability: availChanged ? { old: old?.available ?? null, new: r.available } : undefined,
    });
  }

  const missing =
    contains === 'full'
      ? [...current.keys()].filter((id) => !seenProducts.has(id) && !byId.get(id)?.isBlocked).map((id) => ({ productId: id, barcode: products.find((p) => p.id === id)?.normalizedBarcode ?? '' }))
      : [];

  return {
    rows: out,
    missing,
    errors,
    summary: {
      rowsRead, matched, newProducts: 0, rowsWithErrors: errors.length,
      priceChanges, stockChanges: availChanges, nameChanges: 0, costChanges: 0, stockConflicts: 0,
      missingFromFile: missing.length, unmatched, costIgnored: 0, negativeStockClamped: 0, blockedProducts,
    },
  };
}
