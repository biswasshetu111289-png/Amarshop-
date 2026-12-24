import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sale } from '../types';
import {
  amountInWords,
  formatBengaliDate,
  formatCurrency,
  formatPaymentMethod,
  formatPaymentType,
  formatQty,
  getTodayString,
  toBengaliNumber,
} from '../utils/formatters';
import { useToast } from '../context/ToastContext';
import { useLanguage } from '../context/LanguageContext';
import {
  canShareFiles,
  copyImageBlobToClipboard,
  downloadBlob,
  generateReceiptImageBlob,
  generateReceiptPdfBlob,
  normalizeWhatsAppPhone,
  openWhatsAppChat,
  sanitizeFileName,
} from '../utils/receiptExport';
import {
  Calendar,
  Check,
  Copy,
  Download,
  FileDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Printer,
  Receipt,
  Share2,
  X,
} from 'lucide-react';

interface InvoiceModalProps {
  sale?: Sale;
  sales?: Sale[];
  mode?: 'sale' | 'due_statement';
  customerNameOverride?: string;
  customerPhoneOverride?: string;
  shopName?: string;
  shopPhone?: string;
  shopAddress?: string;
  logoUrl?: string;
  onClose: () => void;
  onNextSale?: () => void;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  sale,
  sales,
  mode = 'sale',
  customerNameOverride,
  customerPhoneOverride,
  shopName = 'আমার দোকান',
  shopPhone = '',
  shopAddress = '',
  logoUrl,
  onClose,
  onNextSale,
}) => {
  const { language } = useLanguage();
  const { showToast } = useToast();
  const isDueStatement = mode === 'due_statement';

  const items = useMemo<Sale[]>(() => {
    const raw = sales && sales.length > 0 ? sales : sale ? [sale] : [];
    if (isDueStatement) {
      return [...raw].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    }
    return raw;
  }, [sale, sales, isDueStatement]);

  const primary = items[0];

  const [whatsappPhone, setWhatsappPhone] = useState(
    () =>
      customerPhoneOverride?.trim() ||
      items.find((s) => s.customerPhone?.trim())?.customerPhone ||
      ''
  );
  const [copied, setCopied] = useState(false);
  const [printMode, setPrintMode] = useState<'official' | 'thermal'>('official');
  const [posPaperWidth, setPosPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [exportingType, setExportingType] = useState<
    'wa-image' | 'wa-pdf' | 'dl-image' | 'dl-pdf' | null
  >(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const [receiptNote, setReceiptNote] = useState(() => {
    const existingNote =
      items.find((s) => s.collectionNotes?.trim() || s.notes?.trim())?.collectionNotes ||
      items.find((s) => s.notes?.trim())?.notes ||
      '';
    if (existingNote) return existingNote;
    if (isDueStatement) {
      return language === 'bn'
        ? 'সম্মানিত গ্রাহক, অনুগ্রহ করে সুবিধাজনক সময়ে উপরের বকেয়া টাকা পরিশোধ করার জন্য অনুরোধ করা হলো।'
        : 'Dear valued customer, kindly settle the outstanding due balance at your earliest convenience.';
    }
    return '';
  });

  // Isolate receipt portal when modal is open so browser Print / PDF never prints background app height
  useEffect(() => {
    document.body.classList.add('receipt-modal-open');
    return () => {
      document.body.classList.remove('receipt-modal-open');
      document.body.classList.remove('printing-receipt');
    };
  }, []);

  if (!primary) return null;

  const statementDate = getTodayString();
  const receiptNo = isDueStatement
    ? `DUE-${statementDate.replace(/-/g, '').slice(-6)}`
    : primary.invoiceGroupId
    ? primary.invoiceGroupId
    : `MR-${primary.id ? primary.id.slice(-6).toUpperCase() : Date.now().toString().slice(-6)}`;

  const displayLogo =
    logoUrl || '/assets/aistudio/file_00000000c2a882309c8990fa8c4569eb_c897d5b0.png';

  const customerName =
    customerNameOverride?.trim() ||
    items.find((s) => s.customer?.trim())?.customer?.trim() ||
    (language === 'bn' ? 'সাধারণ ক্রেতা' : 'Walk-in Customer');
  const customerPhone =
    customerPhoneOverride?.trim() ||
    items.find((s) => s.customerPhone?.trim())?.customerPhone?.trim() ||
    '';

  const grossSubtotal =
    Math.round(
      items.reduce((sum, s) => {
        const lineSub =
          s.subtotal !== undefined ? Number(s.subtotal) : Number(s.price || 0) * Number(s.qty || 0);
        return sum + lineSub;
      }, 0) * 100
    ) / 100;

  const totalDiscount =
    Math.round(
      items.reduce((sum, s) => sum + Number(s.discount || 0), 0) * 100
    ) / 100;

  const grandTotal =
    Math.round(items.reduce((sum, s) => sum + Number(s.total || 0), 0) * 100) / 100;

  const totalPaid =
    Math.round(
      items.reduce((sum, s) => {
        if (s.paidAmount !== undefined) return sum + Number(s.paidAmount || 0);
        return sum + (s.payment === 'নগদ' ? Number(s.total || 0) : 0);
      }, 0) * 100
    ) / 100;

  const totalDue = Math.max(
    0,
    Math.round(
      items.reduce((sum, s) => {
        if (s.dueAmount !== undefined) return sum + Number(s.dueAmount || 0);
        return sum + (s.payment === 'বাকি' ? Number(s.total || 0) : 0);
      }, 0) * 100
    ) / 100
  );

  const uniqueMethods = Array.from(
    new Set(
      items
        .map((s) => (s.payment === 'বাকি' ? 'বাকি' : s.paymentMethod || 'নগদ'))
        .filter(Boolean)
    )
  );
  const paymentMethodLabel = uniqueMethods
    .map((m) => formatPaymentMethod(m, language))
    .join(', ');

  const statusText =
    totalDue <= 0
      ? language === 'bn'
        ? 'সম্পূর্ণ পরিশোধিত (নগদ)'
        : 'Fully Paid'
      : totalPaid > 0
      ? language === 'bn'
        ? 'আংশিক পরিশোধিত'
        : 'Partially Paid'
      : language === 'bn'
      ? 'বাকি (Credit)'
      : 'Due / Credit';

  const collectionDate = items.find((s) => s.collectionDate)?.collectionDate;
  const wordsText = amountInWords(isDueStatement ? totalDue : grandTotal, language);

  // Format Text Receipt for WhatsApp / SMS / Messenger
  const generateReceiptText = () => {
    if (isDueStatement) {
      const dueItemLines = items.map((item, idx) => {
        const no = toBengaliNumber(idx + 1);
        const colorText = item.color ? ` (${item.color})` : '';
        const itemPaid =
          item.paidAmount !== undefined
            ? Number(item.paidAmount || 0)
            : item.payment === 'নগদ'
            ? Number(item.total || 0)
            : 0;
        const itemDue =
          item.dueAmount !== undefined
            ? Number(item.dueAmount || 0)
            : item.payment === 'বাকি'
            ? Number(item.total || 0)
            : 0;
        const paidPart =
          itemPaid > 0 ? ` | জমা: ৳ ${itemPaid.toLocaleString('en-US')}` : '';
        return `${no}. [${formatBengaliDate(item.date, 'bn')}] ${item.productName}${colorText}\n   ${formatQty(item.qty, item.unit, 'bn')} × ৳ ${Number(item.price).toLocaleString('en-US')} = ৳ ${Number(item.total).toLocaleString('en-US')}${paidPart} | *বাকি: ৳ ${itemDue.toLocaleString('en-US')}*`;
      });

      const lines = [
        `🧾 *বকেয়া বিল স্টেটমেন্ট ও মানি রিসিট*`,
        `🏪 *${shopName}*`,
        shopAddress ? `📍 ${shopAddress}` : '',
        shopPhone ? `📞 ${shopPhone}` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `📄 স্টেটমেন্ট নং: #${receiptNo}`,
        `📅 তারিখ: ${formatBengaliDate(statementDate, 'bn')}`,
        `👤 সম্মানিত গ্রাহক: ${customerName}`,
        customerPhone ? `📱 মোবাইল: ${customerPhone}` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `প্রিয় গ্রাহক, আপনার নিকট মোট বকেয়া বিলের বিস্তারিত হিসাব নিচে দেওয়া হলো:`,
        ``,
        `📦 *বকেয়া লেনদেনের বিবরণ (${toBengaliNumber(items.length)} টি আইটেম):*`,
        ...dueItemLines,
        `━━━━━━━━━━━━━━━━━━━━`,
        `🧾 মোট বিল: ৳ ${grandTotal.toLocaleString('en-US')}`,
        totalPaid > 0
          ? `✅ এ পর্যন্ত পরিশোধিত: ৳ ${totalPaid.toLocaleString('en-US')}`
          : '',
        `⚠️ *সর্বমোট বকেয়া পাওনা:* ৳ ${totalDue.toLocaleString('en-US')}`,
        `🗣️ কথায় (বকেয়া): ${amountInWords(totalDue, 'bn')}`,
        receiptNote.trim() ? `📝 বার্তা: ${receiptNote.trim()}` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `বকেয়া টাকা পরিশোধ করে আমাদের সহযোগিতা করুন। ধন্যবাদ!`,
      ].filter(Boolean);

      return lines.join('\n');
    }

    const itemLines = items.map((item, idx) => {
      const no = toBengaliNumber(idx + 1);
      const colorText = item.color ? ` (${item.color})` : '';
      const discText =
        Number(item.discount || 0) > 0
          ? ` (ছাড়: -৳ ${Number(item.discount).toLocaleString('en-US')})`
          : '';
      return `${no}. ${item.productName}${colorText}\n   ${formatQty(item.qty, item.unit, 'bn')} × ৳ ${Number(item.price).toLocaleString('en-US')}${discText} = ৳ ${Number(item.total).toLocaleString('en-US')}`;
    });

    const lines = [
      `🧾 *মানি রিসিট / MONEY RECEIPT*`,
      `🏪 *${shopName}*`,
      shopAddress ? `📍 ${shopAddress}` : '',
      shopPhone ? `📞 ${shopPhone}` : '',
      `━━━━━━━━━━━━━━━━━━━━`,
      `📄 রিসিট নং: #${receiptNo}`,
      `📅 তারিখ: ${formatBengaliDate(primary.date, 'bn')}`,
      `👤 ক্রেতা: ${customerName}`,
      customerPhone ? `📱 মোবাইল: ${customerPhone}` : '',
      `━━━━━━━━━━━━━━━━━━━━`,
      `📦 *পণ্যের বিবরণ (${toBengaliNumber(items.length)} টি আইটেম):*`,
      ...itemLines,
      `━━━━━━━━━━━━━━━━━━━━`,
      totalDiscount > 0
        ? `🧾 সাবটোটাল: ৳ ${grossSubtotal.toLocaleString('en-US')}`
        : '',
      totalDiscount > 0
        ? `🏷️ ডিসকাউন্ট / ছাড়: -৳ ${totalDiscount.toLocaleString('en-US')}`
        : '',
      `💵 *সর্বমোট বিল:* ৳ ${grandTotal.toLocaleString('en-US')}`,
      `🗣️ কথায়: ${amountInWords(grandTotal, 'bn')}`,
      `✅ *পরিশোধিত:* ৳ ${totalPaid.toLocaleString('en-US')} (${uniqueMethods.map((m) => formatPaymentMethod(m, 'bn')).join(', ')})`,
      totalDue > 0
        ? `⚠️ *অবশিষ্ট বকেয়া:* ৳ ${totalDue.toLocaleString('en-US')}`
        : `🎉 *বকেয়া:* ৳ ০ (সম্পূর্ণ পরিশোধিত)`,
      collectionDate
        ? `📅 বাকি আদায়ের তারিখ: ${formatBengaliDate(collectionDate, 'bn')}`
        : '',
      receiptNote.trim() ? `📝 নোট: ${receiptNote.trim()}` : '',
      `━━━━━━━━━━━━━━━━━━━━`,
      `ধন্যবাদ! আমাদের সাথেই থাকুন।`,
    ].filter(Boolean);

    return lines.join('\n');
  };

  const buildFileName = (ext: 'png' | 'pdf') => {
    const prefix = isDueStatement ? 'due-receipt' : 'money-receipt';
    const customerPart =
      customerName && customerName !== 'সাধারণ ক্রেতা' && customerName !== 'Walk-in Customer'
        ? `-${sanitizeFileName(customerName).slice(0, 24)}`
        : '';
    return `${prefix}-${sanitizeFileName(receiptNo)}${customerPart}.${ext}`;
  };

  const buildShortShareCaption = () => {
    if (isDueStatement) {
      return language === 'bn'
        ? `${shopName} — বকেয়া বিল স্টেটমেন্ট (#${receiptNo})\nমোট বকেয়া: ৳ ${totalDue.toLocaleString('en-US')}\nধন্যবাদ!`
        : `${shopName} — Due Statement (#${receiptNo})\nTotal Due: ৳ ${totalDue.toLocaleString('en-US')}`;
    }
    return language === 'bn'
      ? `${shopName} — মানি রিসিট (#${receiptNo})\nমোট বিল: ৳ ${grandTotal.toLocaleString('en-US')}${totalDue > 0 ? ` | বকেয়া: ৳ ${totalDue.toLocaleString('en-US')}` : ' (পরিশোধিত)'}\nধন্যবাদ!`
      : `${shopName} — Money Receipt (#${receiptNo})\nTotal: ৳ ${grandTotal.toLocaleString('en-US')}${totalDue > 0 ? ` | Due: ৳ ${totalDue.toLocaleString('en-US')}` : ' (Paid)'}`;
  };

  const getExportOptions = () => ({
    format: printMode,
    posPaperWidth,
  });

  // Send WhatsApp as Text (existing feature preserved)
  const handleSendWhatsApp = () => {
    const cleanPhone = normalizeWhatsAppPhone(whatsappPhone);
    if (!cleanPhone) {
      showToast(
        language === 'bn'
          ? 'অনুগ্রহ করে কাস্টমারের ফোন নম্বর দিন'
          : 'Please enter customer phone number',
        'warning'
      );
      return;
    }

    openWhatsAppChat(cleanPhone, generateReceiptText());
    showToast(
      language === 'bn' ? 'হোয়াটসঅ্যাপে টেক্সট রিসিট খোলা হচ্ছে' : 'Opening WhatsApp...',
      'success'
    );
  };

  // Share Receipt as PNG Image on WhatsApp (native file share on mobile; copy + download + WA chat on desktop)
  const handleShareWhatsAppImage = async () => {
    const node = exportRef.current;
    if (!node || exportingType) return;

    setExportingType('wa-image');
    try {
      const blob = await generateReceiptImageBlob(node, getExportOptions());
      const fileName = buildFileName('png');
      const file = new File([blob], fileName, { type: 'image/png' });
      const caption = buildShortShareCaption();

      if (canShareFiles([file])) {
        try {
          await navigator.share({
            files: [file],
            title: isDueStatement ? 'বকেয়া মানি রিসিট' : 'মানি রিসিট',
            text: caption,
          });
          showToast(
            language === 'bn'
              ? 'ছবিটি শেয়ার করার জন্য প্রস্তুত!'
              : 'Receipt image ready to share!',
            'success'
          );
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return;
        }
      }

      // Desktop / fallback: copy image to clipboard + auto-download PNG + open WhatsApp chat
      const copiedImage = await copyImageBlobToClipboard(blob);
      downloadBlob(blob, fileName);

      const cleanPhone = normalizeWhatsAppPhone(whatsappPhone);
      if (cleanPhone) {
        openWhatsAppChat(cleanPhone, caption);
      } else {
        openWhatsAppChat(undefined, caption);
      }

      showToast(
        language === 'bn'
          ? copiedImage
            ? 'ছবি ডাউনলোড ও কপি হয়েছে! হোয়াটসঅ্যাপে Ctrl+V চাপুন অথবা ফাইলটি সংযুক্ত করুন।'
            : 'ছবিটি ডাউনলোড হয়েছে! হোয়াটসঅ্যাপে অ্যাটাচ করে পাঠিয়ে দিন।'
          : copiedImage
          ? 'Image downloaded & copied! Press Ctrl+V in WhatsApp to send.'
          : 'Image downloaded! Attach it in WhatsApp to send.',
        'success'
      );
    } catch (err) {
      console.error('Receipt image export failed:', err);
      showToast(
        language === 'bn'
          ? 'রিসিটের ছবি তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'Failed to generate receipt image.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  // Share Receipt as PDF on WhatsApp (native file share on mobile; download PDF + WA chat on desktop)
  const handleShareWhatsAppPdf = async () => {
    const node = exportRef.current;
    if (!node || exportingType) return;

    setExportingType('wa-pdf');
    try {
      const blob = await generateReceiptPdfBlob(node, getExportOptions());
      const fileName = buildFileName('pdf');
      const file = new File([blob], fileName, { type: 'application/pdf' });
      const caption = buildShortShareCaption();

      if (canShareFiles([file])) {
        try {
          await navigator.share({
            files: [file],
            title: isDueStatement ? 'বকেয়া মানি রিসিট PDF' : 'মানি রিসিট PDF',
            text: caption,
          });
          showToast(
            language === 'bn'
              ? 'PDF ফাইলটি শেয়ার করার জন্য প্রস্তুত!'
              : 'Receipt PDF ready to share!',
            'success'
          );
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return;
        }
      }

      // Desktop / fallback: auto-download PDF + open WhatsApp chat
      downloadBlob(blob, fileName);

      const cleanPhone = normalizeWhatsAppPhone(whatsappPhone);
      if (cleanPhone) {
        openWhatsAppChat(cleanPhone, caption);
      } else {
        openWhatsAppChat(undefined, caption);
      }

      showToast(
        language === 'bn'
          ? 'PDF ডাউনলোড হয়েছে! হোয়াটসঅ্যাপ চ্যাটে ডাউনলোড করা PDF টি অ্যাটাচ করে পাঠিয়ে দিন।'
          : 'PDF downloaded! Attach the downloaded PDF in WhatsApp.',
        'success'
      );
    } catch (err) {
      console.error('Receipt PDF export failed:', err);
      showToast(
        language === 'bn'
          ? 'রিসিটের PDF তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'Failed to generate receipt PDF.',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  // Direct PNG download
  const handleDownloadImage = async () => {
    const node = exportRef.current;
    if (!node || exportingType) return;

    setExportingType('dl-image');
    try {
      const blob = await generateReceiptImageBlob(node, getExportOptions());
      downloadBlob(blob, buildFileName('png'));
      showToast(
        language === 'bn' ? 'মানি রিসিটের ছবি (PNG) ডাউনলোড হয়েছে!' : 'Receipt image downloaded!',
        'success'
      );
    } catch (err) {
      console.error('Receipt image download failed:', err);
      showToast(
        language === 'bn' ? 'ছবি ডাউনলোড করতে সমস্যা হয়েছে' : 'Failed to download image',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  // Direct PDF download
  const handleDownloadPdf = async () => {
    const node = exportRef.current;
    if (!node || exportingType) return;

    setExportingType('dl-pdf');
    try {
      const blob = await generateReceiptPdfBlob(node, getExportOptions());
      downloadBlob(blob, buildFileName('pdf'));
      showToast(
        language === 'bn' ? 'মানি রিসিটের PDF ডাউনলোড হয়েছে!' : 'Receipt PDF downloaded!',
        'success'
      );
    } catch (err) {
      console.error('Receipt PDF download failed:', err);
      showToast(
        language === 'bn' ? 'PDF ডাউনলোড করতে সমস্যা হয়েছে' : 'Failed to download PDF',
        'error'
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(generateReceiptText());
      setCopied(true);
      showToast(
        language === 'bn' ? 'মানি রিসিট টেক্সট কপি হয়েছে!' : 'Money Receipt copied!',
        'success'
      );
      setTimeout(() => setCopied(false), 3000);
    } catch {
      showToast(language === 'bn' ? 'কপি করতে ব্যর্থ হয়েছে' : 'Failed to copy', 'error');
    }
  };

  const handlePrint = () => {
    document.body.classList.add('printing-receipt');
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-receipt');
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(cleanup, 5000);
    setTimeout(() => {
      window.print();
    }, 80);
  };

  // Dynamic @page stylesheet tailored to Official A4 vs POS Thermal (80mm / 58mm)
  const dynamicPrintCss =
    printMode === 'official'
      ? `@media print {
          @page { size: A4 portrait; margin: 7mm 8mm; }
          html, body { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
        }`
      : posPaperWidth === '58mm'
      ? `@media print {
          @page { size: 58mm auto; margin: 1.5mm; }
          html, body { width: 55mm !important; max-width: 55mm !important; margin: 0 !important; padding: 0 !important; }
        }`
      : `@media print {
          @page { size: 80mm auto; margin: 2mm; }
          html, body { width: 76mm !important; max-width: 76mm !important; margin: 0 !important; padding: 0 !important; }
        }`;

  const renderReceiptBody = (isForPrint: boolean) => {
    if (printMode === 'official') {
      const compactPad = isForPrint ? 'p-3.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5';
      const cellPad = isForPrint ? 'py-1.5 px-2' : 'py-2 px-2.5';
      return (
        <div
          className={`border-2 border-slate-800 bg-white text-slate-900 ${
            isForPrint ? 'rounded-lg shadow-none' : 'rounded-xl shadow-xs'
          }`}
        >
          {/* Accent Top Strip */}
          <div className="h-1.5 bg-gradient-to-r from-slate-900 via-indigo-900 to-emerald-700" />

          <div className={compactPad}>
            {/* Top Header: Shop Brand vs MONEY RECEIPT Badge */}
            <div
              className={`flex ${
                isForPrint ? 'flex-row items-start' : 'flex-col sm:flex-row sm:items-start'
              } justify-between gap-3 pb-2.5 border-b-2 border-slate-200`}
            >
              <div className="flex items-start gap-2.5">
                {displayLogo && (
                  <img
                    src={displayLogo}
                    alt={shopName}
                    className={`${
                      isForPrint ? 'w-12 h-12' : 'w-13 h-13'
                    } object-contain rounded-xl border border-slate-200 p-0.5 bg-white shrink-0`}
                  />
                )}
                <div>
                  <h2 className="text-lg font-black text-slate-900 tracking-tight leading-snug">
                    {shopName}
                  </h2>
                  {shopAddress && (
                    <p className="text-[11px] text-slate-600 mt-0.5 max-w-xs leading-tight">
                      {shopAddress}
                    </p>
                  )}
                  {shopPhone && (
                    <p className="text-[11px] font-bold text-slate-700 mt-0.5">
                      {language === 'bn' ? 'মোবাইল:' : 'Phone:'} {shopPhone}
                    </p>
                  )}
                </div>
              </div>

              <div className={`${isForPrint ? 'text-right' : 'sm:text-right'} shrink-0`}>
                <div
                  className={`inline-block px-3 py-1 text-white rounded-lg text-[11px] font-black tracking-wider uppercase ${
                    isDueStatement ? 'bg-rose-700' : 'bg-slate-900'
                  }`}
                >
                  {isDueStatement
                    ? language === 'bn'
                      ? 'বকেয়া মানি রিসিট / DUE STATEMENT'
                      : 'DUE BILL STATEMENT'
                    : language === 'bn'
                    ? 'মানি রিসিট / MONEY RECEIPT'
                    : 'MONEY RECEIPT'}
                </div>
                <div className="mt-1.5 space-y-0.5 text-[11px]">
                  <p className="font-bold text-slate-800">
                    {language === 'bn'
                      ? isDueStatement
                        ? 'স্টেটমেন্ট নং:'
                        : 'রিসিট নং:'
                      : isDueStatement
                      ? 'Statement No:'
                      : 'Receipt No:'}{' '}
                    <span className="font-mono text-indigo-800">#{receiptNo}</span>
                  </p>
                  <p className="text-slate-600 font-medium">
                    {language === 'bn' ? 'তারিখ:' : 'Date:'}{' '}
                    {formatBengaliDate(isDueStatement ? statementDate : primary.date, language)}
                  </p>
                </div>
              </div>
            </div>

            {/* Customer & Payment Meta */}
            <div
              className={`grid ${
                isForPrint ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'
              } gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs`}
            >
              <div className="space-y-0.5">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                    {isDueStatement
                      ? language === 'bn'
                        ? 'সম্মানিত গ্রাহকের নাম (Customer)'
                        : 'Customer Statement For'
                      : language === 'bn'
                      ? 'ক্রেতার নাম (Received From)'
                      : 'Received With Thanks From'}
                  </span>
                  <span className="text-sm font-extrabold text-slate-900">{customerName}</span>
                </div>
                {customerPhone && (
                  <p className="text-[11px] text-slate-600 font-semibold font-mono">
                    {language === 'bn' ? 'মোবাইল:' : 'Mobile:'} {customerPhone}
                  </p>
                )}
              </div>

              <div className={`${isForPrint ? 'text-right' : 'sm:text-right'} space-y-0.5`}>
                {isDueStatement ? (
                  <>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                      {language === 'bn' ? 'সর্বমোট বকেয়া পাওনা' : 'Total Outstanding Due'}
                    </span>
                    <span className="text-base font-black text-rose-600 tabular-nums block">
                      {formatCurrency(totalDue, language)}
                    </span>
                    <p className="text-[11px] text-slate-600 font-semibold">
                      {language === 'bn'
                        ? `মোট ${toBengaliNumber(items.length)} টি বকেয়া আইটেম`
                        : `${items.length} due record(s)`}
                    </p>
                  </>
                ) : (
                  <>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                        {language === 'bn' ? 'পেমেন্ট অবস্থা ও মাধ্যম' : 'Payment Status & Method'}
                      </span>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          totalDue <= 0
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : totalPaid > 0
                            ? 'bg-blue-50 text-blue-800 border-blue-300'
                            : 'bg-amber-50 text-amber-800 border-amber-300'
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 font-semibold">
                      {language === 'bn' ? 'মাধ্যম:' : 'Method:'}{' '}
                      {paymentMethodLabel || (language === 'bn' ? 'নগদ' : 'Cash')}
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Itemized Products / Due Ledger Table (paginates cleanly when items are numerous) */}
            <div className="border border-slate-300 rounded-xl overflow-hidden">
              <table className="receipt-items-table w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white font-bold text-[11px]">
                    <th className={`${cellPad} w-9 text-center`}>
                      {language === 'bn' ? 'নং' : '#'}
                    </th>
                    {isDueStatement && (
                      <th className={cellPad}>
                        {language === 'bn' ? 'তারিখ' : 'Date'}
                      </th>
                    )}
                    <th className={cellPad}>
                      {language === 'bn' ? 'পণ্যের বিবরণ' : 'Item Description'}
                    </th>
                    {isDueStatement ? (
                      <>
                        <th className={`${cellPad} text-right`}>
                          {language === 'bn' ? 'মোট বিল' : 'Bill'}
                        </th>
                        <th className={`${cellPad} text-right`}>
                          {language === 'bn' ? 'জমা' : 'Paid'}
                        </th>
                        <th className={`${cellPad} text-right`}>
                          {language === 'bn' ? 'বাকি' : 'Due'}
                        </th>
                      </>
                    ) : (
                      <>
                        <th className={`${cellPad} text-center`}>
                          {language === 'bn' ? 'পরিমাণ' : 'Qty'}
                        </th>
                        <th className={`${cellPad} text-right`}>
                          {language === 'bn' ? 'দর' : 'Rate'}
                        </th>
                        {totalDiscount > 0 && (
                          <th className={`${cellPad} text-right`}>
                            {language === 'bn' ? 'ছাড়' : 'Disc.'}
                          </th>
                        )}
                        <th className={`${cellPad} text-right`}>
                          {language === 'bn' ? 'মোট টাকা' : 'Total'}
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-[11px]">
                  {items.map((item, idx) => {
                    const itemDisc = Number(item.discount || 0);
                    const itemPaid =
                      item.paidAmount !== undefined
                        ? Number(item.paidAmount || 0)
                        : item.payment === 'নগদ'
                        ? Number(item.total || 0)
                        : 0;
                    const itemDue =
                      item.dueAmount !== undefined
                        ? Number(item.dueAmount || 0)
                        : item.payment === 'বাকি'
                        ? Number(item.total || 0)
                        : 0;
                    return (
                      <tr
                        key={item.id || idx}
                        className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}
                      >
                        <td className={`${cellPad} text-center font-semibold text-slate-500 tabular-nums`}>
                          {language === 'bn' ? toBengaliNumber(idx + 1) : idx + 1}
                        </td>
                        {isDueStatement && (
                          <td className={`${cellPad} text-slate-600 whitespace-nowrap tabular-nums`}>
                            {formatBengaliDate(item.date, language)}
                          </td>
                        )}
                        <td className={cellPad}>
                          <div className="font-bold text-slate-900">{item.productName}</div>
                          <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-1.5">
                            {isDueStatement && (
                              <span className="tabular-nums">
                                {formatQty(item.qty, item.unit, language)} × {formatCurrency(item.price, language)}
                              </span>
                            )}
                            {item.color && (
                              <span>
                                {language === 'bn' ? `রং: ${item.color}` : `Variant: ${item.color}`}
                              </span>
                            )}
                            {isDueStatement && itemDisc > 0 && (
                              <span className="text-amber-700 font-semibold">
                                ({language === 'bn' ? 'ছাড়:' : 'Disc:'} -{formatCurrency(itemDisc, language)})
                              </span>
                            )}
                          </div>
                        </td>
                        {isDueStatement ? (
                          <>
                            <td className={`${cellPad} text-right text-slate-700 whitespace-nowrap tabular-nums`}>
                              {formatCurrency(item.total, language)}
                            </td>
                            <td className={`${cellPad} text-right text-emerald-700 font-semibold whitespace-nowrap tabular-nums`}>
                              {itemPaid > 0 ? formatCurrency(itemPaid, language) : '—'}
                            </td>
                            <td className={`${cellPad} text-right font-bold text-rose-600 whitespace-nowrap tabular-nums`}>
                              {formatCurrency(itemDue, language)}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className={`${cellPad} text-center font-semibold text-slate-700 whitespace-nowrap tabular-nums`}>
                              {formatQty(item.qty, item.unit, language)}
                            </td>
                            <td className={`${cellPad} text-right text-slate-700 whitespace-nowrap tabular-nums`}>
                              {formatCurrency(item.price, language)}
                            </td>
                            {totalDiscount > 0 && (
                              <td className={`${cellPad} text-right text-amber-700 font-semibold whitespace-nowrap tabular-nums`}>
                                {itemDisc > 0 ? `-${formatCurrency(itemDisc, language)}` : '—'}
                              </td>
                            )}
                            <td className={`${cellPad} text-right font-bold text-slate-900 whitespace-nowrap tabular-nums`}>
                              {formatCurrency(item.total, language)}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Summary & Signature Block kept together cleanly (receipt-no-break) */}
            <div className="receipt-no-break space-y-2.5">
              {/* Summary & Amount in Words */}
              <div
                className={`grid ${
                  isForPrint ? 'grid-cols-12' : 'grid-cols-1 sm:grid-cols-12'
                } gap-2.5 items-stretch`}
              >
                {/* Amount in Words + Notes */}
                <div
                  className={`${
                    isForPrint ? 'col-span-7' : 'sm:col-span-7'
                  } bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between space-y-1.5 text-xs`}
                >
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">
                      {isDueStatement
                        ? language === 'bn'
                          ? 'কথায় (মোট বকেয়া পাওনা):'
                          : 'Due Balance In Words:'
                        : language === 'bn'
                        ? 'কথায় (সর্বমোট বিল):'
                        : 'Amount In Words:'}
                    </span>
                    <p className="font-bold text-slate-800 mt-0.5 leading-snug text-[11px]">
                      {wordsText}
                    </p>
                  </div>

                  {collectionDate && (
                    <div className="pt-1.5 border-t border-dashed border-emerald-300 text-[10px] text-emerald-800 flex items-center gap-1.5">
                      <Calendar className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>
                        <strong>{language === 'bn' ? 'বাকি আদায়ের তারিখ:' : 'Due Settled On:'}</strong>{' '}
                        {formatBengaliDate(collectionDate, language)}
                      </span>
                    </div>
                  )}

                  {receiptNote.trim() && (
                    <div className="pt-1.5 border-t border-slate-200 text-[10px] text-slate-600 flex items-start gap-1.5">
                      <FileText className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                      <span>
                        <strong>{language === 'bn' ? 'নোট:' : 'Note:'}</strong>{' '}
                        {receiptNote.trim()}
                      </span>
                    </div>
                  )}
                </div>

                {/* Totals Breakdown */}
                <div
                  className={`${
                    isForPrint ? 'col-span-5' : 'sm:col-span-5'
                  } bg-slate-50 border border-slate-300 rounded-xl p-2.5 space-y-1 text-[11px]`}
                >
                  {totalDiscount > 0 && (
                    <>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>{language === 'bn' ? 'মোট আসল মূল্য:' : 'Subtotal:'}</span>
                        <span className="font-semibold">{formatCurrency(grossSubtotal, language)}</span>
                      </div>
                      <div className="flex items-center justify-between text-amber-800">
                        <span className="font-semibold">
                          {language === 'bn' ? 'মোট ডিসকাউন্ট (-):' : 'Discount (-):'}
                        </span>
                        <span className="font-bold">-{formatCurrency(totalDiscount, language)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between text-slate-800">
                    <span className="font-bold">
                      {language === 'bn' ? 'সর্বমোট বিল:' : 'Net Total:'}
                    </span>
                    <span className="font-black text-slate-900 text-xs">
                      {formatCurrency(grandTotal, language)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-800">
                    <span className="font-semibold">
                      {language === 'bn' ? 'জমা / পরিশোধিত:' : 'Amount Paid:'}
                    </span>
                    <span className="font-bold">{formatCurrency(totalPaid, language)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-300 pt-1">
                    <span className="font-bold text-slate-800">
                      {language === 'bn' ? 'অবশিষ্ট বকেয়া:' : 'Balance Due:'}
                    </span>
                    <span
                      className={`font-black text-xs ${
                        totalDue > 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {totalDue > 0
                        ? formatCurrency(totalDue, language)
                        : language === 'bn'
                        ? '৳ ০ (পরিশোধিত)'
                        : '৳ 0 (Paid)'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Signature Footer Section */}
              <div
                className={`${
                  isForPrint ? 'pt-5 mt-2' : 'pt-7 mt-3'
                } border-t border-dashed border-slate-300 grid grid-cols-2 gap-8 text-center text-[11px]`}
              >
                <div className={isForPrint ? 'pt-4' : 'pt-5'}>
                  <div className="border-t border-slate-700 w-4/5 mx-auto pt-1 font-bold text-slate-700">
                    {language === 'bn' ? 'ক্রেতার স্বাক্ষর' : 'Customer Signature'}
                  </div>
                </div>
                <div className={isForPrint ? 'pt-4' : 'pt-5'}>
                  <div className="border-t border-slate-700 w-4/5 mx-auto pt-1 font-bold text-slate-800">
                    {language === 'bn' ? 'কর্তৃপক্ষের স্বাক্ষর ও সিল' : 'Authorized Signature & Seal'}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">{shopName}</p>
                </div>
              </div>

              <p className="text-center text-[10px] text-slate-400">
                {isDueStatement
                  ? language === 'bn'
                    ? 'সম্মানিত গ্রাহক, সুবিধাজনক সময়ে বকেয়া বিল পরিশোধের জন্য অনুরোধ রইলো। ধন্যবাদ!'
                    : 'Kindly settle the outstanding due statement at your earliest convenience. Thank you!'
                  : language === 'bn'
                  ? 'আমাদের সাথে কেনাকাটা করার জন্য ধন্যবাদ! এটি একটি অফিসিয়াল মানি রিসিট।'
                  : 'Thank you for your business! This is an official Money Receipt.'}
              </p>
            </div>
          </div>
        </div>
      );
    }

    // Thermal POS Layout (fits both 80mm and compact 58mm thermal rolls)
    const is58mm = posPaperWidth === '58mm';
    return (
      <div
        className={
          isForPrint
            ? `w-full bg-white text-black ${
                is58mm ? 'text-[10px] leading-tight space-y-1.5' : 'text-[11px] leading-snug space-y-2'
              }`
            : `${
                is58mm ? 'max-w-[230px] p-2.5 text-[10px]' : 'max-w-[310px] p-3.5 text-[11px]'
              } mx-auto border border-dashed border-slate-400 rounded-xl bg-white text-slate-900 space-y-2`
        }
      >
        {/* Shop Brand */}
        <div className="text-center pb-1.5 border-b border-dashed border-slate-400">
          {displayLogo && (
            <img
              src={displayLogo}
              alt={shopName}
              className={`${
                is58mm ? 'w-8 h-8' : 'w-10 h-10'
              } mx-auto object-contain rounded mb-1`}
            />
          )}
          <h2 className={`${is58mm ? 'text-xs' : 'text-sm'} font-black leading-tight`}>
            {shopName}
          </h2>
          {shopAddress && (
            <p className={`${is58mm ? 'text-[9px]' : 'text-[10px]'} text-slate-700 leading-tight`}>
              {shopAddress}
            </p>
          )}
          {shopPhone && (
            <p className={`${is58mm ? 'text-[9px]' : 'text-[10px]'} font-bold`}>
              ফোন: {shopPhone}
            </p>
          )}
          <div
            className={`mt-1 inline-block px-2 py-0.5 text-white text-[9px] font-bold rounded ${
              isDueStatement ? 'bg-rose-700' : 'bg-slate-900'
            }`}
          >
            {isDueStatement ? `DUE STATEMENT #${receiptNo}` : `MONEY RECEIPT #${receiptNo}`}
          </div>
        </div>

        {/* Date & Customer Meta */}
        <div
          className={`space-y-0.5 ${
            is58mm ? 'text-[9px]' : 'text-[10px]'
          } border-b border-dashed border-slate-400 pb-1.5`}
        >
          <div className="flex justify-between gap-1">
            <span className="text-slate-600">{language === 'bn' ? 'তারিখ:' : 'Date:'}</span>
            <span className="font-bold text-right">
              {formatBengaliDate(isDueStatement ? statementDate : primary.date, language)}
            </span>
          </div>
          <div className="flex justify-between gap-1">
            <span className="text-slate-600">{language === 'bn' ? 'ক্রেতা:' : 'Customer:'}</span>
            <span className="font-bold text-right truncate max-w-[65%]">{customerName}</span>
          </div>
          {customerPhone && (
            <div className="flex justify-between gap-1">
              <span className="text-slate-600">{language === 'bn' ? 'মোবাইল:' : 'Phone:'}</span>
              <span className="font-mono font-semibold text-right">{customerPhone}</span>
            </div>
          )}
        </div>

        {/* Itemized List */}
        <div className="space-y-1 border-b border-dashed border-slate-400 pb-1.5">
          <div
            className={`flex justify-between font-bold ${
              is58mm ? 'text-[9px]' : 'text-[10px]'
            } text-slate-700 border-b border-dotted border-slate-300 pb-0.5`}
          >
            <span>{language === 'bn' ? 'পণ্যের বিবরণ' : 'Item'}</span>
            <span>
              {isDueStatement
                ? language === 'bn'
                  ? 'বাকি'
                  : 'Due'
                : language === 'bn'
                ? 'মোট'
                : 'Total'}
            </span>
          </div>
          {items.map((item, idx) => {
            const itemDisc = Number(item.discount || 0);
            const itemPaid =
              item.paidAmount !== undefined
                ? Number(item.paidAmount || 0)
                : item.payment === 'নগদ'
                ? Number(item.total || 0)
                : 0;
            const itemDue =
              item.dueAmount !== undefined
                ? Number(item.dueAmount || 0)
                : item.payment === 'বাকি'
                ? Number(item.total || 0)
                : 0;
            return (
              <div key={item.id || idx} className="space-y-0.5">
                <div className="flex justify-between items-start gap-1 font-bold">
                  <span className="break-words">
                    {idx + 1}. {isDueStatement ? `[${formatBengaliDate(item.date, language)}] ` : ''}
                    {item.productName}
                    {item.color ? ` (${item.color})` : ''}
                  </span>
                  <span className="whitespace-nowrap shrink-0 tabular-nums">
                    {formatCurrency(isDueStatement ? itemDue : item.total, language)}
                  </span>
                </div>
                <div
                  className={`${
                    is58mm ? 'text-[9px]' : 'text-[10px]'
                  } text-slate-600 flex justify-between gap-1`}
                >
                  <span className="tabular-nums">
                    {formatQty(item.qty, item.unit, language)} × {formatCurrency(item.price, language)}
                  </span>
                  {isDueStatement ? (
                    itemPaid > 0 && (
                      <span className="font-semibold text-emerald-800 tabular-nums">
                        {language === 'bn' ? 'জমা:' : 'Paid:'} {formatCurrency(itemPaid, language)}
                      </span>
                    )
                  ) : (
                    itemDisc > 0 && (
                      <span className="font-semibold">
                        ছাড়: -{formatCurrency(itemDisc, language)}
                      </span>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Totals */}
        <div className="space-y-0.5">
          {totalDiscount > 0 && (
            <>
              <div className="flex justify-between text-slate-700">
                <span>{language === 'bn' ? 'আসল মূল্য:' : 'Subtotal:'}</span>
                <span>{formatCurrency(grossSubtotal, language)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>{language === 'bn' ? 'ডিসকাউন্ট (-):' : 'Discount (-):'}</span>
                <span>-{formatCurrency(totalDiscount, language)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between font-black pt-0.5">
            <span>{language === 'bn' ? 'সর্বমোট বিল:' : 'Net Total:'}</span>
            <span>{formatCurrency(grandTotal, language)}</span>
          </div>
          <div className="flex justify-between text-emerald-800 font-semibold">
            <span>
              {language === 'bn' ? 'পরিশোধিত' : 'Paid'} ({paymentMethodLabel}):
            </span>
            <span>{formatCurrency(totalPaid, language)}</span>
          </div>
          <div className="flex justify-between font-black border-t border-dashed border-slate-400 pt-1">
            <span>{language === 'bn' ? 'বকেয়া:' : 'Due:'}</span>
            <span className={totalDue > 0 ? 'text-rose-700' : 'text-emerald-800'}>
              {formatCurrency(totalDue, language)}
            </span>
          </div>
          <p className={`${is58mm ? 'text-[8.5px]' : 'text-[9.5px]'} text-slate-700 pt-0.5 leading-snug`}>
            <strong>{language === 'bn' ? 'কথায়:' : 'In Words:'}</strong> {wordsText}
          </p>
          {receiptNote.trim() && (
            <p className={`${is58mm ? 'text-[8.5px]' : 'text-[9.5px]'} text-slate-700 leading-snug`}>
              <strong>{language === 'bn' ? 'নোট:' : 'Note:'}</strong> {receiptNote.trim()}
            </p>
          )}
        </div>

        {/* POS Signatures & Thank You */}
        <div className="receipt-no-break pt-5 grid grid-cols-2 gap-3 text-center text-[9px] border-t border-dashed border-slate-400">
          <div className="border-t border-slate-700 pt-0.5 font-bold">
            {language === 'bn' ? 'ক্রেতা' : 'Customer'}
          </div>
          <div className="border-t border-slate-700 pt-0.5 font-bold">
            {language === 'bn' ? 'বিক্রেতা' : 'Seller'}
          </div>
        </div>
        <p className="text-center text-[9px] text-slate-600 pt-0.5">
          {language === 'bn' ? 'ধন্যবাদ! আবার আসবেন।' : 'Thank you! Come again.'}
        </p>
      </div>
    );
  };

  return (
    <>
      <div className="receipt-print-modal fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200">
        <div
          className={`receipt-print-card bg-white rounded-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh] ${
            printMode === 'official' ? 'max-w-2xl' : 'max-w-md'
          }`}
        >
          {/* Top Modal Header (Hidden on print) */}
          <div className="no-print px-4 sm:px-5 py-3 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 bg-white/10 rounded-xl">
                <Receipt className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h3 className="font-bold text-sm sm:text-base leading-tight">
                  {isDueStatement
                    ? language === 'bn'
                      ? 'বকেয়া বিল স্টেটমেন্ট ও মানি রিসিট'
                      : 'Customer Due Statement & Receipt'
                    : language === 'bn'
                    ? 'মানি রিসিট / ক্যাশ মেমো'
                    : 'Official Money Receipt'}
                </h3>
                <p className="text-[11px] text-slate-300">
                  #{receiptNo} •{' '}
                  {isDueStatement
                    ? language === 'bn'
                      ? `${customerName} • মোট বকেয়া ${formatCurrency(totalDue, language)}`
                      : `${customerName} • Due ${formatCurrency(totalDue, language)}`
                    : language === 'bn'
                    ? `${toBengaliNumber(items.length)} টি পণ্য`
                    : `${items.length} item(s)`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Format Switcher */}
              <div className="hidden sm:flex bg-white/10 p-0.5 rounded-xl text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setPrintMode('official')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    printMode === 'official'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  {language === 'bn' ? 'প্রফেশনাল A4/PDF' : 'Official A4/PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('thermal')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    printMode === 'thermal'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  {language === 'bn' ? 'পস (POS)' : 'Thermal POS'}
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl bg-white/10 text-slate-300 hover:text-white hover:bg-white/20 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Content */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5">
            {/* Mobile Format Switcher */}
            <div className="no-print sm:hidden flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPrintMode('official')}
                className={`flex-1 py-1.5 rounded-lg transition ${
                  printMode === 'official' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {language === 'bn' ? 'প্রফেশনাল A4 / PDF' : 'Official A4/PDF'}
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('thermal')}
                className={`flex-1 py-1.5 rounded-lg transition ${
                  printMode === 'thermal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {language === 'bn' ? 'পস (POS রোল)' : 'POS Receipt'}
              </button>
            </div>

            {/* POS Paper Size Selector (80mm vs 58mm) */}
            {printMode === 'thermal' && (
              <div className="no-print flex items-center justify-between gap-2 bg-indigo-50/90 border border-indigo-200 px-3 py-2 rounded-xl text-xs">
                <span className="font-bold text-indigo-950">
                  {language === 'bn' ? 'POS পেপারের মাপ:' : 'POS Paper Width:'}
                </span>
                <div className="flex bg-white border border-indigo-200 rounded-lg p-0.5 font-bold text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPosPaperWidth('80mm')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      posPaperWidth === '80mm'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-indigo-50'
                    }`}
                  >
                    80mm ({language === 'bn' ? 'বড় রোল' : 'Standard'})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPosPaperWidth('58mm')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      posPaperWidth === '58mm'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-indigo-50'
                    }`}
                  >
                    58mm ({language === 'bn' ? 'ছোট রোল' : 'Compact'})
                  </button>
                </div>
              </div>
            )}

            {/* ================= PREVIEW MONEY RECEIPT AREA ================= */}
            <div id="printable-money-receipt-preview">{renderReceiptBody(false)}</div>

            {/* Optional Note Editor (No-print) */}
            <div className="no-print bg-slate-50 border border-slate-200 p-3 rounded-2xl space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600">
                {language === 'bn'
                  ? 'রিসিটে অতিরিক্ত নোট / শর্তাবলি যুক্ত করুন (ঐচ্ছিক)'
                  : 'Optional Receipt Note / Warranty Terms'}
              </label>
              <input
                type="text"
                value={receiptNote}
                onChange={(e) => setReceiptNote(e.target.value)}
                placeholder={
                  language === 'bn'
                    ? 'যেমন: ৭ দিনের রিপ্লেসমেন্ট ওয়ারেন্টি / বিক্রিত মাল ফেরত নেওয়া হয় না'
                    : 'e.g. 7 days replacement warranty'
                }
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* WhatsApp Share Box (No-print) */}
            <div className="no-print bg-emerald-50/80 border border-emerald-200 p-3 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    {isDueStatement
                      ? language === 'bn'
                        ? 'হোয়াটসঅ্যাপে বকেয়া বিল রিসিট পাঠান'
                        : 'Send Due Statement via WhatsApp'
                      : language === 'bn'
                      ? 'হোয়াটসঅ্যাপে মানি রিসিট পাঠান'
                      : 'Send Money Receipt via WhatsApp'}
                  </span>
                </span>
                <span className="text-[10px] text-emerald-700 font-semibold whitespace-nowrap shrink-0">
                  {isDueStatement
                    ? language === 'bn'
                      ? 'বাকি তাগাদা'
                      : 'Due Follow-up'
                    : formatPaymentType(primary.payment, language)}
                </span>
              </div>

              <input
                type="tel"
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                placeholder={
                  language === 'bn'
                    ? 'কাস্টমারের WhatsApp নম্বর (যেমন: 017XXXXXXXX)'
                    : 'Customer WhatsApp number (e.g. 017XXXXXXXX)'
                }
                className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(exportingType)}
                  onClick={handleShareWhatsAppImage}
                  className="px-2.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-[11px] sm:text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {exportingType === 'wa-image' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{language === 'bn' ? 'ছবি (Image)' : 'Image'}</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(exportingType)}
                  onClick={handleShareWhatsAppPdf}
                  className="px-2.5 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-[11px] sm:text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {exportingType === 'wa-pdf' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{language === 'bn' ? 'PDF ফাইল' : 'PDF File'}</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(exportingType)}
                  onClick={handleSendWhatsApp}
                  className="px-2.5 py-2 bg-white hover:bg-emerald-100/70 disabled:opacity-60 text-emerald-800 border border-emerald-300 rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>{language === 'bn' ? 'টেক্সট' : 'Text'}</span>
                </button>
              </div>

              <p className="text-[10px] text-emerald-800/80 leading-snug">
                {language === 'bn'
                  ? 'মোবাইলে ছবি বা PDF সরাসরি হোয়াটসঅ্যাপে সংযুক্ত হবে। কম্পিউটারে ফাইল অটো-ডাউনলোড হবে (ছবি কপিও হবে—Ctrl+V দিয়ে পাঠাতে পারবেন)।'
                  : 'On mobile, the image or PDF attaches directly to WhatsApp. On desktop, it auto-downloads (image is also copied for Ctrl+V) and opens WhatsApp.'}
              </p>
            </div>
          </div>

          {/* Action Buttons Footer (No-print) */}
          <div className="no-print p-3 sm:p-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrint}
                className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
              </button>

              <button
                type="button"
                disabled={Boolean(exportingType)}
                onClick={handleDownloadImage}
                className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                title={language === 'bn' ? 'ছবি (PNG) ডাউনলোড' : 'Download PNG Image'}
              >
                {exportingType === 'dl-image' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>PNG</span>
              </button>

              <button
                type="button"
                disabled={Boolean(exportingType)}
                onClick={handleDownloadPdf}
                className="px-2.5 py-2 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                title={language === 'bn' ? 'PDF ডাউনলোড' : 'Download PDF'}
              >
                {exportingType === 'dl-pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>PDF</span>
              </button>

              <button
                type="button"
                onClick={handleCopyText}
                className="px-2.5 py-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                title={language === 'bn' ? 'টেক্সট কপি' : 'Copy Text'}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="text-emerald-600 hidden sm:inline">
                      {language === 'bn' ? 'কপি হয়েছে' : 'Copied'}
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <span className="hidden sm:inline">
                      {language === 'bn' ? 'কপি' : 'Copy'}
                    </span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {onNextSale && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNextSale();
                  }}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {language === 'bn' ? 'পরবর্তী বিক্রি' : 'Next Sale'}
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                {language === 'bn' ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Off-screen fixed-width clean receipt container used for crisp PNG & PDF generation on all screen sizes */}
      <div
        aria-hidden="true"
        className="no-print fixed -left-[9999px] top-0 pointer-events-none select-none opacity-100 -z-10"
      >
        <div
          ref={exportRef}
          className={`bg-white text-slate-900 ${
            printMode === 'official'
              ? 'w-[700px] p-4'
              : posPaperWidth === '58mm'
              ? 'w-[235px] p-3'
              : 'w-[320px] p-4'
          }`}
        >
          {renderReceiptBody(true)}
        </div>
      </div>

      {/* Dedicated Print-Only Portal outside #root so Print/PDF never carries app background height */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="receipt-print-portal hidden print:block">
            <style>{dynamicPrintCss}</style>
            <div id="printable-money-receipt">{renderReceiptBody(true)}</div>
          </div>,
          document.body
        )}
    </>
  );
};
