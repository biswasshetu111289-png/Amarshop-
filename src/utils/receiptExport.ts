import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

export type ReceiptExportFormat = 'official' | 'thermal';

export interface ReceiptExportOptions {
  format: ReceiptExportFormat;
  posPaperWidth?: '80mm' | '58mm';
  pixelRatio?: number;
}

export function sanitizeFileName(raw: string): string {
  return (
    raw
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'money-receipt'
  );
}

export function normalizeWhatsAppPhone(raw: string): string {
  let clean = raw.replace(/[^0-9]/g, '');
  if (!clean) return '';
  if (clean.startsWith('01') && clean.length === 11) {
    clean = `88${clean}`;
  }
  return clean;
}

/**
 * Attempt to inline an image URL as a data URL so SVG foreignObject export never taints canvas.
 */
async function tryFetchAsDataUrl(url: string): Promise<string | null> {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2500);
        img.addEventListener(
          'load',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        img.addEventListener(
          'error',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    })
  );
}

/**
 * Replace any external images that cannot be fetched with CORS inside the export DOM
 * (saving & restoring original src/style in finally so live DOM is untouched).
 */
async function prepareExportImages(
  container: HTMLElement
): Promise<() => void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  const restores: Array<() => void> = [];

  for (const img of imgs) {
    const origSrc = img.getAttribute('src') || '';
    const origDisplay = img.style.display;
    if (!origSrc || origSrc.startsWith('data:')) continue;

    // Same-origin or CORS-fetchable image -> inline as data URL for reliability
    const dataUrl = await tryFetchAsDataUrl(origSrc);
    if (dataUrl) {
      img.setAttribute('src', dataUrl);
      restores.push(() => {
        img.setAttribute('src', origSrc);
      });
    } else {
      // Hide CORS-blocked external image only during export so canvas never fails
      img.style.display = 'none';
      restores.push(() => {
        img.style.display = origDisplay;
      });
    }
  }

  return () => {
    for (const restore of restores) {
      restore();
    }
  };
}

/**
 * Capture a rendered receipt DOM node into a crisp HTMLCanvasElement.
 * Uses html-to-image (SVG foreignObject) so Tailwind v4 oklch() colors and
 * complex Bengali conjunct shaping (যুক্তাক্ষর) render identically to the browser.
 */
export async function captureReceiptCanvas(
  element: HTMLElement,
  options: ReceiptExportOptions
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font readiness failures
    }
  }

  await waitForImages(element);
  const restoreImages = await prepareExportImages(element);

  const width = Math.ceil(element.scrollWidth || element.offsetWidth || 680);
  const height = Math.ceil(element.scrollHeight || element.offsetHeight || 400);
  const desiredRatio =
    options.pixelRatio ?? (options.format === 'thermal' ? 2.5 : 2);

  // Guard against overly huge mobile canvases on very long receipts
  const maxCanvasDimension = 8192;
  const safeRatio = Math.min(
    desiredRatio,
    maxCanvasDimension / Math.max(1, width),
    maxCanvasDimension / Math.max(1, height)
  );

  const baseConfig = {
    backgroundColor: '#ffffff',
    width,
    height,
    pixelRatio: Math.max(1.25, safeRatio),
    cacheBust: false,
    skipAutoScale: true,
    imagePlaceholder:
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    style: {
      margin: '0',
      opacity: '1',
      visibility: 'visible',
    },
  };

  try {
    try {
      return await toCanvas(element, {
        ...baseConfig,
        skipFonts: false,
      });
    } catch {
      // Fallback when cross-origin Google Fonts stylesheet blocks cssRules access
      return await toCanvas(element, {
        ...baseConfig,
        skipFonts: true,
      });
    }
  } finally {
    restoreImages();
  }
}

export async function generateReceiptImageBlob(
  element: HTMLElement,
  options: ReceiptExportOptions
): Promise<Blob> {
  const canvas = await captureReceiptCanvas(element, options);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1)
  );
  if (!blob) {
    throw new Error('Failed to generate PNG image blob');
  }
  return blob;
}

/**
 * Generate a crisp PDF Blob from the captured receipt canvas.
 * - Official mode: A4 portrait (210 × 297 mm), fits 1 page when short or slices cleanly across pages when long.
 * - Thermal mode: Exact POS roll width (80mm or 58mm) with auto-fitted height.
 */
export async function generateReceiptPdfBlob(
  element: HTMLElement,
  options: ReceiptExportOptions
): Promise<Blob> {
  const canvas = await captureReceiptCanvas(element, options);

  if (options.format === 'thermal') {
    const paperWidthMm = options.posPaperWidth === '58mm' ? 58 : 80;
    const marginMm = 2;
    const printableWidthMm = paperWidthMm - marginMm * 2;
    const contentHeightMm = (canvas.height / canvas.width) * printableWidthMm;
    const paperHeightMm = Math.max(60, contentHeightMm + marginMm * 2);

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [paperWidthMm, paperHeightMm],
      compress: true,
    });

    const imgData = canvas.toDataURL('image/png', 1);
    pdf.addImage(
      imgData,
      'PNG',
      marginMm,
      marginMm,
      printableWidthMm,
      contentHeightMm,
      undefined,
      'FAST'
    );
    return pdf.output('blob');
  }

  // Official A4 portrait PDF with automatic multi-page slicing for long item lists
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 8;
  const usableWidthMm = pageWidthMm - marginMm * 2;
  const usableHeightMm = pageHeightMm - marginMm * 2;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const fullHeightMm = (canvas.height / canvas.width) * usableWidthMm;

  if (fullHeightMm <= usableHeightMm) {
    // Fits nicely on 1 A4 page!
    const imgData = canvas.toDataURL('image/png', 1);
    pdf.addImage(
      imgData,
      'PNG',
      marginMm,
      marginMm,
      usableWidthMm,
      fullHeightMm,
      undefined,
      'FAST'
    );
    return pdf.output('blob');
  }

  // Multi-page slicing: slice original canvas into page-sized strips so there's zero overlap or squishing
  const pxPerMm = canvas.width / usableWidthMm;
  const pageSlicePx = Math.floor(usableHeightMm * pxPerMm);
  let yOffsetPx = 0;
  let pageIndex = 0;

  while (yOffsetPx < canvas.height) {
    const sliceHeightPx = Math.min(pageSlicePx, canvas.height - yOffsetPx);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        yOffsetPx,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    if (pageIndex > 0) {
      pdf.addPage('a4', 'portrait');
    }

    const sliceHeightMm = sliceHeightPx / pxPerMm;
    pdf.addImage(
      sliceCanvas.toDataURL('image/png', 1),
      'PNG',
      marginMm,
      marginMm,
      usableWidthMm,
      sliceHeightMm,
      undefined,
      'FAST'
    );

    yOffsetPx += sliceHeightPx;
    pageIndex += 1;
  }

  return pdf.output('blob');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export function canShareFiles(files: File[]): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

export function openWhatsAppChat(phone?: string, message?: string): void {
  const cleanPhone = phone ? normalizeWhatsAppPhone(phone) : '';
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  const url = cleanPhone
    ? `https://wa.me/${cleanPhone}${query}`
    : message
    ? `https://wa.me/?text=${encodeURIComponent(message)}`
    : 'https://wa.me/';

  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
