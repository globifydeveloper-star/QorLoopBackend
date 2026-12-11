import { z } from 'zod';
import { MARKETPLACES, ROUNDING_OPTIONS } from '../../core/src/constants.js';
import { RECON_REFERENCES, RECON_STATUSES } from '../../core/src/recon/status.js';
import { ADOPT_MODES } from '../../core/src/price-adoption.js';
import { ACTIVITY_GROUPS } from '../../core/src/activity.js';
import { ERP_CHANGE_KINDS } from '../../core/src/upload/apply.js';
import { CONFLICT_CHOICES, STOCK_MAX, STOCK_REASON_MAX } from '../../core/src/catalogue-stock.js';
import { MARKETPLACE_STATUS_FILTERS, MARKETPLACES_DIFFER } from '../../core/src/products/marketplace-view.js';
import {
  BULK_PERCENT_DECREASE_MAX, BULK_PERCENT_INCREASE_MAX, BULK_PRODUCT_IDS_MAX, BULK_ROUNDINGS, BULK_WARN_PERCENT_MAX, PRICE_CHANGE_MAX,
} from '../../core/src/price-change.js';
import { BULK_OFFER_ITEMS_MAX } from '../../core/src/bulk-offers.js';
import { BLOCKED_FILTERS, PRODUCT_BLOCK_IDS_MAX, PRODUCT_BLOCK_REASONS } from '../../core/src/products/blocking.js';
import { EXPORT_STATES, MARKETPLACE_PRICE_MAX, MARKETPLACE_REASON_MAX, MARKETPLACE_VALUE_FIELDS } from '../../core/src/marketplace-values.js';
export const email = z.string().trim().email().max(254).transform(v => v.toLowerCase());
export const password = z.string().min(12).max(128);
export const role = z.enum(['owner', 'admin', 'catalogue_manager', 'analyst']);
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const acceptInvitation = z.object({ token, name: z.string().trim().min(1).max(100), password }).strict();
/** sharedDevice: a shared computer: no device trust, a 12-hour session, a code at every sign-in. */
export const login = z.object({ email, password: z.string().min(1).max(128), sharedDevice: z.boolean().optional() }).strict();
export const forgotPassword = z.object({ email }).strict();
export const resetPassword = z.object({ token, password }).strict();
/** The emailed one-time code (six digits). */
export const otpCode = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
/** Step-up: the six-digit code emailed for this confirmation. */
export const stepUpVerify = otpCode;
export const changePassword = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }).strict()
  .refine(v => v.currentPassword !== v.newPassword, { message: 'Choose a new password', path: ['newPassword'] });
export const changeEmail = z.object({ newEmail: email }).strict();
export const confirmEmail = z.object({ token }).strict();
export const revokeAllSessions = z.object({ includeCurrent: z.boolean().default(false) }).strict();
export const inviteMember = z.object({ email, role }).strict();
export const changeRole = z.object({ role }).strict();


// ───────── Uploads ─────────
export const uploadSource = z.enum(['erp', 'talabat', 'snoonu', 'rafeeq', 'keeta']);
export const createUpload = z.object({
  source: uploadSource,
  fileName: z.string().trim().min(1).max(200).refine(v => !/[\\/\u0000-\u001f]/.test(v), 'Invalid file name'),
  size: z.number().int().min(1).max(25 * 1024 * 1024),
  contains: z.enum(['full', 'partial']).default('full'),
}).strict();
export const confirmMapping = z.object({
  fields: z.record(z.string().max(60), z.string().max(300)),
  saveAs: z.string().trim().min(1).max(100).optional(),
}).strict();
/** PUT /api/templates/:source. fields lists only the fields to change (null unmaps an optional one); expectedVersion is the version read. */
export const updateTemplate = z.object({
  name: z.string().trim().min(1).max(100),
  expectedVersion: z.number().int().min(1),
  fields: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,59}$/, 'Unknown field'), z.string().max(300).nullable())
    .refine(f => Object.keys(f).length > 0, 'Change at least one field'),
}).strict();
export const reviewQuery = z.object({
  // negative: ERP rows whose negative stock was stored as 0; cost: ERP rows whose cost changes (uploads processed since cost was stored per row)
  tab: z.enum(['price', 'stock', 'availability', 'new', 'unmatched', 'negative', 'cost', 'all']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
}).strict();

// ───────── Products & categories ─────────
export const productTab = z.enum(['all', 'active', 'inactive', 'new', 'missing']);
export const productListQuery = z.object({
  q: z.string().trim().max(200).optional(),
  tab: productTab.default('all'),
  categoryId: z.uuid().optional(),
  subcategoryId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(1000).optional(),
  /** Adds each product's values on this marketplace (must be enabled for the store). */
  marketplaceId: z.enum(MARKETPLACES).optional(),
  /** Only with marketplaceId. */
  marketplaceStatus: z.enum(MARKETPLACE_STATUS_FILTERS).optional(),
  /** A second marketplace shown next to marketplaceId: adds `compareMarketplace` to each product (must be enabled). */
  compareMarketplaceId: z.enum(MARKETPLACES).optional(),
  /** Only with compareMarketplaceId: products whose listings on the two marketplaces differ, or that are on only one. */
  marketplacesDiffer: z.enum(MARKETPLACES_DIFFER).optional(),
  /** exclude (default): blocked products are left out of the list and the tab counts; only: the Blocked tab; include: both. */
  blocked: z.enum(BLOCKED_FILTERS).default('exclude'),
}).strict()
  .refine(q => !q.marketplaceStatus || q.marketplaceId, { path: ['marketplaceStatus'], message: 'marketplaceStatus needs marketplaceId' })
  .refine(q => !q.compareMarketplaceId || q.marketplaceId, { path: ['compareMarketplaceId'], message: 'compareMarketplaceId needs marketplaceId' })
  .refine(q => !q.compareMarketplaceId || q.compareMarketplaceId !== q.marketplaceId, { path: ['compareMarketplaceId'], message: 'Choose another marketplace to compare with' })
  .refine(q => !q.marketplacesDiffer || q.compareMarketplaceId, { path: ['marketplacesDiffer'], message: 'marketplacesDiffer needs compareMarketplaceId' });
/** Offers currently setting the price of active catalogue products. */
export const activeOffersQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(20),
}).strict();
/** Actual marketplace listings, independent of ERP matching and stored reconciliation rows. */
export const marketplaceListingsQuery = z.object({
  marketplaceId: z.enum(MARKETPLACES),
  q: z.string().trim().max(200).optional(),
  availability: z.enum(['all', 'available', 'unavailable']).default('all'),
  match: z.enum(['all', 'matched', 'unmatched']).default('all'),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).strict();

export const updateProduct = z.object({
  nameAr: z.string().trim().max(200).transform(v => v || null).optional(),
  categoryId: z.uuid().nullable().optional(),
  subcategoryId: z.uuid().nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
}).strict();
export const activateProducts = z.union([
  z.object({ ids: z.array(z.uuid()).min(1).max(500) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
/** The catalogue list filters a block or unblock selects by (no cursor, limit or compare marketplace). */
export const productSelectionFilter = z.object({
  q: z.string().trim().max(200).optional(),
  tab: productTab.default('all'),
  categoryId: z.uuid().optional(),
  subcategoryId: z.uuid().optional(),
  marketplaceId: z.enum(MARKETPLACES).optional(),
  marketplaceStatus: z.enum(MARKETPLACE_STATUS_FILTERS).optional(),
}).strict()
  .refine(q => !q.marketplaceStatus || q.marketplaceId, { path: ['marketplaceStatus'], message: 'marketplaceStatus needs marketplaceId' });
const productSelectionShape = {
  productIds: z.array(z.uuid()).min(1).max(PRODUCT_BLOCK_IDS_MAX).optional(),
  filter: productSelectionFilter.optional(),
};
const oneSelection = (s: { productIds?: unknown; filter?: unknown }) => (s.productIds === undefined) !== (s.filter === undefined);
const selectionMessage = { path: ['productIds'], message: 'Send productIds or filter (exactly one)' };
/** POST /api/products/block/preview */
export const blockProductsPreview = z.object({ ...productSelectionShape, reason: z.enum(PRODUCT_BLOCK_REASONS) }).strict()
  .refine(oneSelection, selectionMessage);
/** POST /api/products/block: the preview's request plus its previewToken (409 when the selection changed since). */
export const blockProducts = z.object({
  ...productSelectionShape, reason: z.enum(PRODUCT_BLOCK_REASONS),
  previewToken: z.string().regex(/^[a-f0-9]{64}$/),
}).strict().refine(oneSelection, selectionMessage);
/** POST /api/products/unblock */
export const unblockProducts = z.object(productSelectionShape).strict().refine(oneSelection, selectionMessage);
const categoryName = z.string().trim().min(1).max(100);
export const createCategory = z.object({
  nameEn: categoryName,
  nameAr: z.string().trim().max(100).transform(v => v || null).optional(),
  parentId: z.uuid().nullable().optional(),
  sort: z.number().int().min(-100000).max(100000).optional(),
}).strict();
export const updateCategory = z.object({
  nameEn: categoryName.optional(),
  nameAr: z.string().trim().max(100).transform(v => v || null).nullable().optional(),
  parentId: z.uuid().nullable().optional(),
  sort: z.number().int().min(-100000).max(100000).optional(),
}).strict().refine(v => Object.keys(v).length > 0, 'Nothing to change');
export const assignFromErp = z.object({
  erpCategories: z.array(z.string().trim().min(1).max(200)).min(1).max(50),
}).strict();

// ───────── Pricing ─────────
/** Money and rule values are stored as DECIMAL(12,3): more decimals would be cut silently, so they are refused. */
const threeDecimals = (n: z.ZodNumber) => n.refine(v => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'At most 3 decimal places');
/** DECIMAL(12,3) holds less than 1,000,000,000. */
const MAX_MONEY = 1_000_000_000;
export const roundingOption = z.enum(ROUNDING_OPTIONS);
/** Flat {mode, value}; 'same' takes no value. Extra fields (a category, a marketplace) go alongside. */
const ruleWith = <S extends z.ZodRawShape>(extra: S) => z.discriminatedUnion('mode', [
  z.object({ ...extra, mode: z.literal('percent'), value: threeDecimals(z.number().min(-90).max(1000)) }).strict(),
  z.object({ ...extra, mode: z.literal('amount'), value: threeDecimals(z.number().min(-100000).max(100000)) }).strict(),
  z.object({ ...extra, mode: z.literal('fixed'), value: threeDecimals(z.number().gt(0).lt(MAX_MONEY)) }).strict(),
  z.object({ ...extra, mode: z.literal('same') }).strict(),
]);
export const priceRule = ruleWith({});
export const marketplacePriceRule = ruleWith({ marketplaceId: z.enum(MARKETPLACES), rounding: roundingOption });
export const updatePricingSettings = z.object({
  defaultRule: priceRule.optional(),
  rounding: roundingOption.optional(),
  perMarketplaceEnabled: z.boolean().optional(),
  compareReferenceDefault: z.enum(['marketplace', 'erp']).optional(),
  /** Bulk price changes flag a move above this percent (up or down); null = no warning. */
  bulkWarnPercent: threeDecimals(z.number().gt(0).max(BULK_WARN_PERCENT_MAX)).nullable().optional(),
  /** The full set of per-marketplace rules: a marketplace left out loses its rule. */
  marketplaceRules: z.array(marketplacePriceRule).max(MARKETPLACES.length)
    .refine(rules => new Set(rules.map(r => r.marketplaceId)).size === rules.length, 'One rule per marketplace').optional(),
}).strict().refine(v => Object.keys(v).length > 0, 'Nothing to change');

const settingsThresholds = z.object({
  priceTolerance: threeDecimals(z.number().min(0).max(100000)).optional(),
  stockThreshold: z.number().int().min(0).max(2147483647).optional(),
  staleHours: z.number().int().min(1).max(8760).optional(),
}).strict().refine(v => Object.keys(v).length > 0, 'Nothing to change');
export const updateTenantSettings = z.object({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
  profile: z.object({ name: z.string().trim().min(1).max(100) }).strict().optional(),
  thresholds: settingsThresholds.optional(),
  pricing: updatePricingSettings.optional(),
  security: z.object({ analystCanExport: z.boolean().optional() })
    .strict().refine(v => Object.keys(v).length > 0, 'Nothing to change').optional(),
}).strict().refine(v => Object.keys(v).some(k => k !== 'expectedRevision'), 'Nothing to change');
/** PUT /api/settings/marketplaces: the marketplaces the store uses (at least one); every other one is switched off. */
export const updateMarketplaces = z.object({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
  enabled: z.array(z.enum(MARKETPLACES)).min(1, 'Choose at least one marketplace').max(MARKETPLACES.length)
    .refine(v => new Set(v).size === v.length, 'Each marketplace once'),
}).strict();
/** POST /api/store/reset (ADR 022): the Owner types the store's address name (slug) to confirm. */
export const resetStoreData = z.object({ confirmSlug: z.string().trim().min(1, 'Type the store name to confirm').max(63) }).strict();
const categoryKey ={ categoryId: z.uuid(), subcategoryId: z.uuid().nullable().optional() };
export const categoryPriceRule = ruleWith(categoryKey);
export const categoryPriceRuleKey = z.object(categoryKey).strict();
export const productOffer = z.object({
  price: threeDecimals(z.number().gt(0).lt(MAX_MONEY)),
  validFrom: z.iso.datetime({ offset: true }).nullable().optional(),
  validUntil: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict().refine(v => !v.validFrom || !v.validUntil || new Date(v.validUntil) > new Date(v.validFrom), { message: 'validUntil must be after validFrom', path: ['validUntil'] });
/** Adopt the source marketplace's listing prices as product rules (preview and apply take the same body). */
export const adoptPrices = z.object({
  sourceMarketplaceId: z.enum(MARKETPLACES),
  mode: z.enum(ADOPT_MODES).default('fixed'),
  /** Never overwrite a product's own rule or offer. */
  onlyWithoutRule: z.boolean().default(true),
  scope: z.union([
    z.object({ all: z.literal(true) }).strict(),
    z.object({ categoryId: z.uuid(), subcategoryId: z.uuid().optional() }).strict(),
  ]),
}).strict();

/**
 * PUT /api/pricing/price-source (onboarding step d): how the store sets its prices.
 * erp_markup: the store-wide default rule on the ERP price ('same' = the ERP price as it is; 'fixed' is no markup).
 * adopt: adopt the whole catalogue from one marketplace, exactly as previewed with POST /api/pricing/adopt/preview
 * (scope {all: true}, the same mode and onlyWithoutRule); previewToken is that preview's token.
 */
export const setPriceSource = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('erp_markup'),
    rule: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('percent'), value: threeDecimals(z.number().min(-90).max(1000)) }).strict(),
      z.object({ mode: z.literal('amount'), value: threeDecimals(z.number().min(-100000).max(100000)) }).strict(),
      z.object({ mode: z.literal('same') }).strict(),
    ]),
    rounding: roundingOption.optional(),
  }).strict(),
  z.object({
    source: z.literal('adopt'),
    sourceMarketplaceId: z.enum(MARKETPLACES),
    mode: z.enum(ADOPT_MODES).default('fixed'),
    onlyWithoutRule: z.boolean().default(true),
    previewToken: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
]);

/**
 * The version of the product rule the client last saw (pricing.productRule.updatedAt, or rule.updatedAt of an inline
 * answer): a different current rule gives 409. null = "I saw no rule"; omitted = no check.
 */
const expectedRuleUpdatedAt = z.iso.datetime({ offset: true }).nullable().optional();
const inlineKey = { marketplaceId: z.enum(MARKETPLACES), expectedRuleUpdatedAt };
/**
 * Inline price edit of one product, seen from one marketplace: a fixed price, or a percent over the ERP price. Stored as
 * the product's own rule, so it applies on every marketplace.
 */
export const inlinePrice = z.discriminatedUnion('mode', [
  z.object({ ...inlineKey, mode: z.literal('fixed'), value: threeDecimals(z.number().gt(0).max(PRICE_CHANGE_MAX)) }).strict(),
  z.object({ ...inlineKey, mode: z.literal('percent'), value: threeDecimals(z.number().min(-90).max(1000)) }).strict(),
]);
/** Query of DELETE /api/pricing/products/:id: the marketplace the answer is priced for, and the rule version seen. */
export const inlinePriceRemove = z.object({
  marketplaceId: z.enum(MARKETPLACES),
  expectedRuleUpdatedAt: z.iso.datetime({ offset: true }).optional(),
}).strict();

// ───────── Reconciliation ─────────
export const reconReference = z.enum(RECON_REFERENCES);

// ───────── Bulk price changes (preview and apply take the same body; apply adds the idempotency key) ─────────
/** A recon status of the stored row on the operation's marketplace, or price_mismatch (the price flag) for the reference. */
export const BULK_RECON_FILTERS = ['price_mismatch', ...RECON_STATUSES] as const;
export const bulkSelection = z.union([
  /** Explicit products (the list's checkboxes); unknown or other-store ids are counted as blocked, not_found. */
  z.object({ productIds: z.array(z.uuid()).min(1).max(BULK_PRODUCT_IDS_MAX) }).strict(),
  /** Every ACTIVE product matching all given conditions ({} = every active product); at most BULK_PRICE_LIMIT. */
  z.object({
    filter: z.object({
      /** The product list's search: English name (contains), SKU (exact), barcode (normalised, prefix). */
      q: z.string().trim().min(1).max(200).optional(),
      categoryId: z.uuid().optional(),
      subcategoryId: z.uuid().optional(),
      /** true: only products listed on the operation's marketplace; false: only products not listed there. */
      listed: z.boolean().optional(),
      reconStatus: z.enum(BULK_RECON_FILTERS).optional(),
      /** Which recon status reconStatus reads; default: the tenant's compareReferenceDefault. */
      reference: reconReference.optional(),
    }).strict(),
  }).strict(),
]);
const bulkRounding = { rounding: z.enum(BULK_ROUNDINGS).default('none') };
const bulkAmount = threeDecimals(z.number().gt(0).max(PRICE_CHANGE_MAX));
export const bulkAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_fixed'), price: threeDecimals(z.number().gt(0).max(PRICE_CHANGE_MAX)) }).strict(),
  z.object({ type: z.literal('increase_percent'), percent: threeDecimals(z.number().gt(0).max(BULK_PERCENT_INCREASE_MAX)), ...bulkRounding }).strict(),
  z.object({ type: z.literal('decrease_percent'), percent: threeDecimals(z.number().gt(0).max(BULK_PERCENT_DECREASE_MAX)), ...bulkRounding }).strict(),
  z.object({ type: z.literal('increase_amount'), amount: bulkAmount, ...bulkRounding }).strict(),
  z.object({ type: z.literal('decrease_amount'), amount: bulkAmount, ...bulkRounding }).strict(),
  z.object({ type: z.literal('match_marketplace') }).strict(),
  z.object({ type: z.literal('match_erp') }).strict(),
]);
const bulkShape = {
  /** Must be enabled for the store: prices are computed, compared and (match_marketplace) matched on it. */
  marketplaceId: z.enum(MARKETPLACES),
  selection: bulkSelection,
  action: bulkAction,
};
export const bulkPricePreview = z.object({
  ...bulkShape,
  /**
   * Preview only (apply does not take it): flag every change that moves a price by more than this percent of its
   * current price, up or down. Omitted = no flag.
   */
  warnAbovePercent: threeDecimals(z.number().gt(0).max(BULK_WARN_PERCENT_MAX)).optional(),
}).strict();
export const bulkPriceApply = z.object({
  ...bulkShape,
  /** Chosen by the client once per intended change (a UUID): a repeat with the same key and body applies nothing again. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Use 8-100 letters, digits, - or _ (a UUID works)'),
  /** previewToken from the preview: when the re-planned writes differ, 409 instead of applying something else. */
  previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();

// ───────── Bulk offers (offers v1 step 5): one row per product with its own price and dates ─────────
/**
 * The price is any number here: out-of-range, zero or over-precise prices are reported per row (invalid_price), not
 * as a 400. Dates are ISO instants with an offset; the UI sends a Qatar start day D as D T00:00:00.000+03:00 and an
 * end day E as E T23:59:59.999+03:00. A missing start means "from now"; a missing end is rejected per row (end_required).
 */
export const bulkOfferItem = z.object({
  productId: z.uuid(),
  price: z.number(),
  validFrom: z.iso.datetime({ offset: true }).nullable().optional(),
  validUntil: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict();
const bulkOfferShape = { items: z.array(bulkOfferItem).min(1).max(BULK_OFFER_ITEMS_MAX) };
export const bulkOfferPreview = z.object(bulkOfferShape).strict();
export const bulkOfferApply = z.object({
  ...bulkOfferShape,
  /** Chosen by the client once per intended change (a UUID): a repeat with the same key and body applies nothing again. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Use 8-100 letters, digits, - or _ (a UUID works)'),
  /** previewToken from the preview: when the re-planned writes differ, 409 instead of applying something else. */
  previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
/** Bulk remove: the ticked products lose their offer. Duplicate ids are counted once. */
const bulkOfferRemoveShape = { productIds: z.array(z.uuid()).min(1).max(BULK_OFFER_ITEMS_MAX) };
export const bulkOfferRemovePreview = z.object(bulkOfferRemoveShape).strict();
export const bulkOfferRemoveApply = z.object({
  ...bulkOfferRemoveShape,
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Use 8-100 letters, digits, - or _ (a UUID works)'),
  previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
/** Without a reference, the tenant's compareReferenceDefault (pricing settings) applies. */
export const reconSummaryQuery = z.object({ reference: reconReference.optional() }).strict();
export const activityQuery = z.object({
  productId: z.uuid().optional(),
  eventType: z.enum(ACTIVITY_GROUPS).optional(),
  actorId: z.union([z.uuid(), z.literal('system')]).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).strict().refine(v => !v.from || !v.to || Date.parse(v.from) <= Date.parse(v.to), { message: 'to must be on or after from', path: ['to'] });
export const reconRowsQuery = z.object({
  marketplaceId: z.enum(MARKETPLACES),
  /** stock = a stock issue; price = a price mismatch for the reference; all = every row (urgent first). */
  type: z.enum(['stock', 'price', 'all']).default('all'),
  status: z.enum(RECON_STATUSES).optional(),
  reference: reconReference.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(200).optional(),
}).strict();

/** Path-parameter limit of the API router (Fastify's default maxParamLength); longer ids get 414 before validation. */
export const GENERATION_JOB_ID_MAX = 100;
/** jobId in GET /api/generated-files/jobs/:jobId, as generationJobId writes it (`generate-<tenantId>-<32 hex>`). */
export const generationJobIdParam = z.string().min(1).max(GENERATION_JOB_ID_MAX).regex(/^[A-Za-z0-9_-]+$/);
// Preview and generation intentionally take the same strict input.
const exportTokenValue = z.string().regex(/^[a-f0-9]{64}$/);
export const generateMarketplaceFile = z.object({
  marketplaceId: z.enum(MARKETPLACES),
  kind: z.enum(['stock', 'price', 'stock_price']),
  scope: z.enum(['mismatches', 'all']).default('mismatches'),
  reference: reconReference.optional(),
  /** exportToken from the preview: 409 when what the file would write changed since (preview ignores it). */
  exportToken: exportTokenValue.optional(),
}).strict();
/** One request for the updated files of several marketplaces (default: every enabled one, e.g. Talabat and Snoonu). */
export const generateMarketplaceFiles = z.object({
  marketplaceIds: z.array(z.enum(MARKETPLACES)).min(1).max(MARKETPLACES.length).refine(m => new Set(m).size === m.length, 'List each marketplace once').optional(),
  kind: z.enum(['stock', 'price', 'stock_price']).default('stock_price'),
  scope: z.enum(['mismatches', 'all']).default('mismatches'),
  reference: reconReference.optional(),
  /** exportToken per marketplace from its preview; a marketplace whose values moved is reported, not generated. */
  exportTokens: z.partialRecord(z.enum(MARKETPLACES), exportTokenValue).optional(),
}).strict();

// ───────── ERP change review & catalogue stock (ADR 017) ─────────
const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(200).default(50);
/** A query-string boolean: only the words true and false. */
const queryBoolean = z.enum(['true', 'false']).transform(v => v === 'true');
export const uploadChangesQuery = z.object({
  /** new, price, cost (roles that may change prices only), stock, name, active, missing, returned, other, or all */
  kind: z.enum([...ERP_CHANGE_KINDS, 'all']).default('all'),
  /** true: only stock changes that raised a conflict with an owner-edited catalogue stock */
  conflict: queryBoolean.optional(),
  page, pageSize,
}).strict();
export const stockConflictsQuery = z.object({ page, pageSize }).strict();
export const negativeStockQuery = z.object({ page, pageSize }).strict();
export const stockValue = z.number().int().min(0).max(STOCK_MAX);
const stockReason = z.string().trim().max(STOCK_REASON_MAX).optional().transform(v => v || null);
/** Optimistic concurrency by value: the ERP stock and the catalogue stock as last shown; 409 when either moved. */
const stockExpected = z.object({ erpStock: stockValue, catalogueStock: stockValue }).strict();
export const setProductStock = z.object({ stock: stockValue, reason: stockReason, expected: stockExpected }).strict();
export const resetProductStock = z.object({ expectedErpStock: z.coerce.number().int().min(0).max(STOCK_MAX), expectedCatalogueStock: z.coerce.number().int().min(0).max(STOCK_MAX) }).strict();
export const resolveProductStock = z.object({
  choice: z.enum(CONFLICT_CHOICES),
  /** The conflict as last shown: 409 when the ERP or the owner value moved since. */
  expected: z.object({ erpStock: stockValue, ownerStock: stockValue }).strict(),
}).strict();
const stockSelection = z.union([
  z.object({ productIds: z.array(z.uuid()).min(1).max(BULK_PRODUCT_IDS_MAX) }).strict(),
  /** Every product (any status) matching all given conditions ({} = every product); at most STOCK_BULK_LIMIT. */
  z.object({
    filter: z.object({
      q: z.string().trim().min(1).max(200).optional(),
      categoryId: z.uuid().optional(),
      subcategoryId: z.uuid().optional(),
    }).strict(),
  }).strict(),
]);
const stockBulkShape = {
  selection: stockSelection,
  /** set: the owner's catalogue stock (the ERP's own value clears an edit); erp: back to the ERP stock */
  action: z.discriminatedUnion('mode', [z.object({ mode: z.literal('set'), stock: stockValue }).strict(), z.object({ mode: z.literal('erp') }).strict()]),
  reason: stockReason,
};
const idempotency = {
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Use 8-100 letters, digits, - or _ (a UUID works)'),
  previewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
};
export const stockBulkPreview = z.object(stockBulkShape).strict();
export const stockBulkApply = z.object({ ...stockBulkShape, ...idempotency }).strict();
const conflictShape = {
  /** explicit products, or every open conflict (at most STOCK_BULK_LIMIT) */
  selection: z.union([z.object({ productIds: z.array(z.uuid()).min(1).max(BULK_PRODUCT_IDS_MAX) }).strict(), z.object({ all: z.literal(true) }).strict()]),
  choice: z.enum(CONFLICT_CHOICES),
};
export const conflictsResolvePreview = z.object(conflictShape).strict();
export const conflictsResolveApply = z.object({ ...conflictShape, ...idempotency }).strict();

// ───────── Marketplace export values and the Review screen (migration 202611100001) ─────────
const valueField = z.enum(MARKETPLACE_VALUE_FIELDS);
const reviewFilterShape = {
  /** needs_change (default): blocked, waiting for export or to fix; all: every row of the marketplace. */
  show: z.enum(['needs_change', 'all']).default('needs_change'),
  /** Exactly this state (of the row, or of `field`); takes precedence over show. */
  exportState: z.enum(EXPORT_STATES).optional(),
  /** Judge show / exportState on availability or price only. */
  field: valueField.optional(),
  categoryId: z.uuid().optional(),
  subcategoryId: z.uuid().optional(),
};
export const marketplaceReviewQuery = z.object({
  marketplaceId: z.enum(MARKETPLACES),
  ...reviewFilterShape,
  /** Name contains, SKU equals, barcode starts with (as the product list). */
  q: z.string().trim().max(200).optional().transform(v => v || undefined),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(200).optional(),
}).strict();
const exportPrice = threeDecimals(z.number().gt(0).max(MARKETPLACE_PRICE_MAX));
/** persistent: false (default) = fix once, cleared by a later matching upload; true = pinned, cleared only by the manager. */
export const marketplaceSetValues = z.object({
  availability: z.object({ value: z.boolean(), persistent: z.boolean().optional() }).strict().optional(),
  price: z.object({ value: exportPrice, persistent: z.boolean().optional() }).strict().optional(),
}).strict().refine(v => v.availability !== undefined || v.price !== undefined, 'Set availability, price or both');
const valueReason = z.string().trim().max(MARKETPLACE_REASON_MAX).optional().transform(v => v || null);
/** The export value as last read: { id, version } of its row, or null when the product had none (409 when it moved). */
const valueVersion = z.object({ id: z.uuid(), version: z.number().int().min(1) }).strict().nullable();
export const setMarketplaceValues = z.object({ values: marketplaceSetValues, reason: valueReason, expected: valueVersion }).strict();
export const clearMarketplaceValuesQuery = z.object({
  fields: z.enum(['availability', 'price', 'all']).default('all'),
  /** The row as last read; required when the product has an export value (409 when it moved). */
  expectedId: z.uuid().optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
}).strict().refine(v => (v.expectedId === undefined) === (v.expectedVersion === undefined), { message: 'Give expectedId and expectedVersion together', path: ['expectedVersion'] });
const marketplaceSelection = z.union([
  z.object({ productIds: z.array(z.uuid()).min(1).max(BULK_PRODUCT_IDS_MAX) }).strict(),
  /** Every row of the Review list with this filter (the screen's current filter); at most MARKETPLACE_VALUES_BULK_LIMIT. */
  z.object({ filter: z.object({ ...reviewFilterShape, q: z.string().trim().min(1).max(200).optional() }).strict() }).strict(),
]);
export const marketplaceValueAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set'), values: marketplaceSetValues }).strict(),
  /** "Use catalogue values": removes the export value of these fields; the file writes the current catalogue value. */
  z.object({ type: z.literal('use_catalogue'), fields: z.array(valueField).min(1).max(2).refine(f => new Set(f).size === f.length, 'List each field once') }).strict(),
  /**
   * "Copy from marketplace": these fields take the source marketplace's current listing values (catalogue unchanged).
   * persistent: false (default) = fix once, true = pinned. replacePins: false (default) keeps the target's pinned fields.
   */
  z.object({
    type: z.literal('copy_from_marketplace'), sourceMarketplaceId: z.enum(MARKETPLACES),
    fields: z.array(valueField).min(1).max(2).refine(f => new Set(f).size === f.length, 'List each field once'),
    persistent: z.boolean().optional(), replacePins: z.boolean().optional(),
  }).strict(),
]);
const marketplaceBulkShape = { marketplaceId: z.enum(MARKETPLACES), selection: marketplaceSelection, action: marketplaceValueAction, reason: valueReason };
export const marketplaceValuesBulkPreview = z.object(marketplaceBulkShape).strict();
export const marketplaceValuesBulkApply = z.object({
  ...marketplaceBulkShape,
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/, 'Use 8-100 letters, digits, - or _ (a UUID works)'),
  /** Required: the previewToken of the preview the manager confirmed; 409 when the re-planned writes differ. */
  previewToken: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
