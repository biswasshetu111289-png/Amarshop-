import { Product, ProductColorVariant } from '../types';

const BENGALI_TO_ENG_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => BENGALI_TO_ENG_DIGITS[ch] ?? ch);
}

/**
 * Clean and deduplicate a list of color variants while preserving order.
 * If the same color appears more than once (case-insensitive), quantities are summed.
 */
export function mergeColorVariants(
  lists: Array<ProductColorVariant[] | undefined>
): ProductColorVariant[] {
  const map = new Map<string, ProductColorVariant>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const cleanColor = String(item?.color || '').trim();
      if (!cleanColor) continue;
      const key = cleanColor.toLowerCase();
      const rawQty = item.qty !== undefined && item.qty !== null ? Number(item.qty) : NaN;
      const validQty = Number.isFinite(rawQty) && rawQty >= 0 ? Math.round(rawQty * 100) / 100 : 0;
      const existing = map.get(key);
      if (existing) {
        existing.qty = Math.round(((Number(existing.qty) || 0) + validQty) * 100) / 100;
      } else {
        map.set(key, { color: cleanColor, qty: validQty });
      }
    }
  }
  return Array.from(map.values());
}

/**
 * Parse a color/variant cell from Excel/CSV.
 * Supports:
 *  - "কালো:2, লাল:3, নীল:1"
 *  - "Black=2; Red=3; Blue=1"
 *  - "কালো (2), লাল (3), নীল (1)"
 *  - "কালো - 2, লাল - 3"
 *  - "কালো ২, লাল ৩"
 *  - Plain color list: "কালো, লাল, নীল" (returns variants: [], colors: ['কালো', 'লাল', 'নীল'])
 */
export function parseColorVariantsInput(raw?: string): {
  colors: string[];
  variants: ProductColorVariant[];
  hasExplicitQty: boolean;
  totalQty: number;
} {
  if (!raw || !raw.trim()) {
    return { colors: [], variants: [], hasExplicitQty: false, totalQty: 0 };
  }

  const tokens = raw
    .split(/[,;\n|/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const colors: string[] = [];
  const colorKeySet = new Set<string>();
  const rawVariants: ProductColorVariant[] = [];
  let hasExplicitQty = false;

  for (const token of tokens) {
    const normalizedToken = normalizeDigits(token);

    // Match: "Name: 2", "Name = 2", "Name - 2", "Name (2)", "Name 2"
    const matchWithQty =
      normalizedToken.match(/^(.+?)\s*[:=\-–—]\s*(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টি|কপি|unit|units|কেজি|kg|লিটার|l|বক্স|box|ডজন|জোড়া|জোড়া|মিটার|m)?$/i) ||
      normalizedToken.match(/^(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টি|কপি)?\s*\)$/i) ||
      normalizedToken.match(/^([^\d:()=\-–—]+?)\s+(\d+(?:\.\d+)?)\s*(?:পিস|pcs|pc|টি|কপি|copy|copies)?$/i);

    if (matchWithQty) {
      const colorName = matchWithQty[1].trim().replace(/[:=\-–—]+$/, '').trim();
      const qtyNum = parseFloat(matchWithQty[2]);
      if (colorName && Number.isFinite(qtyNum) && qtyNum >= 0) {
        hasExplicitQty = true;
        rawVariants.push({ color: colorName, qty: Math.round(qtyNum * 100) / 100 });
        const key = colorName.toLowerCase();
        if (!colorKeySet.has(key)) {
          colorKeySet.add(key);
          colors.push(colorName);
        }
        continue;
      }
    }

    // Plain color name with no qty
    const cleanName = token.trim();
    if (cleanName) {
      const key = cleanName.toLowerCase();
      if (!colorKeySet.has(key)) {
        colorKeySet.add(key);
        colors.push(cleanName);
      }
      rawVariants.push({ color: cleanName, qty: 0 });
    }
  }

  if (!hasExplicitQty) {
    return { colors, variants: [], hasExplicitQty: false, totalQty: 0 };
  }

  const variants = mergeColorVariants([rawVariants]);
  const totalQty =
    Math.round(variants.reduce((sum, v) => sum + (Number(v.qty) || 0), 0) * 100) / 100;
  return {
    colors: variants.map((v) => v.color),
    variants,
    hasExplicitQty: true,
    totalQty,
  };
}

/**
 * Safely retrieve normalized color variants array if product tracks per-color stock.
 */
export function getProductColorVariants(product?: Product | null): ProductColorVariant[] {
  if (!product || !Array.isArray(product.colorVariants) || product.colorVariants.length === 0) {
    return [];
  }
  return product.colorVariants.filter((v) => v && String(v.color || '').trim().length > 0);
}

/**
 * Format color variants for spreadsheet export / CSV preview (e.g. "কালো:2, লাল:3, নীল:1").
 */
export function formatColorVariantsForExport(variants?: ProductColorVariant[]): string {
  if (!Array.isArray(variants) || variants.length === 0) return '';
  return variants
    .filter((v) => v && v.color?.trim())
    .map((v) => `${v.color.trim()}:${Number(v.qty) || 0}`)
    .join(', ');
}

/**
 * Find the remaining quantity for a specific color variant (returns undefined if untracked).
 */
export function getColorVariantQty(
  product: Product | null | undefined,
  colorName: string | undefined
): number | undefined {
  if (!colorName) return undefined;
  const variants = getProductColorVariants(product);
  if (variants.length === 0) return undefined;
  const key = colorName.trim().toLowerCase();
  const matched = variants.find((v) => v.color.trim().toLowerCase() === key);
  return matched ? Number(matched.qty) || 0 : undefined;
}

/**
 * Adjust a matching color variant's quantity by `delta` (negative to deduct, positive to restore).
 * Returns null if no variants exist or the color is not tracked.
 */
export function applyColorVariantDelta(
  variants: ProductColorVariant[] | undefined,
  colorName: string | undefined,
  delta: number
): ProductColorVariant[] | null {
  if (!Array.isArray(variants) || variants.length === 0 || !colorName || !colorName.trim() || delta === 0) {
    return null;
  }
  const key = colorName.trim().toLowerCase();
  const idx = variants.findIndex((v) => String(v?.color || '').trim().toLowerCase() === key);
  if (idx === -1) return null;

  const updated = variants.map((v, i) => {
    if (i !== idx) return { color: v.color, qty: Number(v.qty) || 0 };
    const nextQty = Math.max(0, Math.round(((Number(v.qty) || 0) + delta) * 100) / 100);
    return { color: v.color, qty: nextQty };
  });
  return updated;
}

/**
 * Convert a product's color list to a display string.
 */
export function getProductColorNames(product?: Product | null): string[] {
  if (!product) return [];
  const variants = getProductColorVariants(product);
  if (variants.length > 0) return variants.map((v) => v.color);
  if (Array.isArray(product.colors) && product.colors.length > 0) return product.colors;
  if (product.color && product.color.trim()) {
    return product.color
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
  }
  return [];
}
