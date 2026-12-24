import { ProductColorVariant } from '../types';
import {
  mergeColorVariants,
  parseColorVariantsInput,
} from './colorVariants';

export interface ParsedProductRow {
  name: string;
  qty: number;
  unit: string;
  buyPrice: number;
  sellPrice: number;
  category: string;
  color?: string;
  colors?: string[];
  colorVariants?: ProductColorVariant[];
  packagingPrice?: number;
  barcode?: string;
}

export interface ParsedSaleRow {
  productName: string;
  qty: number;
  unit: string;
  price: number;
  date: string;
  payment: 'নগদ' | 'বাকি';
  customer: string;
}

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

function parseFlexibleNumber(raw: string | undefined): number {
  if (!raw) return 0;
  const converted = raw.replace(/[০-৯]/g, (ch) => BENGALI_TO_ENG_DIGITS[ch] ?? ch);
  return parseFloat(converted.replace(/[^0-9.]/g, '')) || 0;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Robust CSV Line Parser handling quotes and commas
 */
function parseCSVLine(text: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

const PRODUCT_TEMPLATE_HEADERS = [
  'name',
  'qty',
  'unit',
  'buyPrice',
  'sellPrice',
  'category',
  'color',
  'colorVariants',
  'packagingPrice',
  'barcode',
];

const PRODUCT_TEMPLATE_SAMPLE_ROWS: string[][] = [
  // Method 1: Single row with multiple colors & quantities in colorVariants column
  [
    'মেনস লেদার ওয়ালেট',
    '6',
    'পিস',
    '350',
    '650',
    'Wallet',
    '',
    'কালো:2, লাল:3, নীল:1',
    '20',
    '200100200301',
  ],
  // Method 2: Multiple rows with same product name (one row per color & qty - auto-merged!)
  [
    'লেডিস শোল্ডার ব্যাগ',
    '2',
    'পিস',
    '750',
    '1250',
    'Bag',
    'কালো',
    '',
    '30',
    '200100200302',
  ],
  [
    'লেডিস শোল্ডার ব্যাগ',
    '3',
    'পিস',
    '750',
    '1250',
    'Bag',
    'লাল',
    '',
    '30',
    '200100200302',
  ],
  [
    'লেডিস শোল্ডার ব্যাগ',
    '1',
    'পিস',
    '750',
    '1250',
    'Bag',
    'নীল',
    '',
    '30',
    '200100200302',
  ],
  // Method 3: Simple single-color product
  [
    'ক্লাসিক মেনস ওয়াচ',
    '10',
    'পিস',
    '500',
    '950',
    'Watch',
    'সোনালী',
    '',
    '25',
    '200100200303',
  ],
];

export function downloadProductCSVTemplate(): void {
  const csvLines = [
    PRODUCT_TEMPLATE_HEADERS.join(','),
    ...PRODUCT_TEMPLATE_SAMPLE_ROWS.map((r) =>
      r.map((v) => (v.includes(',') || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v)).join(',')
    ),
  ];
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'amar_business_product_color_template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Download a formatted Excel Workbook (.xls) template with color+quantity sample rows
 * and a dedicated Bengali instructions sheet.
 */
export function downloadProductExcelTemplate(): void {
  const buildRow = (cells: string[], isHeader = false) =>
    `<Row>${cells
      .map((val) => {
        const isNum = !isHeader && val !== '' && /^\d+(\.\d+)?$/.test(val);
        const type = isNum ? 'Number' : 'String';
        const styleAttr = isHeader ? ' ss:StyleID="Header"' : '';
        return `<Cell${styleAttr}><Data ss:Type="${type}">${escapeXml(val)}</Data></Cell>`;
      })
      .join('')}</Row>`;

  const productSheetRows = [
    buildRow(PRODUCT_TEMPLATE_HEADERS, true),
    ...PRODUCT_TEMPLATE_SAMPLE_ROWS.map((r) => buildRow(r, false)),
  ].join('');

  const guideRows = [
    buildRow(['বিষয়', 'বিস্তারিত নিয়ম ও উদাহরণ'], true),
    buildRow([
      'পদ্ধতি ১ (এক সারিতে সব কালার ও সংখ্যা)',
      'colorVariants কলামে লিখুন: কালো:2, লাল:3, নীল:1 (qty কলামে মোট সংখ্যা 6 লিখুন অথবা ফাঁকা রাখলেও অ্যাপ অটো যোগ করে নেবে)।',
    ]),
    buildRow([
      'পদ্ধতি ২ (আলাদা সারিতে প্রতিটি কালার)',
      'একই প্রোডাক্টের নাম (name) লিখে প্রতি সারিতে আলাদা color ও qty দিন। যেমন: সারি ১: লেডিস ব্যাগ | 2 | কালো, সারি ২: লেডিস ব্যাগ | 3 | লাল, সারি ৩: লেডিস ব্যাগ | 1 | নীল। অ্যাপ অটো একসাথে মোট 6 পিস করে নেবে!',
    ]),
    buildRow([
      'সমর্থিত ফরমেট',
      'কালো:2, লাল:3 অথবা Black:2, Red:3 অথবা কালো=2, লাল=3 অথবা কালো (2), লাল (3) অথবা বাংলা সংখ্যা কালো:২, লাল:৩।',
    ]),
    buildRow([
      'আবশ্যিক কলাম',
      'name (পণ্যের নাম), qty (পরিমাণ — colorVariants দিলে ফাঁকা থাকলেও হবে), sellPrice (বিক্রয় মূল্য)।',
    ]),
    buildRow([
      'আপলোড করার নিয়ম',
      'এক্সেলে ডাটা পূরণ করে সরাসরি Excel XML (.xml / .xls) অথবা "CSV UTF-8 (.csv)" ফরমেটে সেভ করুন, তারপর অ্যাপে "ইমপোর্ট" বাটনে ক্লিক করে আপলোড করুন। (স্যাম্পল সারিগুলো ডিলিট করে আপনার আসল পণ্য লিখুন।)',
    ]),
  ].join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Products_Template">
  <Table>${productSheetRows}</Table>
 </Worksheet>
 <Worksheet ss:Name="Instructions_BN">
  <Table>${guideRows}</Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'amar_business_product_color_template.xls';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const SS_NS = 'urn:schemas-microsoft-com:office:spreadsheet';

function getXmlAttr(el: Element, localName: string): string | null {
  return (
    el.getAttribute(`ss:${localName}`) ||
    el.getAttributeNS(SS_NS, localName) ||
    el.getAttribute(localName)
  );
}

/**
 * Parse Excel 2003 SpreadsheetML XML (.xml or .xls saved from Excel / our template).
 */
function parseSpreadsheetML(xmlContent: string): string[][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, 'text/xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error('XML ফাইলটি সঠিকভাবে পড়া যায়নি (invalid XML)।');
  }

  const worksheets = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'Worksheet'
  );
  if (worksheets.length === 0) return [];

  // Prefer the data worksheet (skip instructions sheet)
  const targetSheet =
    worksheets.find((ws) => {
      const wsName = (getXmlAttr(ws, 'Name') || '').toLowerCase();
      return (
        wsName.includes('product') ||
        wsName.includes('stock') ||
        wsName.includes('item') ||
        wsName.includes('template')
      );
    }) ||
    worksheets.find((ws) => {
      const wsName = (getXmlAttr(ws, 'Name') || '').toLowerCase();
      return !wsName.includes('instruction') && !wsName.includes('guide');
    }) ||
    worksheets[0];

  const rows: string[][] = [];
  const rowElements = Array.from(targetSheet.getElementsByTagName('*')).filter(
    (el) => el.localName === 'Row'
  );

  for (const rowEl of rowElements) {
    const cells = Array.from(rowEl.children).filter((el) => el.localName === 'Cell');
    if (cells.length === 0) continue;

    const rowValues: string[] = [];
    let colIdx = 0;

    for (const cellEl of cells) {
      const indexAttr = getXmlAttr(cellEl, 'Index');
      if (indexAttr) {
        const parsedIdx = parseInt(indexAttr, 10);
        if (!Number.isNaN(parsedIdx) && parsedIdx >= 1) {
          colIdx = parsedIdx - 1;
        }
      }

      const dataEl = Array.from(cellEl.children).find((el) => el.localName === 'Data');
      const value = (dataEl ? dataEl.textContent : cellEl.textContent) ?? '';

      while (rowValues.length < colIdx) {
        rowValues.push('');
      }
      rowValues[colIdx] = value.trim();

      const mergeAcrossAttr = getXmlAttr(cellEl, 'MergeAcross');
      const mergeAcross = mergeAcrossAttr ? parseInt(mergeAcrossAttr, 10) || 0 : 0;
      colIdx += 1 + Math.max(0, mergeAcross);
    }

    if (rowValues.some((v) => v.length > 0)) {
      rows.push(rowValues);
    }
  }

  return rows;
}

/**
 * Parse an HTML table saved with .xls extension.
 */
function parseHtmlTableSpreadsheet(htmlContent: string): string[][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlContent, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return [];

  const rows: string[][] = [];
  const trList = Array.from(table.querySelectorAll('tr'));
  for (const tr of trList) {
    const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
      (cell.textContent || '').trim()
    );
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

/**
 * Convert a 2D spreadsheet matrix (row 0 = headers) into merged ParsedProductRow items.
 * Handles both:
 *  - Option 1: Single row with `colorVariants` (e.g. "কালো:2, লাল:3, নীল:1")
 *  - Option 2: Multiple rows sharing the same product name (auto-merged per price tier!)
 */
function parseProductMatrix(matrix: string[][]): { rows: ParsedProductRow[]; errors: string[] } {
  if (matrix.length <= 1) {
    return {
      rows: [],
      errors: ['ফাইলে কোনো ডেটা পাওয়া যায়নি বা শুধু হেডার রয়েছে।'],
    };
  }

  const rawHeaders = matrix[0].map((h) =>
    String(h || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF]/gi, '')
  );

  // Find indices for headers (supports English & Bengali headers)
  const nameIdx = rawHeaders.findIndex(
    (h) => h.includes('name') || h.includes('নাম') || h.includes('product') || h.includes('পণ্য')
  );
  const qtyIdx = rawHeaders.findIndex(
    (h) =>
      h.includes('qty') ||
      h.includes('পরিমাণ') ||
      h.includes('quantity') ||
      h.includes('stock') ||
      h.includes('মজুদ') ||
      h.includes('সংখ্যা')
  );
  const unitIdx = rawHeaders.findIndex((h) => h.includes('unit') || h.includes('একক'));
  const buyPriceIdx = rawHeaders.findIndex(
    (h) =>
      h.includes('buy') ||
      h.includes('cost') ||
      h.includes('ক্রয়') ||
      h.includes('ক্রয়') ||
      h.includes('কেনা') ||
      h.includes('purchase')
  );
  const packagingIdx = rawHeaders.findIndex(
    (h) => h.includes('pack') || h.includes('প্যাকেজিং') || h.includes('প্যাক')
  );
  // Match explicit sell-price column FIRST so "buyPrice" or "packagingPrice" never matches via generic "price"!
  const explicitSellIdx = rawHeaders.findIndex(
    (h, idx) =>
      idx !== buyPriceIdx &&
      idx !== packagingIdx &&
      (h.includes('sell') ||
        h.includes('sale') ||
        h.includes('বিক্রয়') ||
        h.includes('বিক্রয়') ||
        h.includes('বেচা') ||
        h.includes('mrp'))
  );
  const sellPriceIdx =
    explicitSellIdx !== -1
      ? explicitSellIdx
      : rawHeaders.findIndex(
          (h, idx) =>
            idx !== buyPriceIdx &&
            idx !== packagingIdx &&
            (h.includes('price') || h.includes('rate') || h.includes('দাম') || h.includes('মূল্য'))
        );
  const catIdx = rawHeaders.findIndex(
    (h) => h.includes('category') || h.includes('ক্যাটাগরি') || h.includes('টাইপ')
  );
  const colorVariantsIdx = rawHeaders.findIndex(
    (h) =>
      h.includes('colorvariant') ||
      h.includes('colourvariant') ||
      h.includes('variant') ||
      h.includes('কালারস্টক') ||
      h.includes('কালারভ্যারিয়েন্ট') ||
      h.includes('কালারভ্যারিয়েন্ট') ||
      h.includes('রংসংখ্যা') ||
      h.includes('কালারসংখ্যা')
  );
  const colorIdx = rawHeaders.findIndex(
    (h, idx) =>
      idx !== colorVariantsIdx &&
      (h.includes('color') ||
        h.includes('colour') ||
        h.includes('কালার') ||
        h.includes('রং') ||
        h.includes('রঙ'))
  );
  const barcodeIdx = rawHeaders.findIndex(
    (h) => h.includes('barcode') || h.includes('sku') || h.includes('বারকোড') || h.includes('কোড')
  );

  if (nameIdx === -1 || (qtyIdx === -1 && colorVariantsIdx === -1) || sellPriceIdx === -1) {
    return {
      rows: [],
      errors: [
        'হেডারে প্রয়োজনীয় কলাম পাওয়া যায়নি। আবশ্যিক হেডার: name, qty, sellPrice (সাথে unit, buyPrice, category, color, colorVariants, packagingPrice, barcode দিতে পারেন)',
      ],
    };
  }

  interface GroupedEntry {
    baseNameLower: string;
    row: ParsedProductRow;
  }

  // Group by product name + buyPrice + sellPrice so identical models with DIFFERENT prices
  // (e.g., SKMEI ৳450 vs SKMEI ৳2500) are NEVER silently overwritten into one price!
  const groupedEntries = new Map<string, GroupedEntry>();
  const priceTiersByName = new Map<string, Set<string>>();
  const errors: string[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const cols = matrix[i];
    if (!cols || cols.length === 0 || cols.every((c) => !String(c || '').trim())) continue;

    const name = String(cols[nameIdx] || '').trim();
    if (!name) {
      errors.push(`সারি ${i + 1}: প্রোডাক্টের নাম নেই।`);
      continue;
    }

    const rawQtyStr = qtyIdx !== -1 ? cols[qtyIdx] : '';
    let qty = parseFlexibleNumber(rawQtyStr);
    const unit = unitIdx !== -1 && cols[unitIdx] ? String(cols[unitIdx]).trim() : 'পিস';
    const buyPrice = buyPriceIdx !== -1 ? parseFlexibleNumber(cols[buyPriceIdx]) : 0;
    const sellPrice = parseFlexibleNumber(cols[sellPriceIdx]);
    const category = catIdx !== -1 ? String(cols[catIdx] || '').trim() : '';
    const rawColor = colorIdx !== -1 ? String(cols[colorIdx] || '').trim() : '';
    const rawVariants = colorVariantsIdx !== -1 ? String(cols[colorVariantsIdx] || '').trim() : '';
    const packagingPrice = packagingIdx !== -1 ? parseFlexibleNumber(cols[packagingIdx]) : 0;
    const barcode = barcodeIdx !== -1 ? String(cols[barcodeIdx] || '').trim() : '';

    // Parse colorVariants column first, then fallback to color column (supports "কালো:2, লাল:3" in either!)
    const parsedFromVariantsCol = parseColorVariantsInput(rawVariants);
    const parsedFromColorCol = parseColorVariantsInput(rawColor);

    let rowVariants: ProductColorVariant[] = [];
    let rowColors: string[] = [];

    if (parsedFromVariantsCol.hasExplicitQty) {
      rowVariants = parsedFromVariantsCol.variants;
      rowColors = parsedFromVariantsCol.colors;
      if (qty <= 0 && parsedFromVariantsCol.totalQty > 0) {
        qty = parsedFromVariantsCol.totalQty;
      }
    } else if (parsedFromColorCol.hasExplicitQty) {
      rowVariants = parsedFromColorCol.variants;
      rowColors = parsedFromColorCol.colors;
      if (qty <= 0 && parsedFromColorCol.totalQty > 0) {
        qty = parsedFromColorCol.totalQty;
      }
    } else {
      rowColors =
        parsedFromColorCol.colors.length > 0
          ? parsedFromColorCol.colors
          : parsedFromVariantsCol.colors;
    }

    const baseNameLower = name.toLowerCase();
    const priceKey = `${buyPrice}__${sellPrice}`;
    const groupKey = `${baseNameLower}__${priceKey}`;

    if (!priceTiersByName.has(baseNameLower)) {
      priceTiersByName.set(baseNameLower, new Set());
    }
    priceTiersByName.get(baseNameLower)!.add(priceKey);

    const existingEntry = groupedEntries.get(groupKey);

    if (existingEntry) {
      const existing = existingEntry.row;
      // Multi-row grouping: same product name & same price on multiple rows (e.g. Black=2, Red=3, Blue=1)
      const incomingVariants: ProductColorVariant[] =
        rowVariants.length > 0
          ? rowVariants
          : rowColors.length === 1 && qty > 0
          ? [{ color: rowColors[0], qty }]
          : rowColors.length === 0 && qty > 0
          ? [{ color: 'সাধারণ', qty }]
          : [];

      const existingVariants: ProductColorVariant[] =
        existing.colorVariants && existing.colorVariants.length > 0
          ? existing.colorVariants
          : existing.colors && existing.colors.length === 1 && existing.qty > 0
          ? [{ color: existing.colors[0], qty: existing.qty }]
          : !existing.colors?.length && existing.qty > 0
          ? [{ color: 'সাধারণ', qty: existing.qty }]
          : [];

      if (incomingVariants.length > 0 || existingVariants.length > 0) {
        const merged = mergeColorVariants([existingVariants, incomingVariants]);
        existing.colorVariants = merged;
        existing.colors = merged.map((v) => v.color);
        existing.color = existing.colors.join(', ');
        existing.qty =
          Math.round(merged.reduce((sum, v) => sum + (Number(v.qty) || 0), 0) * 100) / 100;
      } else {
        existing.qty = Math.round((existing.qty + qty) * 100) / 100;
        const mergedColorSet = new Set([...(existing.colors || []), ...rowColors]);
        existing.colors = Array.from(mergedColorSet);
        existing.color = existing.colors.join(', ');
      }

      if (!existing.category && category) existing.category = category;
      if (!existing.barcode && barcode) existing.barcode = barcode;
      if (!existing.buyPrice && buyPrice > 0) existing.buyPrice = buyPrice;
      if (!existing.sellPrice && sellPrice > 0) existing.sellPrice = sellPrice;
      if (!existing.packagingPrice && packagingPrice > 0) {
        existing.packagingPrice = packagingPrice;
      }
    } else {
      groupedEntries.set(groupKey, {
        baseNameLower,
        row: {
          name,
          qty,
          unit,
          buyPrice,
          sellPrice,
          category,
          color: rowColors.join(', '),
          colors: rowColors,
          colorVariants: rowVariants,
          packagingPrice,
          barcode,
        },
      });
    }
  }

  // If the exact same product name appears with multiple price tiers in the file
  // (e.g. "SKMEI" at ৳450 and "SKMEI" at ৳2500), append the sell price so both are kept separately!
  const resultRows: ParsedProductRow[] = [];
  for (const entry of groupedEntries.values()) {
    const tierSet = priceTiersByName.get(entry.baseNameLower);
    const hasMultiplePriceTiers = tierSet && tierSet.size > 1;
    if (hasMultiplePriceTiers) {
      const priceLabel =
        entry.row.sellPrice > 0
          ? `৳${entry.row.sellPrice}`
          : `ক্রয় ৳${entry.row.buyPrice}`;
      resultRows.push({
        ...entry.row,
        name: `${entry.row.name} (${priceLabel})`,
      });
    } else {
      resultRows.push(entry.row);
    }
  }

  return { rows: resultRows, errors };
}

/**
 * Parse a delimited line with support for custom separator (comma or semicolon).
 */
function parseDelimitedLine(text: string, delimiter: ',' | ';'): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Unified product file parser supporting:
 *  - Excel 2003 XML SpreadsheetML (.xml / .xls)
 *  - HTML table (.xls)
 *  - CSV (.csv, comma or semicolon separated, UTF-8 / BOM)
 */
export function parseProductCSV(rawContent: string): { rows: ParsedProductRow[]; errors: string[] } {
  const cleanedContent = rawContent.replace(/^\uFEFF/, '').trim();
  if (!cleanedContent) {
    return { rows: [], errors: ['ফাইলটি ফাঁকা বা কোনো ডেটা নেই।'] };
  }

  const headSample = cleanedContent.slice(0, 1200).toLowerCase();

  // Detect Excel SpreadsheetML XML (.xml / .xls saved by Excel or our template)
  if (
    headSample.includes('<workbook') ||
    headSample.includes('urn:schemas-microsoft-com:office:spreadsheet') ||
    headSample.includes('mso-application progid="excel.sheet"')
  ) {
    try {
      const matrix = parseSpreadsheetML(cleanedContent);
      return parseProductMatrix(matrix);
    } catch (err: any) {
      return {
        rows: [],
        errors: [err?.message || 'Excel XML ফাইলটি পড়া যায়নি।'],
      };
    }
  }

  // Detect HTML table saved as .xls
  if (headSample.includes('<table') && headSample.includes('<tr')) {
    const matrix = parseHtmlTableSpreadsheet(cleanedContent);
    if (matrix.length > 0) {
      return parseProductMatrix(matrix);
    }
  }

  // Detect ZIP/XLSX binary mistakenly uploaded as text
  if (cleanedContent.startsWith('PK\x03\x04')) {
    return {
      rows: [],
      errors: [
        'এই ফাইলটি আধুনিক .xlsx ফরমেটের। অনুগ্রহ করে Excel থেকে File > Save As > "CSV UTF-8 (.csv)" অথবা "XML Spreadsheet 2003 (.xml)" ফরমেটে সেভ করে আপলোড করুন।',
      ],
    };
  }

  const lines = cleanedContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length <= 1) {
    return { rows: [], errors: ['CSV ফাইলে কোনো ডেটা পাওয়া যায়নি বা শুধু হেডার রয়েছে।'] };
  }

  // Auto-detect delimiter (comma vs semicolon)
  const commaCols = parseDelimitedLine(lines[0], ',').length;
  const semiCols = parseDelimitedLine(lines[0], ';').length;
  const delimiter: ',' | ';' = commaCols <= 1 && semiCols > 1 ? ';' : ',';

  const matrix = lines.map((line) => parseDelimitedLine(line, delimiter));
  return parseProductMatrix(matrix);
}

export function parseSaleCSV(csvContent: string): { rows: ParsedSaleRow[]; errors: string[] } {
  const cleanedContent = csvContent.replace(/^\uFEFF/, '');
  const lines = cleanedContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length <= 1) {
    return { rows: [], errors: ['CSV ফাইলে কোনো ডেটা পাওয়া যায়নি বা শুধু হেডার রয়েছে।'] };
  }

  const rawHeaders = parseCSVLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]/gi, '')
  );

  const nameIdx = rawHeaders.findIndex((h) => h.includes('product') || h.includes('name') || h.includes('নাম'));
  const qtyIdx = rawHeaders.findIndex((h) => h.includes('qty') || h.includes('পরিমাণ') || h.includes('quantity'));
  const unitIdx = rawHeaders.findIndex((h) => h.includes('unit') || h.includes('একক'));
  const priceIdx = rawHeaders.findIndex((h) => h.includes('price') || h.includes('দাম') || h.includes('বিক্রয়') || h.includes('বিক্রয়') || h.includes('sell'));
  const dateIdx = rawHeaders.findIndex((h) => h.includes('date') || h.includes('তারিখ'));
  const payIdx = rawHeaders.findIndex((h) => h.includes('payment') || h.includes('পরিশোধ') || h.includes('পেমেন্ট') || h.includes('type'));
  const custIdx = rawHeaders.findIndex((h) => h.includes('customer') || h.includes('কাস্টমার') || h.includes('ক্রেতা') || h.includes('client'));

  if (nameIdx === -1 || qtyIdx === -1) {
    return {
      rows: [],
      errors: ['হেডারে প্রয়োজনীয় কলাম পাওয়া যায়নি। প্রয়োজনীয় হেডার: productName, qty, unit, price, date, payment, customer'],
    };
  }

  const rows: ParsedSaleRow[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    if (cols.length === 0 || (cols.length === 1 && cols[0] === '')) continue;

    const productName = cols[nameIdx] || '';
    if (!productName) {
      errors.push(`সারি ${i + 1}: প্রোডাক্টের নাম নেই।`);
      continue;
    }

    const qty = parseFloat(cols[qtyIdx]?.replace(/[^0-9.]/g, '') || '0') || 0;
    const unit = unitIdx !== -1 && cols[unitIdx] ? cols[unitIdx] : 'পিস';
    const price = priceIdx !== -1 ? parseFloat(cols[priceIdx]?.replace(/[^0-9.]/g, '') || '0') || 0 : 0;
    
    let date = dateIdx !== -1 ? cols[dateIdx] : '';
    if (!date || !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
      const today = new Date().toISOString().split('T')[0];
      date = today;
    }

    let paymentStr = payIdx !== -1 ? cols[payIdx]?.trim() : 'নগদ';
    const payment: 'নগদ' | 'বাকি' =
      paymentStr.toLowerCase().includes('বাকি') ||
      paymentStr.toLowerCase().includes('credit') ||
      paymentStr.toLowerCase().includes('due')
        ? 'বাকি'
        : 'নগদ';

    const customer = custIdx !== -1 ? cols[custIdx]?.trim() || '' : '';

    rows.push({
      productName,
      qty,
      unit,
      price,
      date,
      payment,
      customer,
    });
  }

  return { rows, errors };
}
