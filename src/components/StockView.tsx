import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { useLanguage } from '../context/LanguageContext';
import {
  saveProduct,
  deleteProduct,
  batchImportProducts,
} from '../services/storeService';
import {
  autoSuggestCategory,
  predictCategoryHeuristic,
  resolveProductAICategory,
  resolveProductSubCategory,
  COMMON_CATEGORIES,
} from '../services/aiCategoryService';
import { Product, ProductColorVariant, PRODUCT_UNITS, ProductUnit } from '../types';
import {
  parseProductCSV,
  ParsedProductRow,
  downloadProductCSVTemplate,
  downloadProductExcelTemplate,
} from '../utils/csv';
import { getProductColorVariants } from '../utils/colorVariants';
import {
  formatCurrency,
  formatQty,
  toBengaliNumber,
  formatNumber,
  formatUnit,
} from '../utils/formatters';
import {
  Plus,
  Search,
  Upload,
  FileSpreadsheet,
  Edit2,
  Trash2,
  AlertTriangle,
  X,
  Check,
  CheckCircle2,
  Sparkles,
  Package,
  Palette,
  Layers,
  ShieldAlert,
  Info,
  RotateCcw,
  ScanBarcode,
  Camera,
  Image as ImageIcon,
  Download,
} from 'lucide-react';
import { compressProductImage } from '../utils/image';
import { generateUniqueBarcode, normalizeBarcode } from '../utils/barcode';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BarcodeLabelModal } from './BarcodeLabelModal';

const COMMON_COLORS = [
  { name: 'লাল', bg: 'bg-red-500', text: 'text-white' },
  { name: 'নীল', bg: 'bg-blue-500', text: 'text-white' },
  { name: 'সবুজ', bg: 'bg-emerald-600', text: 'text-white' },
  { name: 'কালো', bg: 'bg-slate-900', text: 'text-white' },
  { name: 'সাদা', bg: 'bg-white border border-slate-300', text: 'text-slate-800' },
  { name: 'হলুদ', bg: 'bg-amber-400', text: 'text-slate-900' },
  { name: 'গোলাপী', bg: 'bg-pink-500', text: 'text-white' },
  { name: 'সোনালী', bg: 'bg-yellow-600', text: 'text-white' },
  { name: 'ধূসর', bg: 'bg-slate-400', text: 'text-white' },
  { name: 'বাদামী', bg: 'bg-amber-800', text: 'text-white' },
  { name: 'মাল্টিকালার', bg: 'bg-gradient-to-r from-red-400 via-green-400 to-blue-500', text: 'text-white' },
];

interface StockViewProps {
  initialFilter?: 'available' | 'all' | 'zero';
}

export const StockView: React.FC<StockViewProps> = ({ initialFilter = 'available' }) => {
  const { user } = useAuth();
  const {
    products,
    currentShop,
    canManage,
    isViewer,
    totalInventoryBuyValue,
    totalInventorySellValue,
    allTimeTotalPurchaseCost,
    allTimeTotalPurchaseUnits,
  } = useStore();
  const { showToast } = useToast();
  const { language, t } = useLanguage();

  const [stockFilter, setStockFilter] = useState<'available' | 'all' | 'zero'>(initialFilter);

  useEffect(() => {
    if (initialFilter) {
      setStockFilter(initialFilter);
    }
  }, [initialFilter]);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCSVModal, setShowCSVModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [purgingDemo, setPurgingDemo] = useState(false);

  // Quick Restock State (শূন্য স্টক রিস্টক)
  const [restockingProduct, setRestockingProduct] = useState<Product | null>(null);
  const [restockQty, setRestockQty] = useState('');
  const [restockColorAdds, setRestockColorAdds] = useState<Record<string, string>>({});
  const [restockBuyPrice, setRestockBuyPrice] = useState('');
  const [restockSellPrice, setRestockSellPrice] = useState('');
  const [submittingRestock, setSubmittingRestock] = useState(false);

  // Form State
  const [activeTab, setActiveTab] = useState<'basic' | 'packaging_color'>('basic');
  const [formName, setFormName] = useState('');
  const [formQty, setFormQty] = useState('');
  const [formUnit, setFormUnit] = useState<ProductUnit>('পিস');
  const [formBuyPrice, setFormBuyPrice] = useState('');
  const [formSellPrice, setFormSellPrice] = useState('');
  const [formCategory, setFormCategory] = useState('');
  const [formPackagingPrice, setFormPackagingPrice] = useState('');
  const [formColor, setFormColor] = useState('');
  const [formColors, setFormColors] = useState<string[]>([]);
  const [formColorQtys, setFormColorQtys] = useState<Record<string, string>>({});
  const [customColorInput, setCustomColorInput] = useState('');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [formBarcode, setFormBarcode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Scanner, Label & Photo Preview Modal States
  const [scannerMode, setScannerMode] = useState<'none' | 'search' | 'form'>('none');
  const [previewImageProduct, setPreviewImageProduct] = useState<{ name: string; imageUrl: string } | null>(null);
  const [labelModalProduct, setLabelModalProduct] = useState<Product | null>(null);
  const productImageInputRef = useRef<HTMLInputElement>(null);

  // AI Auto-Categorize State
  const [aiSuggestedCat, setAiSuggestedCat] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [isCategoryManuallyEdited, setIsCategoryManuallyEdited] = useState(false);

  const targetId = currentShop?.id || user?.uid || '';

  // Handle instant product name input and heuristic categorization
  const handleProductNameChange = (newName: string) => {
    setFormName(newName);
    // Instant real-time heuristic auto-categorization as user types
    const instant = predictCategoryHeuristic(newName);
    if (instant) {
      setAiSuggestedCat(instant);
      if (!isCategoryManuallyEdited) {
        setFormCategory(instant);
      }
    } else if (!isCategoryManuallyEdited && !newName.trim()) {
      setAiSuggestedCat(null);
      setFormCategory('');
    }
  };

  // Demo products detection & purge
  const demoProductNames = useMemo(
    () =>
      new Set([
        'বাসমতি চাল ৫ কেজি',
        'মিনিকেট চাল ২৫ কেজি',
        'তীর সয়াবিন তেল ৫ লিটার',
        'রূপচাঁদা সরিষার তেল ১ লিটার',
        'মসুর ডাল (চিকন)',
        'প্রাণ প্রিমিয়াম ঘি ৫০০ গ্রাম',
      ]),
    []
  );

  const demoProducts = useMemo(
    () => products.filter((p) => demoProductNames.has(p.name.trim())),
    [products, demoProductNames]
  );
  const demoProductsCount = demoProducts.length;

  const removeDemoProductsFromShop = useCallback(async () => {
    if (!targetId || demoProducts.length === 0) return 0;
    for (const p of demoProducts) {
      await deleteProduct(targetId, p.id);
    }
    return demoProducts.length;
  }, [targetId, demoProducts]);

  // CSV Import State
  const [csvPreview, setCsvPreview] = useState<ParsedProductRow[]>([]);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [importingCSV, setImportingCSV] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trigger AI Auto-categorization (instant heuristic + optional Gemini assist)
  useEffect(() => {
    if (!formName.trim() || formName.trim().length < 2) {
      if (!isCategoryManuallyEdited) {
        setAiSuggestedCat(null);
      }
      return;
    }

    // 1. Instant heuristic check
    const instant = predictCategoryHeuristic(formName);
    if (instant) {
      setAiSuggestedCat(instant);
      if (!isCategoryManuallyEdited) {
        setFormCategory(instant);
      }
      return;
    }

    // 2. Debounced API check for complex/unfamiliar phrases
    const timer = setTimeout(async () => {
      setAiThinking(true);
      try {
        const res = await autoSuggestCategory(formName);
        if (res.category) {
          setAiSuggestedCat(res.category);
          if (!isCategoryManuallyEdited) {
            setFormCategory(res.category);
          }
        }
      } catch (e) {
        console.debug('AI auto categorize error:', e);
      } finally {
        setAiThinking(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [formName, isCategoryManuallyEdited]);

  // Map each product to its unified AI Category & optional Sub-category (non-destructive)
  const productCategoryMap = useMemo(() => {
    const map = new Map<string, { aiCategory: string; subCategory: string | null }>();
    products.forEach((p) => {
      const aiCategory = resolveProductAICategory(p);
      const subCategory = resolveProductSubCategory(p, aiCategory);
      map.set(p.id, { aiCategory, subCategory });
    });
    return map;
  }, [products]);

  // Calculate unified AI categories with available stock count (> 0) and sub-categories
  const { categoryStats, totalAvailableStockQty, subCategoryStats } = useMemo(() => {
    const catMap = new Map<
      string,
      {
        name: string;
        availableStockQty: number;
        availableItemCount: number;
        hasItemsInActiveTab: boolean;
      }
    >();
    const subMap = new Map<
      string,
      {
        name: string;
        availableStockQty: number;
        availableItemCount: number;
        hasItemsInActiveTab: boolean;
      }
    >();
    let totalAvailQty = 0;

    products.forEach((p) => {
      const qty = Number(p.qty) || 0;
      const availQty = qty > 0 ? qty : 0;
      totalAvailQty += availQty;

      const inActiveTab =
        stockFilter === 'all' ||
        (stockFilter === 'available' && qty > 0) ||
        (stockFilter === 'zero' && qty <= 0);

      const meta = productCategoryMap.get(p.id);
      const aiCat = meta?.aiCategory || 'অন্যান্য';
      const subCat = meta?.subCategory || null;

      const existing = catMap.get(aiCat) || {
        name: aiCat,
        availableStockQty: 0,
        availableItemCount: 0,
        hasItemsInActiveTab: false,
      };
      existing.availableStockQty += availQty;
      if (qty > 0) existing.availableItemCount += 1;
      if (inActiveTab) existing.hasItemsInActiveTab = true;
      catMap.set(aiCat, existing);

      if (selectedCategory !== 'all' && aiCat === selectedCategory && subCat) {
        const subExisting = subMap.get(subCat) || {
          name: subCat,
          availableStockQty: 0,
          availableItemCount: 0,
          hasItemsInActiveTab: false,
        };
        subExisting.availableStockQty += availQty;
        if (qty > 0) subExisting.availableItemCount += 1;
        if (inActiveTab) subExisting.hasItemsInActiveTab = true;
        subMap.set(subCat, subExisting);
      }
    });

    const roundQty = (n: number) => Math.round(n * 100) / 100;

    const categoryStats = Array.from(catMap.values())
      .filter((c) => c.hasItemsInActiveTab)
      .map((c) => ({ ...c, availableStockQty: roundQty(c.availableStockQty) }))
      .sort((a, b) => b.availableStockQty - a.availableStockQty || a.name.localeCompare(b.name));

    const subCategoryStats = Array.from(subMap.values())
      .filter((s) => s.hasItemsInActiveTab)
      .map((s) => ({ ...s, availableStockQty: roundQty(s.availableStockQty) }))
      .sort((a, b) => b.availableStockQty - a.availableStockQty || a.name.localeCompare(b.name));

    return {
      categoryStats,
      totalAvailableStockQty: roundQty(totalAvailQty),
      subCategoryStats,
    };
  }, [products, productCategoryMap, stockFilter, selectedCategory]);

  // Reset selected category/sub-category if filtered out by tab switch
  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      !categoryStats.some((c) => c.name === selectedCategory)
    ) {
      setSelectedCategory('all');
      setSelectedSubCategory('all');
    } else if (
      selectedSubCategory !== 'all' &&
      !subCategoryStats.some((s) => s.name === selectedSubCategory)
    ) {
      setSelectedSubCategory('all');
    }
  }, [categoryStats, subCategoryStats, selectedCategory, selectedSubCategory]);

  // Counts for stock filter options
  const availableCount = useMemo(() => products.filter((p) => p.qty > 0).length, [products]);
  const zeroCount = useMemo(() => products.filter((p) => p.qty <= 0).length, [products]);
  const allCount = products.length;

  // Existing barcodes set for uniqueness check & generation
  const existingBarcodes = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.barcode && p.barcode.trim()) {
        set.add(p.barcode.trim());
      }
    });
    return set;
  }, [products]);

  const duplicateBarcodeProduct = useMemo(() => {
    const clean = normalizeBarcode(formBarcode).toLowerCase();
    if (!clean) return null;
    return (
      products.find(
        (p) =>
          p.id !== editingProduct?.id &&
          normalizeBarcode(p.barcode).toLowerCase() === clean
      ) || null
    );
  }, [products, formBarcode, editingProduct]);

  // Filter products by stock availability, search, AI category and sub-category
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      // 1. Available Stock (Without Zero) vs All Product List vs Zero Stock
      if (stockFilter === 'available' && p.qty <= 0) return false;
      if (stockFilter === 'zero' && p.qty > 0) return false;

      const meta = productCategoryMap.get(p.id);
      const aiCat = meta?.aiCategory || 'অন্যান্য';
      const subCat = meta?.subCategory || null;

      // 2. Search match (including barcode)
      const q = searchTerm.toLowerCase().trim();
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        aiCat.toLowerCase().includes(q) ||
        (subCat && subCat.toLowerCase().includes(q)) ||
        (p.color && p.color.toLowerCase().includes(q));

      // 3. AI Category & Sub-category match
      const matchCat =
        selectedCategory === 'all' || aiCat === selectedCategory;
      const matchSubCat =
        selectedSubCategory === 'all' || subCat === selectedSubCategory;

      return matchSearch && matchCat && matchSubCat;
    });
  }, [products, stockFilter, searchTerm, selectedCategory, selectedSubCategory, productCategoryMap]);

  const openAddModal = () => {
    if (!canManage) {
      showToast('শুধুমাত্র এডমিন বা ম্যানেজার নতুন পণ্য যুক্ত করতে পারেন', 'warning');
      return;
    }
    setEditingProduct(null);
    setActiveTab('basic');
    setFormName('');
    setFormQty('');
    setFormUnit('পিস');
    setFormBuyPrice('');
    setFormSellPrice('');
    setFormCategory('');
    setFormPackagingPrice('');
    setFormColor('');
    setFormColors([]);
    setFormColorQtys({});
    setCustomColorInput('');
    setFormImageUrl('');
    setFormBarcode('');
    setAiSuggestedCat(null);
    setIsCategoryManuallyEdited(false);
    setShowAddModal(true);
  };

  const openEditModal = (product: Product) => {
    if (!canManage) {
      showToast('শুধুমাত্র এডমিন বা ম্যানেজার পণ্য সংশোধন করতে পারেন', 'warning');
      return;
    }
    setEditingProduct(product);
    setActiveTab('basic');
    setFormName(product.name);
    setFormQty(String(product.qty));
    setFormUnit((product.unit as ProductUnit) || 'পিস');
    setFormBuyPrice(String(product.buyPrice));
    setFormSellPrice(String(product.sellPrice));
    setFormCategory(product.category || '');
    setFormPackagingPrice(product.packagingPrice ? String(product.packagingPrice) : '');
    setFormColor(product.color || '');
    const existingVariants = getProductColorVariants(product);
    const variantQtyMap: Record<string, string> = {};
    existingVariants.forEach((v) => {
      variantQtyMap[v.color] = String(Number(v.qty) || 0);
    });
    const initialColors =
      existingVariants.length > 0
        ? existingVariants.map((v) => v.color)
        : product.colors && product.colors.length > 0
        ? product.colors
        : product.color
        ? product.color
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
        : [];
    setFormColors(initialColors);
    setFormColorQtys(variantQtyMap);
    setCustomColorInput('');
    setFormImageUrl(product.imageUrl || '');
    setFormBarcode(product.barcode || '');
    setAiSuggestedCat(null);
    setIsCategoryManuallyEdited(Boolean(product.category && product.category.trim()));
    setShowAddModal(true);
  };

  // Helper: sum entered per-color quantities
  const colorVariantsTotal = useMemo(() => {
    let hasAny = false;
    let total = 0;
    for (const c of formColors) {
      const raw = formColorQtys[c];
      if (raw !== undefined && raw.trim() !== '') {
        const n = parseFloat(raw);
        if (!isNaN(n) && n >= 0) {
          hasAny = true;
          total += n;
        }
      }
    }
    return { hasAny, total: Math.round(total * 100) / 100 };
  }, [formColors, formColorQtys]);

  const handleUpdateColorVariantQty = (colorName: string, rawVal: string) => {
    const nextMap = { ...formColorQtys, [colorName]: rawVal };
    setFormColorQtys(nextMap);

    // Auto-sync total stock quantity whenever user enters per-color quantities
    let hasAny = false;
    let sum = 0;
    for (const c of formColors) {
      const v = nextMap[c];
      if (v !== undefined && v.trim() !== '') {
        const n = parseFloat(v);
        if (!isNaN(n) && n >= 0) {
          hasAny = true;
          sum += n;
        }
      }
    }
    if (hasAny) {
      setFormQty(String(Math.round(sum * 100) / 100));
    }
  };

  const handleProductImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const compressed = await compressProductImage(file);
      setFormImageUrl(compressed);
      showToast(
        language === 'bn' ? 'প্রোডাক্টের ছবি সংযুক্ত হয়েছে!' : 'Product image attached!',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'ছবি লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setUploadingImage(false);
      if (productImageInputRef.current) {
        productImageInputRef.current.value = '';
      }
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !targetId) return;

    if (!canManage) {
      showToast('আপনার পণ্য সংরক্ষণের অনুমতি নেই', 'error');
      return;
    }

    if (!formName.trim()) {
      showToast('প্রোডাক্টের নাম লিখুন', 'warning');
      return;
    }
    const qty = parseFloat(formQty);
    const buyPrice = parseFloat(formBuyPrice);
    const sellPrice = parseFloat(formSellPrice);
    const packagingPrice = formPackagingPrice ? parseFloat(formPackagingPrice) : 0;

    if (isNaN(qty) || qty < 0) {
      showToast('সঠিক পরিমাণ দিন', 'warning');
      return;
    }
    if (isNaN(buyPrice) || buyPrice < 0) {
      showToast('সঠিক ক্রয় মূল্য দিন', 'warning');
      return;
    }
    if (isNaN(sellPrice) || sellPrice < 0) {
      showToast('সঠিক বিক্রয় মূল্য দিন', 'warning');
      return;
    }

    // Build colors list & per-color variants
    const finalColors =
      formColors.length > 0
        ? formColors
        : formColor.trim()
        ? formColor
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
        : [];

    const hasAnyVariantQty = finalColors.some((c) => {
      const raw = formColorQtys[c];
      return raw !== undefined && raw.trim() !== '' && !isNaN(parseFloat(raw));
    });

    const finalColorVariants: ProductColorVariant[] = hasAnyVariantQty
      ? finalColors.map((c) => {
          const parsed = parseFloat(formColorQtys[c] ?? '0');
          return {
            color: c,
            qty: !isNaN(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : 0,
          };
        })
      : [];

    const computedQty =
      finalColorVariants.length > 0
        ? Math.round(finalColorVariants.reduce((sum, v) => sum + (Number(v.qty) || 0), 0) * 100) / 100
        : qty;

    setSubmitting(true);
    try {
      await saveProduct(targetId, {
        id: editingProduct ? editingProduct.id : undefined,
        name: formName.trim(),
        qty: computedQty,
        unit: formUnit,
        buyPrice,
        sellPrice,
        category: formCategory.trim(),
        packagingPrice: isNaN(packagingPrice) ? 0 : packagingPrice,
        color: finalColors.join(', '),
        colors: finalColors,
        colorVariants: finalColorVariants,
        imageUrl: formImageUrl,
        barcode: normalizeBarcode(formBarcode),
      });

      showToast(
        editingProduct ? 'প্রোডাক্টের তথ্য আপডেট হয়েছে' : 'নতুন প্রোডাক্ট যুক্ত হয়েছে',
        'success'
      );
      setShowAddModal(false);
    } catch (err) {
      console.error(err);
      showToast('সংরক্ষণ করতে সমস্যা হয়েছে', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!user || !targetId) return;
    if (!canManage) {
      showToast('শুধুমাত্র এডমিন বা ম্যানেজার পণ্য মুছতে পারেন', 'warning');
      return;
    }

    const confirmed = window.confirm(`আপনি কি "${product.name}" মুছে ফেলতে চান?`);
    if (!confirmed) return;

    try {
      await deleteProduct(targetId, product.id);
      showToast('প্রোডাক্ট মুছে ফেলা হয়েছে', 'info');
    } catch (err) {
      console.error(err);
      showToast('মুছতে সমস্যা হয়েছে', 'error');
    }
  };

  // CSV / Excel XML Drag and drop / file read
  const handleCSVFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processCSVFile(file);
    e.target.value = '';
  };

  const processCSVFile = (file: File) => {
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (!content) {
        setCsvPreview([]);
        setCsvErrors(['ফাইলটি পড়া যায়নি বা ফাঁকা রয়েছে।']);
        showToast('ফাইলটি পড়া যায়নি বা ফাঁকা রয়েছে।', 'error');
        return;
      }
      const { rows, errors } = parseProductCSV(content);
      setCsvPreview(rows);
      setCsvErrors(errors);
      if (rows.length > 0) {
        const totalUnits = rows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
        showToast(
          language === 'bn'
            ? `${toBengaliNumber(rows.length)}টি পণ্য (মোট ${toBengaliNumber(totalUnits)}টি) পাওয়া গেছে — নিচে দেখে ইমপোর্ট করুন!`
            : `Found ${rows.length} product(s) (${totalUnits} total units) — click Import!`,
          'success'
        );
      } else if (errors.length > 0) {
        showToast(errors[0], 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmCSVImport = async () => {
    if (!user || !targetId || csvPreview.length === 0) return;
    setImportingCSV(true);
    try {
      const { added, updated } = await batchImportProducts(
        targetId,
        csvPreview.map((r) => ({
          name: r.name,
          qty: r.qty,
          unit: r.unit,
          buyPrice: r.buyPrice,
          sellPrice: r.sellPrice,
          category: r.category,
          color: r.color || '',
          colors: r.colors || [],
          colorVariants: r.colorVariants || [],
          packagingPrice: r.packagingPrice || 0,
          barcode: r.barcode || '',
        })),
        products
      );

      showToast(
        `সফলভাবে ${toBengaliNumber(added)}টি নতুন এবং ${toBengaliNumber(updated)}টি প্রোডাক্ট আপডেট হয়েছে!`,
        'success'
      );
      setShowCSVModal(false);
      setCsvPreview([]);
      setCsvFileName('');
    } catch (err) {
      console.error(err);
      showToast('CSV ইমপোর্টে সমস্যা হয়েছে', 'error');
    } finally {
      setImportingCSV(false);
    }
  };

  // Live profit calculation
  const buyNum = parseFloat(formBuyPrice) || 0;
  const sellNum = parseFloat(formSellPrice) || 0;
  const packNum = parseFloat(formPackagingPrice) || 0;
  const totalCost = buyNum + packNum;
  const currentUnitProfit = sellNum - totalCost;

  const handlePurgeDemoData = async () => {
    setPurgingDemo(true);
    try {
      const count = await removeDemoProductsFromShop();
      showToast(`${toBengaliNumber(count)}টি পুরনো ডেমো প্রোডাক্ট সফলভাবে মুছে ফেলা হয়েছে!`, 'success');
    } catch (err: any) {
      console.error(err);
      showToast(err.message || 'ডেমো প্রোডাক্ট মুছতে সমস্যা হয়েছে', 'error');
    } finally {
      setPurgingDemo(false);
    }
  };

  // Quick Restock Handlers
  const openRestockModal = (p: Product) => {
    if (!canManage) {
      showToast('শুধুমাত্র এডমিন বা ম্যানেজার পণ্য রিস্টক করতে পারেন', 'warning');
      return;
    }
    setRestockingProduct(p);
    setRestockQty('');
    const variants = getProductColorVariants(p);
    const initialAdds: Record<string, string> = {};
    variants.forEach((v) => {
      initialAdds[v.color] = '';
    });
    setRestockColorAdds(initialAdds);
    setRestockBuyPrice(p.buyPrice !== undefined ? String(p.buyPrice) : '');
    setRestockSellPrice(p.sellPrice !== undefined ? String(p.sellPrice) : '');
  };

  const handleConfirmRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockingProduct || !targetId) return;

    const existingVariants = getProductColorVariants(restockingProduct);
    let added = parseFloat(restockQty);
    let updatedVariants: ProductColorVariant[] = existingVariants;

    if (existingVariants.length > 0) {
      let variantAddedSum = 0;
      let anyVariantEntered = false;
      updatedVariants = existingVariants.map((v) => {
        const rawAdd = parseFloat(restockColorAdds[v.color] || '');
        if (!isNaN(rawAdd) && rawAdd > 0) {
          anyVariantEntered = true;
          variantAddedSum += rawAdd;
          return {
            color: v.color,
            qty: Math.round(((Number(v.qty) || 0) + rawAdd) * 100) / 100,
          };
        }
        return { color: v.color, qty: Number(v.qty) || 0 };
      });
      if (anyVariantEntered) {
        added = Math.round(variantAddedSum * 100) / 100;
      }
    }

    if (isNaN(added) || added <= 0) {
      showToast('সঠিক রিস্টক সংখ্যা দিন (কমপক্ষে ১)', 'warning');
      return;
    }

    const buy = parseFloat(restockBuyPrice);
    const sell = parseFloat(restockSellPrice);

    try {
      setSubmittingRestock(true);
      const newQty = Math.round(((Number(restockingProduct.qty) || 0) + added) * 100) / 100;
      const updatedProduct: Product = {
        ...restockingProduct,
        qty: newQty,
        colorVariants: updatedVariants,
        buyPrice: !isNaN(buy) && buy >= 0 ? buy : restockingProduct.buyPrice,
        sellPrice: !isNaN(sell) && sell >= 0 ? sell : restockingProduct.sellPrice,
      };

      await saveProduct(targetId, updatedProduct);
      showToast(
        `"${restockingProduct.name}" সফলভাবে রিস্টক হয়েছে (+${toBengaliNumber(added)} ${restockingProduct.unit})! এখন এভেইলেবল স্টকে যুক্ত হয়েছে।`,
        'success'
      );
      setRestockingProduct(null);
    } catch (err: any) {
      console.error('Restock error:', err);
      showToast(err.message || 'রিস্টক করতে সমস্যা হয়েছে', 'error');
    } finally {
      setSubmittingRestock(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Staff / Sales Price & Stock Notice Banner */}
      {isViewer && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl flex items-center gap-2.5 text-xs text-blue-900">
          <Package className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            <strong>{language === 'bn' ? 'কর্মচারী স্টক ও মূল্য তালিকা:' : 'Staff Stock & Price View:'}</strong>{' '}
            {language === 'bn'
              ? 'এখানে দোকানের বর্তমান মজুদ (স্টক), কালার এবং বিক্রয়মূল্য দেখতে ও বারকোড স্ক্যান করে পণ্য খুঁজতে পারবেন।'
              : 'Browse current product stock, colors, selling prices, and scan barcodes to search items.'}
          </span>
        </div>
      )}

      {/* Demo Products Found Warning Banner */}
      {demoProductsCount > 0 && canManage && (
        <div className="p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-in fade-in">
          <div className="flex items-start gap-2.5">
            <div className="p-2 bg-amber-100 text-amber-700 rounded-xl shrink-0 mt-0.5 sm:mt-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="font-bold text-amber-900 text-sm flex items-center gap-1.5">
                <span>দোকানে পুরনো ডেমো ডাটা পাওয়া গেছে ({toBengaliNumber(demoProductsCount)}টি স্যাম্পল পণ্য)</span>
              </div>
              <p className="text-[11px] text-amber-700 mt-0.5 leading-relaxed">
                বাসমতি চাল, মিনিকেট চাল, তীর সয়াবিন তেল ইত্যাদি টেস্ট ডেমো পণ্য রয়েছে। আপনি চাইলে ১ ক্লিকে এগুলো মুছে আপনার দোকান পরিষ্কার রাখতে পারেন।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePurgeDemoData}
            disabled={purgingDemo}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold rounded-xl shadow-xs shrink-0 flex items-center gap-1.5 transition text-xs disabled:opacity-50 self-end sm:self-auto cursor-pointer"
          >
            {purgingDemo ? (
              <>
                <span className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent" />
                <span>পরিষ্কার হচ্ছে...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>পুরনো ডেমো ডাটা মুছুন</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Top Header & Action Buttons */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <span>{language === 'bn' ? 'স্টক ম্যানেজমেন্ট' : 'Stock Management'}</span>
            <span className="text-xs px-2 py-0.5 bg-blue-100 text-blue-700 font-semibold rounded-full">
              {formatNumber(products.length, language)} {language === 'bn' ? 'টি পণ্য' : 'items'}
            </span>
          </h2>
          <p className="text-xs text-slate-500">
            {language === 'bn'
              ? `${currentShop?.name || 'দোকানের'} মজুদ পণ্য ও মূল্য তালিকা`
              : 'Live inventory stock and price catalog'}
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowCSVModal(true)}
              className="p-2 sm:px-3 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition border border-slate-200"
              title={language === 'bn' ? 'Excel (.xml / .xls) বা CSV ফাইল আপলোড করুন' : 'Upload Excel (.xml / .xls) or CSV file'}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span className="hidden sm:inline">{language === 'bn' ? 'Excel / CSV ইমপোর্ট' : 'Excel / CSV'}</span>
            </button>

            <button
              onClick={openAddModal}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm active:scale-95 transition"
            >
              <Plus className="w-4 h-4" />
              <span>{language === 'bn' ? 'নতুন প্রোডাক্ট' : 'New Product'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Inventory Valuation & Total Purchase Cost Card (মজুদ পণ্যের মোট ক্রয়ের মূল্য ও সম্পদ মূল্যায়ন) */}
      {!isViewer && (
        <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-blue-950 text-white rounded-2xl p-4 shadow-md border border-indigo-800/40 animate-in fade-in">
          <div className="flex items-center justify-between pb-3 border-b border-indigo-700/40">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-400/20">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <span>{language === 'bn' ? 'মজুদ পণ্যের মোট ক্রয়মূল্য ও সম্পদ' : 'Inventory Asset Valuation'}</span>
                </h3>
                <p className="text-[11px] text-indigo-200/80">
                  {language === 'bn'
                    ? 'দোকানের বর্তমান মোট মজুদ পণ্যের ক্রয় ও বিক্রয় হিসাব'
                    : 'Current inventory cost value, retail value & profit'}
                </p>
              </div>
            </div>
            <span className="text-[11px] px-2.5 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold rounded-full">
              {formatNumber(products.length, language)} {language === 'bn' ? 'আইটেম স্টক' : 'Items'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3">
            {/* 1. মোট ক্রয়ের মূল্য */}
            <div className="bg-white/10 backdrop-blur-xs rounded-xl p-2.5 border border-white/10">
              <div className="text-[11px] text-indigo-200 font-medium">
                {language === 'bn' ? 'মোট ক্রয়ের মূল্য (Total Cost)' : 'Total Cost Value'}
              </div>
              <div className="text-base sm:text-lg font-bold text-amber-300 mt-0.5">
                {formatCurrency(totalInventoryBuyValue, language)}
              </div>
              <div className="text-[10px] text-indigo-200/70 mt-0.5">
                {language === 'bn' ? 'বর্তমান স্টকে থাকা পণ্যের ক্রয়মূল্য' : 'Current stock buy value'}
              </div>
            </div>

            {/* 2. মোট সম্ভাব্য বিক্রয়মূল্য */}
            <div className="bg-white/10 backdrop-blur-xs rounded-xl p-2.5 border border-white/10">
              <div className="text-[11px] text-indigo-200 font-medium">
                {language === 'bn' ? 'সম্ভাব্য বিক্রয়মূল্য (Retail Value)' : 'Total Retail Value'}
              </div>
              <div className="text-base sm:text-lg font-bold text-emerald-300 mt-0.5">
                {formatCurrency(totalInventorySellValue, language)}
              </div>
              <div className="text-[10px] text-indigo-200/70 mt-0.5">
                {language === 'bn' ? 'সব পণ্য বিক্রির আনুমানিক মান' : 'Expected total sales'}
              </div>
            </div>

            {/* 3. সম্ভাব্য গ্রস লাভ */}
            <div className="col-span-2 sm:col-span-1 bg-white/10 backdrop-blur-xs rounded-xl p-2.5 border border-white/10">
              <div className="text-[11px] text-indigo-200 font-medium">
                {language === 'bn' ? 'সম্ভাব্য লাভ (Potential Profit)' : 'Potential Profit'}
              </div>
              <div className="text-base sm:text-lg font-bold text-cyan-300 mt-0.5">
                {formatCurrency(Math.max(0, totalInventorySellValue - totalInventoryBuyValue), language)}
              </div>
              <div className="text-[10px] text-indigo-200/70 mt-0.5">
                {language === 'bn' ? 'বিক্রয়মূল্য ও ক্রয়মূল্যের পার্থক্য' : 'Expected stock margin'}
              </div>
            </div>
          </div>

          {/* All-time Acquired Stock Valuation pill */}
          <div className="mt-3 pt-2.5 border-t border-indigo-700/40 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-100">
            <span className="flex items-center gap-1.5 font-medium">
              <span className="w-2 h-2 rounded-full bg-yellow-400"></span>
              <span>{language === 'bn' ? 'বিজনেস শুরু থেকে এ পর্যন্ত সর্বমোট ক্রয়মূল্য:' : 'All-Time Acquired Purchase Cost:'}</span>
              <strong className="text-yellow-300 font-bold">{formatCurrency(allTimeTotalPurchaseCost, language)}</strong>
            </span>
            <span className="text-[11px] bg-white/10 px-2.5 py-0.5 rounded-lg border border-white/15 text-blue-200 font-medium">
              {language === 'bn' ? `মোট ক্রয়কৃত পণ্য: ${formatNumber(allTimeTotalPurchaseUnits, language)} টি` : `Total Acquired: ${formatNumber(allTimeTotalPurchaseUnits, language)} units`}
            </span>
          </div>
        </div>
      )}

      {/* Search and Category Filter Card */}
      <div className="bg-white p-3 rounded-2xl border border-slate-100 shadow-sm space-y-2.5">
        {/* Stock Filter Segmented Tabs: Available Stock vs All Products vs Out of Stock */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setStockFilter('available')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              stockFilter === 'available'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="truncate">{language === 'bn' ? 'স্টক আছে (Available)' : 'Available Stock'}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                stockFilter === 'available' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {formatNumber(availableCount, language)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStockFilter('all')}
            className={`py-2 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              stockFilter === 'all'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="truncate">{language === 'bn' ? 'সকল পণ্য (All List)' : 'All Products'}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                stockFilter === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {formatNumber(allCount, language)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStockFilter('zero')}
            className={`col-span-2 sm:col-span-1 py-2 px-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
              stockFilter === 'zero'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="truncate">{language === 'bn' ? 'শূন্য স্টক (Out of Stock)' : 'Zero Stock'}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                stockFilter === 'zero' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {formatNumber(zeroCount, language)}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                language === 'bn'
                  ? 'প্রোডাক্টের নাম, বারকোড, কালার বা ক্যাটাগরি দিয়ে খুঁজুন...'
                  : 'Search by name, barcode, color or category...'
              }
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setScannerMode('search')}
            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition cursor-pointer"
            title={language === 'bn' ? 'বারকোড স্ক্যান করে খুঁজুন' : 'Scan barcode to search'}
          >
            <ScanBarcode className="w-4 h-4" />
            <span className="hidden sm:inline">{language === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
          </button>
        </div>

        {/* AI-Based Unified Category Filter Tags with Available Stock in Brackets */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSelectedSubCategory('all');
              }}
              className={`px-3 py-1 rounded-xl whitespace-nowrap font-medium transition flex items-center gap-1 ${
                selectedCategory === 'all'
                  ? 'bg-blue-600 text-white font-bold shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>{language === 'bn' ? 'সকল' : 'All'}</span>
              <span
                className={`text-[10px] ${
                  selectedCategory === 'all' ? 'text-blue-100' : 'text-slate-500'
                }`}
              >
                ({formatNumber(totalAvailableStockQty, language)})
              </span>
            </button>
            {categoryStats.map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.name);
                  setSelectedSubCategory('all');
                }}
                className={`px-3 py-1 rounded-xl whitespace-nowrap font-medium transition flex items-center gap-1 ${
                  selectedCategory === cat.name
                    ? 'bg-blue-600 text-white font-bold shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>{cat.name}</span>
                <span
                  className={`text-[10px] ${
                    selectedCategory === cat.name ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  ({formatNumber(cat.availableStockQty, language)})
                </span>
              </button>
            ))}
          </div>

          {/* Sub-Category Bar inside Bag / Watch etc. when multiple sub-types exist */}
          {selectedCategory !== 'all' && subCategoryStats.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5 pl-1 border-t border-slate-100 text-[11px] no-scrollbar animate-in fade-in">
              <span className="text-[10px] font-bold text-indigo-600 whitespace-nowrap flex items-center gap-0.5">
                <Sparkles className="w-3 h-3" />
                {selectedCategory}:
              </span>
              <button
                type="button"
                onClick={() => setSelectedSubCategory('all')}
                className={`px-2.5 py-0.5 rounded-lg whitespace-nowrap font-medium transition flex items-center gap-1 ${
                  selectedSubCategory === 'all'
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                }`}
              >
                <span>{language === 'bn' ? `সব ${selectedCategory}` : `All ${selectedCategory}`}</span>
                <span className={`text-[9px] ${selectedSubCategory === 'all' ? 'text-indigo-100' : 'text-indigo-500'}`}>
                  ({formatNumber(
                    categoryStats.find((c) => c.name === selectedCategory)?.availableStockQty || 0,
                    language
                  )})
                </span>
              </button>
              {subCategoryStats.map((sub) => (
                <button
                  key={sub.name}
                  type="button"
                  onClick={() => setSelectedSubCategory(sub.name)}
                  className={`px-2.5 py-0.5 rounded-lg whitespace-nowrap font-medium transition flex items-center gap-1 ${
                    selectedSubCategory === sub.name
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{sub.name}</span>
                  <span className={`text-[9px] ${selectedSubCategory === sub.name ? 'text-indigo-100' : 'text-slate-500'}`}>
                    ({formatNumber(sub.availableStockQty, language)})
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Zero Stock / Stock Out Notice Banner */}
      {stockFilter === 'zero' && (
        <div className="p-3 bg-gradient-to-r from-rose-50 via-amber-50 to-orange-50 border border-rose-200 rounded-2xl flex items-center justify-between gap-3 text-xs shadow-2xs animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-rose-100 text-rose-700 rounded-xl shrink-0">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h4 className="font-bold text-rose-950">
                {language === 'bn' ? 'স্টক আউট / শূন্য স্টক পণ্য তালিকা' : 'Out of Stock Products'}
              </h4>
              <p className="text-[11px] text-rose-700 mt-0.5">
                {language === 'bn'
                  ? 'এই পণ্যগুলোর মজুদ শেষ হয়ে গেছে। নতুন মাল কেনা হলে ডানের "রিস্টক" বাটনে ক্লিক করে সহজে আবার স্টকে ফেরত আনুন।'
                  : 'These products have zero quantity. Click "Restock" to add fresh inventory.'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-rose-600 text-white rounded-full font-bold text-[10px] shrink-0">
            {formatNumber(zeroCount, language)} {language === 'bn' ? 'টি শেষ' : 'items'}
          </span>
        </div>
      )}

      {/* Product List Table / Cards */}
      {filteredProducts.length === 0 ? (
        stockFilter === 'zero' ? (
          <div className="bg-white rounded-2xl p-8 border border-slate-100 shadow-sm text-center">
            <div className="text-4xl mb-2">🎉</div>
            <p className="font-bold text-emerald-700 text-base">
              {language === 'bn' ? 'চমৎকার! কোনো পণ্যই স্টক আউট নেই' : 'All products in stock!'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {language === 'bn'
                ? 'বর্তমানে আপনার দোকানে কোনো পণ্যের স্টক শূন্য নেই। সব পণ্যই সক্রিয় বিক্রির জন্য প্রস্তুত।'
                : 'There are currently no out-of-stock products.'}
            </p>
            <button
              type="button"
              onClick={() => setStockFilter('available')}
              className="mt-3.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
            >
              {language === 'bn' ? 'এভেইলেবল স্টক দেখুন' : 'View Available Stock'}
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-2xl p-8 border border-slate-100 shadow-sm text-center">
            <div className="text-3xl mb-2">📦</div>
            <p className="font-semibold text-slate-700 text-sm">
              {language === 'bn' ? 'কোনো প্রোডাক্ট পাওয়া যায়নি' : 'No products found'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {searchTerm
                ? (language === 'bn' ? 'অন্য নাম দিয়ে সার্চ করুন' : 'Try searching with another keyword')
                : (language === 'bn' ? 'নতুন প্রোডাক্ট যুক্ত করুন' : 'Add your first product to get started')}
            </p>
            {canManage && !searchTerm && (
              <button
                onClick={openAddModal}
                className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />{' '}
                {language === 'bn' ? 'প্রথম প্রোডাক্ট যোগ করুন' : 'Add First Product'}
              </button>
            )}
          </div>
        )
      ) : (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-600 font-bold">
                <tr>
                  <th className="py-3 px-3">{language === 'bn' ? 'প্রোডাক্টের বিবরণ' : 'Product Details'}</th>
                  <th className="py-3 px-2 text-center">{language === 'bn' ? 'স্টক' : 'Stock'}</th>
                  {!isViewer && <th className="py-3 px-2 text-right">{language === 'bn' ? 'ক্রয় মূল্য' : 'Buy Price'}</th>}
                  <th className="py-3 px-2 text-right">{language === 'bn' ? 'বিক্রয় মূল্য' : 'Sell Price'}</th>
                  {!isViewer && <th className="py-3 px-2 text-right">{language === 'bn' ? 'নিট লাভ' : 'Net Profit'}</th>}
                  {canManage && <th className="py-3 px-2.5 text-center">{language === 'bn' ? 'অ্যাকশন / রিস্টক' : 'Action'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const isLow = p.qty <= 5;
                  const itemCost = p.buyPrice + (p.packagingPrice || 0);
                  const unitProfit = p.sellPrice - itemCost;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-2.5 px-3">
                        <div className="flex items-start gap-2.5">
                          {p.imageUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImageProduct({ name: p.name, imageUrl: p.imageUrl! })
                              }
                              className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-white shadow-2xs hover:ring-2 hover:ring-blue-500 transition cursor-pointer"
                              title={language === 'bn' ? 'বড় করে ছবি দেখুন' : 'View full image'}
                            >
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center shrink-0 text-slate-400">
                              <Package className="w-4 h-4" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 leading-snug">{p.name}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              {(() => {
                                const catInfo = productCategoryMap.get(p.id);
                                const displayCat = catInfo?.aiCategory || p.category;
                                const displaySub = catInfo?.subCategory;
                                return displayCat ? (
                                  <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-medium">
                                    {displaySub ? `${displayCat} • ${displaySub}` : displayCat}
                                  </span>
                                ) : null;
                              })()}
                              {p.barcode && (
                                <span className="text-[10px] bg-cyan-50 text-cyan-800 border border-cyan-200/80 px-1.5 py-0.2 rounded font-mono font-semibold flex items-center gap-1">
                                  <ScanBarcode className="w-2.5 h-2.5 text-cyan-600" />
                                  {p.barcode}
                                </span>
                              )}
                              {(() => {
                                const variants = getProductColorVariants(p);
                                if (variants.length > 0) {
                                  return variants.map((v) => {
                                    const vQty = Number(v.qty) || 0;
                                    const matchedCol = COMMON_COLORS.find((col) => col.name === v.color);
                                    return (
                                      <span
                                        key={v.color}
                                        className={`text-[10px] px-1.5 py-0.2 rounded font-semibold flex items-center gap-1 border ${
                                          vQty <= 0
                                            ? 'bg-rose-50 text-rose-600 border-rose-200/70 line-through'
                                            : 'bg-purple-50 text-purple-800 border-purple-200/70'
                                        }`}
                                      >
                                        {matchedCol ? (
                                          <span className={`w-2 h-2 rounded-full shrink-0 ${matchedCol.bg}`} />
                                        ) : (
                                          <Palette className="w-2.5 h-2.5 text-purple-600 shrink-0" />
                                        )}
                                        <span>{v.color}</span>
                                        <span className="font-bold tabular-nums opacity-85">
                                          ({formatNumber(vQty, language)})
                                        </span>
                                      </span>
                                    );
                                  });
                                }
                                if (p.colors && p.colors.length > 0) {
                                  return p.colors.map((c) => (
                                    <span
                                      key={c}
                                      className="text-[10px] bg-purple-50 text-purple-700 border border-purple-200/60 px-1.5 py-0.2 rounded font-medium flex items-center gap-1"
                                    >
                                      <Palette className="w-2.5 h-2.5 text-purple-600" />
                                      {c}
                                    </span>
                                  ));
                                }
                                if (p.color) {
                                  return (
                                    <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-200/60 px-1.5 py-0.2 rounded font-medium flex items-center gap-1">
                                      <Palette className="w-2.5 h-2.5 text-purple-600" />
                                      {p.color}
                                    </span>
                                  );
                                }
                                return null;
                              })()}
                              {!isViewer && Boolean(p.packagingPrice && p.packagingPrice > 0) && (
                                <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200/60 px-1.5 py-0.2 rounded font-medium flex items-center gap-1">
                                  <Package className="w-2.5 h-2.5 text-amber-600" />
                                  {language === 'bn' ? 'প্যাক: ' : 'Pack: '}{formatCurrency(p.packagingPrice!, language)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            isLow
                              ? 'bg-rose-100 text-rose-700 border border-rose-200 animate-pulse'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {formatQty(p.qty, p.unit, language)}
                        </span>
                        {isLow && (
                          <div className="text-[9px] text-rose-600 font-bold mt-0.5">
                            {language === 'bn' ? 'কম স্টক!' : 'Low Stock!'}
                          </div>
                        )}
                      </td>
                      {!isViewer && (
                        <td className="py-2.5 px-2 text-right font-medium text-slate-600 whitespace-nowrap">
                          <div>{formatCurrency(p.buyPrice, language)}</div>
                          {Boolean(p.packagingPrice && p.packagingPrice > 0) && (
                            <div className="text-[10px] text-slate-400">
                              +{language === 'bn' ? 'প্যাক ' : 'Pack '}{formatCurrency(p.packagingPrice!, language)}
                            </div>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-2 text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(p.sellPrice, language)}
                      </td>
                      {!isViewer && (
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              unitProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {formatCurrency(unitProfit, language)}
                          </span>
                        </td>
                      )}
                      {canManage && (
                        <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            {p.qty <= 0 ? (
                              <button
                                type="button"
                                onClick={() => openRestockModal(p)}
                                title={language === 'bn' ? 'পণ্যটি পুনরায় রিস্টক করুন' : 'Restock product'}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{language === 'bn' ? 'রিস্টক' : 'Restock'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openRestockModal(p)}
                                title={language === 'bn' ? 'স্টক যোগ করুন (রিস্টক)' : 'Add stock (Restock)'}
                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setLabelModalProduct(p)}
                              title={language === 'bn' ? 'বারকোড স্টিকার / প্রিন্ট' : 'Barcode Sticker / Print'}
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                            >
                              <ScanBarcode className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              title={language === 'bn' ? 'এডিট করুন' : 'Edit'}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p)}
                              title={language === 'bn' ? 'মুছে ফেলুন' : 'Delete'}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal with Packaging & Color Tabs */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-700 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-base flex items-center gap-2">
                <span>
                  {editingProduct
                    ? (language === 'bn' ? 'পণ্য সংশোধন করুন' : 'Edit Product')
                    : (language === 'bn' ? 'নতুন পণ্য যোগ করুন' : 'Add New Product')}
                </span>
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-white/80 hover:text-white rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Tabs: Basic Info vs Packaging & Color */}
            <div className="flex border-b border-slate-200 bg-slate-50 shrink-0 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('basic')}
                className={`flex-1 py-2.5 text-center border-b-2 transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'basic'
                    ? 'border-blue-600 text-blue-600 bg-white font-bold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'মূল বিবরণ' : 'Basic Info'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('packaging_color')}
                className={`flex-1 py-2.5 text-center border-b-2 transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'packaging_color'
                    ? 'border-purple-600 text-purple-600 bg-white font-bold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'প্যাকেজিং ও কালার অপশন' : 'Packaging & Color'}</span>
                {(formPackagingPrice || formColors.length > 0 || formColor) && (
                  <span className="w-2 h-2 rounded-full bg-purple-600" />
                )}
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-4 space-y-3.5 overflow-y-auto flex-1 text-xs">
              {activeTab === 'basic' && (
                <>
                  {/* Product Name with AI Auto-Categorize trigger */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {language === 'bn' ? 'প্রোডাক্টের নাম' : 'Product Name'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        value={formName}
                        onChange={(e) => handleProductNameChange(e.target.value)}
                        placeholder={
                          language === 'bn'
                            ? 'যেমন: বাসমতি চাল ৫ কেজি / টি-শার্ট কটন'
                            : 'e.g. Basmati Rice 5kg / Cotton T-Shirt'
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                      />
                    </div>

                    {/* AI Suggestion Chip */}
                    {aiThinking && (
                      <div className="text-[11px] text-blue-600 flex items-center gap-1 mt-1 font-medium animate-pulse">
                        <Sparkles className="w-3 h-3 text-blue-500 animate-spin" />
                        <span>
                          {language === 'bn'
                            ? 'এআই ক্যাটাগরি বিশ্লেষণ করছে...'
                            : 'AI analyzing category...'}
                        </span>
                      </div>
                    )}
                    {aiSuggestedCat && (
                      <div className="mt-1.5 p-2 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200/80 flex items-center justify-between gap-1 text-[11px]">
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>
                            {language === 'bn' ? 'এআই প্রস্তাবিত ক্যাটাগরি:' : 'Suggested Category:'}
                          </span>
                          <span className="font-bold text-indigo-800 bg-white px-2 py-0.5 rounded-lg border border-indigo-200">
                            {aiSuggestedCat}
                          </span>
                        </div>
                        {formCategory !== aiSuggestedCat ? (
                          <button
                            type="button"
                            onClick={() => {
                              setFormCategory(aiSuggestedCat);
                              setIsCategoryManuallyEdited(false);
                            }}
                            className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md font-bold text-[10px] shrink-0"
                          >
                            {language === 'bn' ? 'এপ্লাই' : 'Apply'}
                          </button>
                        ) : (
                          <span className="text-emerald-700 font-bold text-[10px] flex items-center gap-0.5">
                            <Check className="w-3 h-3" />{' '}
                            {language === 'bn' ? 'সক্রিয়' : 'Active'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'বর্তমান স্টক (পরিমাণ)' : 'Current Stock (Qty)'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        min="0"
                        value={formQty}
                        readOnly={colorVariantsTotal.hasAny}
                        onChange={(e) => setFormQty(e.target.value)}
                        placeholder="10"
                        className={`w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums ${
                          colorVariantsTotal.hasAny
                            ? 'bg-purple-50/70 border-purple-300 font-bold text-purple-900 cursor-not-allowed'
                            : 'bg-slate-50 border-slate-300 focus:bg-white'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'একক (Unit)' : 'Unit'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={formUnit}
                        onChange={(e) => setFormUnit(e.target.value as ProductUnit)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                      >
                        {PRODUCT_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {formatUnit(u, language)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between -mt-1.5 text-[10px]">
                    {colorVariantsTotal.hasAny ? (
                      <span className="text-purple-700 font-semibold flex items-center gap-1">
                        <Palette className="w-3 h-3 shrink-0" />
                        <span>
                          {language === 'bn'
                            ? `${formColors.length}টি কালার অনুযায়ী অটো যোগ হয়েছে (মোট: ${formatNumber(colorVariantsTotal.total, language)} ${formUnit})`
                            : `Auto-summed from ${formColors.length} colors (${colorVariantsTotal.total} ${formUnit})`}
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {language === 'bn'
                          ? 'একাধিক কালারের আলাদা সংখ্যা দিতে চান?'
                          : 'Have different quantities per color?'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('packaging_color')}
                      className="text-purple-700 hover:text-purple-900 font-bold underline cursor-pointer shrink-0 ml-2"
                    >
                      {colorVariantsTotal.hasAny
                        ? language === 'bn'
                          ? 'কালার এডিট করুন'
                          : 'Edit Colors'
                        : language === 'bn'
                        ? 'কালার ও সংখ্যা দিন →'
                        : 'Set Color Qty →'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'ক্রয় মূল্য (৳)' : 'Buy Price (৳)'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        min="0"
                        value={formBuyPrice}
                        onChange={(e) => setFormBuyPrice(e.target.value)}
                        placeholder="450"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'বিক্রয় মূল্য (৳)' : 'Sell Price (৳)'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        min="0"
                        value={formSellPrice}
                        onChange={(e) => setFormSellPrice(e.target.value)}
                        placeholder="520"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                      />
                    </div>
                  </div>

                  {/* Category Field with quick category suggestions */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-slate-700 flex items-center gap-1">
                        <span>{language === 'bn' ? 'ক্যাটাগরি' : 'Category'}</span>
                        <span className="text-slate-400 font-normal text-[11px]">
                          {language === 'bn' ? '(ইচ্ছেমতো পরিবর্তনযোগ্য)' : '(Customizable)'}
                        </span>
                      </label>
                      <span className="text-[10px] text-slate-400">
                        {language === 'bn' ? 'নিচে ক্লিক করে বেছে নিন' : 'Click below to select'}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={formCategory}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormCategory(val);
                          setIsCategoryManuallyEdited(val.trim().length > 0);
                        }}
                        placeholder={
                          language === 'bn'
                            ? 'যেমন: Wallet, Watch, চাল, তেল, পোশাক...'
                            : 'e.g. Wallet, Watch, Rice, Clothing...'
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white pr-8"
                      />
                      {formCategory && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormCategory('');
                            setIsCategoryManuallyEdited(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                          title={language === 'bn' ? 'ক্যাটাগরি খালি করুন' : 'Clear category'}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Auto Category Indicator & Manual Controls */}
                    <div className="flex items-center justify-between mt-1 text-[11px] min-h-[16px]">
                      {aiSuggestedCat && formCategory === aiSuggestedCat && (
                        <span className="text-emerald-700 font-semibold flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-emerald-600" />
                          এআই অটো ক্যাটাগরি: <strong className="underline">{aiSuggestedCat}</strong>
                        </span>
                      )}
                      {isCategoryManuallyEdited && (
                        <div className="flex items-center justify-between w-full">
                          <span className="text-slate-500">
                            ✍️ ম্যানুয়ালি নির্ধারিত
                          </span>
                          {aiSuggestedCat && formCategory !== aiSuggestedCat && (
                            <button
                              type="button"
                              onClick={() => {
                                setFormCategory(aiSuggestedCat);
                                setIsCategoryManuallyEdited(false);
                              }}
                              className="text-indigo-600 hover:text-indigo-800 font-bold text-[10px] flex items-center gap-1 hover:underline ml-auto"
                            >
                              <Sparkles className="w-3 h-3" />
                              এআই ক্যাটাগরিতে ফেরত যান ({aiSuggestedCat})
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Quick Category Buttons */}
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {COMMON_CATEGORIES.slice(0, 10).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setFormCategory(cat);
                            setIsCategoryManuallyEdited(true);
                          }}
                          className={`text-[10px] px-2 py-0.5 rounded-lg border transition ${
                            formCategory === cat
                              ? 'bg-blue-600 text-white border-blue-600 font-bold'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Optional Product Photo & Barcode Section */}
                  <div className="grid grid-cols-1 gap-3 pt-1">
                    {/* Optional Photo Upload */}
                    <div className="p-2.5 bg-slate-50 border border-slate-200/90 rounded-xl flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {formImageUrl ? (
                          <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-300 bg-white shrink-0 shadow-2xs">
                            <img
                              src={formImageUrl}
                              alt="Preview"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center shrink-0 text-slate-400">
                            <ImageIcon className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-slate-700 text-xs flex items-center gap-1">
                            <span>{language === 'bn' ? 'প্রোডাক্টের ছবি' : 'Product Photo'}</span>
                            <span className="text-[10px] font-normal text-slate-400">
                              ({language === 'bn' ? 'ঐচ্ছিক' : 'Optional'})
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 leading-tight mt-0.5">
                            {language === 'bn'
                              ? 'ছবি দেখেই পণ্য চেনার জন্য ছোট সাইজে সেভ হবে'
                              : 'Auto-compressed thumbnail for quick recognition'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          ref={productImageInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleProductImageChange}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={() => productImageInputRef.current?.click()}
                          className="px-2.5 py-1.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>
                            {uploadingImage
                              ? language === 'bn'
                                ? 'লোড...'
                                : 'Loading...'
                              : formImageUrl
                              ? language === 'bn'
                                ? 'বদলান'
                                : 'Change'
                              : language === 'bn'
                              ? 'ছবি দিন'
                              : 'Upload'}
                          </span>
                        </button>
                        {formImageUrl && (
                          <button
                            type="button"
                            onClick={() => setFormImageUrl('')}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg border border-rose-200/70 transition cursor-pointer"
                            title={language === 'bn' ? 'ছবি মুছুন' : 'Remove photo'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Optional Barcode / SKU */}
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'বারকোড / পণ্য কোড' : 'Barcode / SKU'}{' '}
                        <span className="text-slate-400 font-normal text-[11px]">
                          ({language === 'bn' ? 'ঐচ্ছিক - স্ক্যান বা তৈরি করুন' : 'Optional'})
                        </span>
                      </label>
                      <div className="flex gap-1.5">
                        <div className="relative flex-1">
                          <ScanBarcode className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={formBarcode}
                            onChange={(e) => setFormBarcode(e.target.value)}
                            onKeyDown={(e) => {
                              // Prevent USB barcode scanner trailing Enter from submitting the product form
                              if (e.key === 'Enter') {
                                e.preventDefault();
                              }
                            }}
                            placeholder={
                              language === 'bn'
                                ? 'স্ক্যান করুন বা কোড লিখুন...'
                                : 'Scan or type barcode...'
                            }
                            className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                          />
                          {formBarcode && (
                            <button
                              type="button"
                              onClick={() => setFormBarcode('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setScannerMode('form')}
                          className="px-2.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-[11px] flex items-center gap-1 shrink-0 transition cursor-pointer"
                          title={language === 'bn' ? 'ক্যামেরা দিয়ে স্ক্যান করুন' : 'Scan with camera'}
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>{language === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormBarcode(generateUniqueBarcode(existingBarcodes))}
                          className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl font-bold text-[11px] flex items-center gap-1 shrink-0 transition cursor-pointer"
                          title={language === 'bn' ? 'নিজস্ব অটো বারকোড তৈরি করুন' : 'Auto-generate barcode'}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{language === 'bn' ? 'অটো' : 'Auto'}</span>
                        </button>
                      </div>
                      {duplicateBarcodeProduct && (
                        <p className="text-[10px] text-amber-700 font-semibold mt-1 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>
                            {language === 'bn'
                              ? `সতর্কতা: এই বারকোডটি "${duplicateBarcodeProduct.name}" পণ্যে আগে থেকেই ব্যবহৃত হয়েছে`
                              : `Note: Barcode already assigned to "${duplicateBarcodeProduct.name}"`}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Tab 2: Packaging Price & Color Options */}
              {activeTab === 'packaging_color' && (
                <div className="space-y-4">
                  {/* Packaging Cost */}
                  <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-2xl space-y-2">
                    <div className="flex items-center gap-2">
                      <Package className="w-4 h-4 text-amber-600" />
                      <div>
                        <h4 className="font-bold text-amber-900 text-xs">
                          {language === 'bn' ? 'প্যাকেজিং খরচ (Packaging Cost)' : 'Packaging Cost (Per Unit)'}
                        </h4>
                        <p className="text-[10px] text-amber-700">
                          {language === 'bn'
                            ? 'বক্স, প্যাকেট, কার্টন বা গিফট র‍্যাপিংয়ের প্রতি ইউনিটের অতিরিক্ত খরচ'
                            : 'Additional cost per unit for box, packaging or wrapping'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold">
                          ৳
                        </span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={formPackagingPrice}
                          onChange={(e) => setFormPackagingPrice(e.target.value)}
                          placeholder="0.00"
                          className="w-full pl-7 pr-3 py-2 bg-white border border-amber-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formPackagingPrice
                          ? (language === 'bn' ? `৳${formPackagingPrice} যোগ হবে` : `+৳${formPackagingPrice}`)
                          : (language === 'bn' ? 'ঐচ্ছিক' : 'Optional')}
                      </div>
                    </div>
                  </div>

                  {/* Color Option (Multi-Color Selection) */}
                  <div className="p-3 bg-purple-50/70 border border-purple-200/80 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Palette className="w-4 h-4 text-purple-600" />
                        <div>
                          <h4 className="font-bold text-purple-900 text-xs">
                            {language === 'bn' ? 'একাধিক কালার অপশন (Multi-Color Options)' : 'Color Variants'}
                          </h4>
                          <p className="text-[10px] text-purple-700">
                            {language === 'bn'
                              ? 'একই প্রোডাক্টের একাধিক রঙ থাকলে সবগুলো সিলেক্ট করুন (যেমন: ৩ পিস লাল, নীল, কালো)'
                              : 'Select multiple colors for this product if you have multiple color variants'}
                          </p>
                        </div>
                      </div>
                      {formColors.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormColors([]);
                            setFormColor('');
                            setFormColorQtys({});
                          }}
                          className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          {language === 'bn' ? 'সব মুছুন' : 'Clear All'}
                        </button>
                      )}
                    </div>

                    {/* Selected Color Rows with Per-Color Stock Quantity Input */}
                    {formColors.length > 0 && (
                      <div className="p-2.5 bg-white rounded-xl border border-purple-200 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-purple-950 gap-2">
                          <span>
                            {language === 'bn'
                              ? `কালার অনুযায়ী সংখ্যা লিখুন (${formColors.length}টি):`
                              : `Quantity per Color (${formColors.length}):`}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold tabular-nums">
                            {language === 'bn'
                              ? `মোট: ${formatNumber(colorVariantsTotal.hasAny ? colorVariantsTotal.total : parseFloat(formQty) || 0, language)} ${formUnit}`
                              : `Total: ${colorVariantsTotal.hasAny ? colorVariantsTotal.total : parseFloat(formQty) || 0} ${formUnit}`}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {formColors.map((colorName) => {
                            const matchedCol = COMMON_COLORS.find((c) => c.name === colorName);
                            const currentVal = formColorQtys[colorName] ?? '';
                            const numVal = parseFloat(currentVal) || 0;
                            return (
                              <div
                                key={colorName}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-purple-50/60 border border-purple-200/80 rounded-xl"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {matchedCol ? (
                                    <span className={`w-3.5 h-3.5 rounded-full shrink-0 shadow-2xs ${matchedCol.bg}`} />
                                  ) : (
                                    <span className="w-3.5 h-3.5 rounded-full shrink-0 bg-purple-500" />
                                  )}
                                  <span className="font-bold text-slate-900 text-xs truncate">
                                    {colorName}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateColorVariantQty(
                                        colorName,
                                        String(Math.max(0, numVal - 1))
                                      )
                                    }
                                    className="w-6 h-6 rounded-lg bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="১ কমান"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={currentVal}
                                    onChange={(e) =>
                                      handleUpdateColorVariantQty(colorName, e.target.value)
                                    }
                                    placeholder="0"
                                    className="w-14 px-1.5 py-1 bg-white border border-purple-300 rounded-lg text-center text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-purple-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateColorVariantQty(colorName, String(numVal + 1))
                                    }
                                    className="w-6 h-6 rounded-lg bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="১ বাড়ান"
                                  >
                                    +
                                  </button>
                                  <span className="text-[10px] text-slate-500 w-7 text-center">
                                    {formatUnit(formUnit, language)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = formColors.filter((c) => c !== colorName);
                                      const nextQtys = { ...formColorQtys };
                                      delete nextQtys[colorName];
                                      setFormColors(next);
                                      setFormColor(next.join(', '));
                                      setFormColorQtys(nextQtys);
                                      const remainingSum = next.reduce((acc, c) => {
                                        const v = parseFloat(nextQtys[c] || '');
                                        return !isNaN(v) && v >= 0 ? acc + v : acc;
                                      }, 0);
                                      const anyRemaining = next.some(
                                        (c) => nextQtys[c] !== undefined && nextQtys[c].trim() !== ''
                                      );
                                      if (anyRemaining) {
                                        setFormQty(String(Math.round(remainingSum * 100) / 100));
                                      }
                                    }}
                                    className="text-purple-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg w-6 h-6 flex items-center justify-center text-xs cursor-pointer"
                                    title="বাদ দিন"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <p className="text-[10px] text-purple-700 leading-snug pt-0.5">
                          {language === 'bn'
                            ? '💡 যেমন: কালো = 2, লাল = 3, নীল = 1 লিখলে মোট স্টক স্বয়ংক্রিয়ভাবে 6 পিস হয়ে যাবে এবং বিক্রির সময় কালার অনুযায়ী আলাদা স্টক কমবে।'
                            : '💡 Tip: Enter qty per color (e.g. Black=2, Red=3, Blue=1). Total stock updates automatically and deducts per color on each sale.'}
                        </p>
                      </div>
                    )}

                    {/* Quick Palette Pills (Click to toggle/add multiple) */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {language === 'bn'
                          ? 'ক্লিক করে কালার সিলেক্ট করুন (একাধিক সিলেক্ট করা যাবে):'
                          : 'Click to select colors (multiple allowed):'}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {COMMON_COLORS.map((col) => {
                          const isSelected = formColors.includes(col.name);
                          return (
                            <button
                              key={col.name}
                              type="button"
                              onClick={() => {
                                const next = isSelected
                                  ? formColors.filter((c) => c !== col.name)
                                  : [...formColors, col.name];
                                setFormColors(next);
                                setFormColor(next.join(', '));
                              }}
                              className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                                isSelected
                                  ? 'ring-2 ring-purple-600 bg-purple-600 text-white font-bold shadow-xs'
                                  : 'bg-white hover:bg-purple-50 text-slate-700 border border-slate-200'
                              }`}
                            >
                              <span
                                className={`w-3 h-3 rounded-full ${col.bg} ${
                                  isSelected ? 'ring-1 ring-white' : ''
                                }`}
                              />
                              <span>{col.name}</span>
                              {isSelected ? (
                                <Check className="w-3 h-3 text-white" />
                              ) : (
                                <span className="text-[10px] text-slate-400">+</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom Color Input */}
                    <div className="pt-1">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {language === 'bn' ? 'অথবা কাস্টম কালারের নাম লিখে যোগ করুন:' : 'Or type custom color and add:'}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customColorInput}
                          onChange={(e) => setCustomColorInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const val = customColorInput.trim();
                              if (val && !formColors.includes(val)) {
                                const next = [...formColors, val];
                                setFormColors(next);
                                setFormColor(next.join(', '));
                                setCustomColorInput('');
                              }
                            }
                          }}
                          placeholder={
                            language === 'bn'
                              ? 'যেমন: নেভি ব্লু, মেটালিক গোল্ড ইত্যাদি'
                              : 'e.g. Navy Blue, Metallic Gold'
                          }
                          className="flex-1 px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = customColorInput.trim();
                            if (val && !formColors.includes(val)) {
                              const next = [...formColors, val];
                              setFormColors(next);
                              setFormColor(next.join(', '));
                              setCustomColorInput('');
                            }
                          }}
                          disabled={!customColorInput.trim()}
                          className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl transition disabled:opacity-40"
                        >
                          + {language === 'bn' ? 'যোগ করুন' : 'Add'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Live Profit Preview Box */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>{language === 'bn' ? 'মূল ক্রয়মূল্য:' : 'Base Buy Price:'}</span>
                  <span className="font-medium">{formatCurrency(buyNum, language)}</span>
                </div>
                {packNum > 0 && (
                  <div className="flex items-center justify-between text-amber-700 font-medium">
                    <span>{language === 'bn' ? '+ প্যাকেজিং খরচ:' : '+ Packaging Cost:'}</span>
                    <span>{formatCurrency(packNum, language)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-slate-800 font-semibold border-t border-slate-200/80 pt-1">
                  <span>{language === 'bn' ? 'মোট কার্যকরী খরচ:' : 'Total Cost:'}</span>
                  <span>{formatCurrency(totalCost, language)}</span>
                </div>
                <div className="flex items-center justify-between text-slate-800 font-semibold">
                  <span>{language === 'bn' ? 'বিক্রয় মূল্য:' : 'Sell Price:'}</span>
                  <span>{formatCurrency(sellNum, language)}</span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                  <span className="font-bold text-slate-900">
                    {language === 'bn' ? 'প্রতি ইউনিটে নিট লাভ:' : 'Net Profit / Unit:'}
                  </span>
                  <span
                    className={`font-black text-sm ${
                      currentUnitProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(currentUnitProfit, language)}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2 pt-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 py-2.5 px-4 border border-slate-300 text-slate-700 rounded-xl font-semibold text-xs hover:bg-slate-50 transition"
                >
                  {language === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs shadow flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                >
                  {submitting ? (
                    <span className="inline-block animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>
                        {editingProduct
                          ? (language === 'bn' ? 'আপডেট করুন' : 'Update')
                          : (language === 'bn' ? 'যোগ করুন' : 'Save Product')}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCSVModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">
                    {language === 'bn' ? 'Excel / XML / CSV ইমপোর্ট' : 'Import Excel / XML / CSV'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {language === 'bn'
                      ? 'Excel (.xml / .xls) বা CSV থেকে একসাথে পণ্য আপলোড'
                      : 'Upload products from Excel (.xml / .xls) or CSV'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCSVModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto pr-1 flex-1 text-xs">
              <div className="p-3.5 bg-indigo-50/90 border border-indigo-200/80 rounded-2xl space-y-2.5">
                <div className="text-[11px] text-indigo-950 space-y-1 leading-relaxed">
                  <div className="font-bold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>
                      {language === 'bn'
                        ? 'একাধিক কালার ও কোয়ান্টিটিসহ Excel টেম্পলেট গাইড:'
                        : 'Excel Template Guide (Multi-Color & Quantity):'}
                    </span>
                  </div>
                  <p className="text-indigo-900">
                    <strong>{language === 'bn' ? 'পদ্ধতি ১ (এক সারিতে):' : 'Option 1 (One row):'}</strong>{' '}
                    <code className="bg-white px-1.5 py-0.5 rounded border border-indigo-200 font-mono text-[10px]">
                      colorVariants
                    </code>{' '}
                    {language === 'bn'
                      ? 'কলামে লিখুন:'
                      : 'column:'}{' '}
                    <code className="bg-white px-1.5 py-0.5 rounded border border-indigo-200 text-[10px]">
                      কালো:2, লাল:3, নীল:1
                    </code>{' '}
                    {language === 'bn' ? '(মোট স্টক অটো 6 হয়ে যাবে)' : '(auto-totals to 6)'}
                  </p>
                  <p className="text-indigo-900">
                    <strong>{language === 'bn' ? 'পদ্ধতি ২ (আলাদা সারিতে):' : 'Option 2 (Separate rows):'}</strong>{' '}
                    {language === 'bn'
                      ? 'একই পণ্যের নাম দিয়ে আলাদা সারিতে color ও qty লিখুন (যেমন: লেডিস ব্যাগ | 2 | কালো, লেডিস ব্যাগ | 3 | লাল) — অ্যাপ অটো মার্জ করে ১টি প্রোডাক্টে রাখবে! (একই নামে আলাদা দাম হলে আলাদা প্রোডাক্ট হিসেবে সংরক্ষিত হবে।)'
                      : 'Repeat the same product name with each color & qty per row — auto-merged into one product! (Different price tiers stay separate automatically.)'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={downloadProductExcelTemplate}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'Excel টেম্পলেট (.xls)' : 'Excel Template (.xls)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadProductCSVTemplate}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{language === 'bn' ? 'CSV টেম্পলেট (.csv)' : 'CSV Template (.csv)'}</span>
                  </button>
                </div>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const file = e.dataTransfer.files?.[0];
                  if (file) processCSVFile(file);
                }}
                className="p-6 border-2 border-dashed border-blue-300 hover:border-blue-500 bg-blue-50/50 hover:bg-blue-50 rounded-2xl text-center cursor-pointer transition"
              >
                <Upload className="w-8 h-8 text-blue-500 mx-auto mb-2" />
                <p className="font-bold text-slate-800">
                  {language === 'bn'
                    ? 'ফাইল সিলেক্ট করুন বা এখানে ড্র্যাগ করুন'
                    : 'Select or drag your file here'}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {language === 'bn'
                    ? 'সরাসরি Excel XML (.xml / .xls) অথবা CSV (.csv) ফাইল আপলোড করুন'
                    : 'Upload Excel XML (.xml / .xls) or CSV (.csv) directly'}
                </p>
                {csvFileName && (
                  <div className="mt-2 text-xs font-semibold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full inline-block">
                    ✓ {csvFileName}
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xml,.xls,text/csv,text/xml,application/xml,application/vnd.ms-excel"
                  onChange={handleCSVFileChange}
                  className="hidden"
                />
              </div>

              {csvErrors.length > 0 && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1 text-rose-700 text-xs">
                  <div className="font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />{' '}
                    {language === 'bn' ? 'ফাইলে ত্রুটি পাওয়া গেছে:' : 'Errors found in file:'}
                  </div>
                  {csvErrors.map((err, idx) => (
                    <p key={idx}>• {err}</p>
                  ))}
                </div>
              )}

              {csvPreview.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-800 mb-2 tabular-nums">
                    {language === 'bn'
                      ? `প্রিভিউ (${toBengaliNumber(csvPreview.length)} টি পণ্য • মোট স্টক ${toBengaliNumber(
                          Math.round(csvPreview.reduce((s, r) => s + (Number(r.qty) || 0), 0) * 100) / 100
                        )})`
                      : `Preview (${csvPreview.length} products • Total Stock ${
                          Math.round(csvPreview.reduce((s, r) => s + (Number(r.qty) || 0), 0) * 100) / 100
                        })`}
                  </h4>
                  <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                        <tr>
                          <th className="py-2 px-2.5">{language === 'bn' ? 'পণ্য ও কালার' : 'Product & Colors'}</th>
                          <th className="py-2 px-2 text-center">{language === 'bn' ? 'মোট স্টক' : 'Stock'}</th>
                          <th className="py-2 px-2 text-right">{language === 'bn' ? 'ক্রয়' : 'Buy Price'}</th>
                          <th className="py-2 px-2 text-right">{language === 'bn' ? 'বিক্রয়' : 'Sell Price'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {csvPreview.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-2.5">
                              <div className="font-semibold text-slate-900">{row.name}</div>
                              {row.colorVariants && row.colorVariants.length > 0 ? (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {row.colorVariants.map((v) => (
                                    <span
                                      key={v.color}
                                      className="text-[9px] px-1.5 py-0.2 rounded bg-purple-50 text-purple-800 border border-purple-200 font-semibold tabular-nums"
                                    >
                                      {v.color}: {formatNumber(Number(v.qty) || 0, language)}
                                    </span>
                                  ))}
                                </div>
                              ) : row.color ? (
                                <div className="text-[10px] text-purple-700 mt-0.5">
                                  {row.color}
                                </div>
                              ) : null}
                            </td>
                            <td className="py-1.5 px-2 text-center font-bold tabular-nums whitespace-nowrap">
                              {formatNumber(row.qty, language)} {formatUnit(row.unit, language)}
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                              {formatCurrency(row.buyPrice, language)}
                            </td>
                            <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                              {formatCurrency(row.sellPrice, language)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCSVModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold text-xs hover:bg-slate-50"
              >
                {language === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={csvPreview.length === 0 || importingCSV}
                onClick={handleConfirmCSVImport}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow disabled:opacity-50 flex items-center gap-1.5"
              >
                {importingCSV
                  ? (language === 'bn' ? 'আপলোড হচ্ছে...' : 'Importing...')
                  : (language === 'bn' ? 'সব পণ্য ইমপোর্ট করুন' : 'Import All Products')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Restock Modal (পণ্য রিস্টক করুন) */}
      {restockingProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-2xl">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {language === 'bn' ? 'পণ্য রিস্টক করুন' : 'Restock Product'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {restockingProduct.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestockingProduct(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/70 text-xs flex items-center justify-between">
              <div>
                <span className="text-slate-400 block text-[10px]">{language === 'bn' ? 'বর্তমান মজুদ' : 'Current Stock'}</span>
                <span className="font-bold text-rose-600">
                  {formatQty(restockingProduct.qty, restockingProduct.unit, language)}
                </span>
              </div>
              {restockingProduct.category && (
                <div className="text-right">
                  <span className="text-slate-400 block text-[10px]">{language === 'bn' ? 'ক্যাটাগরি' : 'Category'}</span>
                  <span className="font-semibold text-slate-700">{restockingProduct.category}</span>
                </div>
              )}
            </div>

            <form onSubmit={handleConfirmRestock} className="space-y-3.5">
              {(() => {
                const restockVariants = getProductColorVariants(restockingProduct);
                if (restockVariants.length > 0) {
                  const sumAdded = restockVariants.reduce((sum, v) => {
                    const n = parseFloat(restockColorAdds[v.color] || '');
                    return !isNaN(n) && n > 0 ? sum + n : sum;
                  }, 0);
                  return (
                    <div className="p-2.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-purple-900">
                        <span className="flex items-center gap-1">
                          <Palette className="w-3.5 h-3.5 text-purple-600" />
                          {language === 'bn' ? 'কালার অনুযায়ী রিস্টক সংখ্যা যোগ করুন:' : 'Add Stock per Color:'}
                        </span>
                        <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-purple-200 tabular-nums">
                          +{formatNumber(sumAdded, language)} {restockingProduct.unit}
                        </span>
                      </div>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {restockVariants.map((v) => (
                          <div
                            key={v.color}
                            className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-purple-100 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-800">{v.color}</span>
                              <span className="text-[10px] text-slate-500 ml-1.5 tabular-nums">
                                ({language === 'bn' ? 'মজুদ' : 'Now'}: {formatNumber(Number(v.qty) || 0, language)})
                              </span>
                            </div>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={restockColorAdds[v.color] ?? ''}
                              onChange={(e) => {
                                const next = { ...restockColorAdds, [v.color]: e.target.value };
                                setRestockColorAdds(next);
                                const nextSum = restockVariants.reduce((acc, item) => {
                                  const n = parseFloat(next[item.color] || '');
                                  return !isNaN(n) && n > 0 ? acc + n : acc;
                                }, 0);
                                setRestockQty(nextSum > 0 ? String(Math.round(nextSum * 100) / 100) : '');
                              }}
                              placeholder="+0"
                              className="w-16 px-2 py-1 border border-emerald-300 rounded-lg text-center font-bold text-emerald-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        ))}
                      </div>
                      {sumAdded > 0 && (
                        <p className="text-[11px] text-emerald-700 font-semibold">
                          {language === 'bn'
                            ? `নতুন মোট মজুদ হবে: ${toBengaliNumber((Number(restockingProduct.qty) || 0) + sumAdded)} ${restockingProduct.unit}`
                            : `New total will be: ${(Number(restockingProduct.qty) || 0) + sumAdded} ${restockingProduct.unit}`}
                        </p>
                      )}
                    </div>
                  );
                }

                return (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {language === 'bn' ? 'নতুন যোগ করা পরিমাণ' : 'Added Quantity'} ({restockingProduct.unit}) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        autoFocus
                        value={restockQty}
                        onChange={(e) => setRestockQty(e.target.value)}
                        placeholder={`যেমন: ১০ ${restockingProduct.unit}`}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                      />
                      <span className="absolute right-3.5 top-2.5 text-xs font-bold text-slate-400">
                        {restockingProduct.unit}
                      </span>
                    </div>
                    {restockQty && !isNaN(parseFloat(restockQty)) && (
                      <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                        {language === 'bn'
                          ? `নতুন মোট মজুদ হবে: ${toBengaliNumber((Number(restockingProduct.qty) || 0) + parseFloat(restockQty))} ${restockingProduct.unit}`
                          : `New total will be: ${(Number(restockingProduct.qty) || 0) + parseFloat(restockQty)} ${restockingProduct.unit}`}
                      </p>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-2.5">
                {!isViewer && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {language === 'bn' ? 'ক্রয় মূল্য (৳)' : 'Buy Price (৳)'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={restockBuyPrice}
                      onChange={(e) => setRestockBuyPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                <div className={isViewer ? 'col-span-2' : ''}>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {language === 'bn' ? 'বিক্রয় মূল্য (৳)' : 'Sell Price (৳)'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={restockSellPrice}
                    onChange={(e) => setRestockSellPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRestockingProduct(null)}
                  className="w-1/3 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
                >
                  {language === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submittingRestock}
                  className="w-2/3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold shadow-md shadow-emerald-500/20 transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {submittingRestock ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{language === 'bn' ? 'স্টক যুক্ত করুন' : 'Confirm Restock'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Image Zoom Lightbox */}
      {previewImageProduct && (
        <div
          onClick={() => setPreviewImageProduct(null)}
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 cursor-default"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-bold text-slate-800 text-sm truncate">
                {previewImageProduct.name}
              </h4>
              <button
                type="button"
                onClick={() => setPreviewImageProduct(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center">
              <img
                src={previewImageProduct.imageUrl}
                alt={previewImageProduct.name}
                className="max-h-72 w-auto rounded-xl object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* Barcode Scanner Modal (Search or Product Form) */}
      <BarcodeScannerModal
        isOpen={scannerMode !== 'none'}
        onClose={() => setScannerMode('none')}
        language={language}
        title={
          scannerMode === 'form'
            ? language === 'bn'
              ? 'প্রোডাক্টের বারকোড স্ক্যান'
              : 'Scan Product Barcode'
            : language === 'bn'
            ? 'স্টকে পণ্য খুঁজুন (স্ক্যান)'
            : 'Scan to Find in Stock'
        }
        onScan={(code) => {
          if (scannerMode === 'form') {
            setFormBarcode(code);
            showToast(
              language === 'bn' ? `বারকোড পাওয়া গেছে: ${code}` : `Scanned: ${code}`,
              'success'
            );
          } else {
            setStockFilter('all');
            setSelectedCategory('all');
            setSelectedSubCategory('all');
            setSearchTerm(code);
            const matched = products.find(
              (p) => normalizeBarcode(p.barcode).toLowerCase() === code.toLowerCase()
            );
            if (matched) {
              showToast(`"${matched.name}" পাওয়া গেছে!`, 'success');
            } else {
              showToast(
                language === 'bn'
                  ? `বারকোড "${code}" দিয়ে কোনো পণ্য পাওয়া যায়নি`
                  : `No product matched "${code}"`,
                'warning'
              );
            }
          }
        }}
      />

      {/* Barcode Sticker / Label Print Modal */}
      <BarcodeLabelModal
        product={labelModalProduct}
        shopName={currentShop?.name}
        existingBarcodes={existingBarcodes}
        canManage={canManage}
        language={language}
        onClose={() => setLabelModalProduct(null)}
        onSaveBarcode={async (prod, newBarcode) => {
          if (!targetId) return;
          await saveProduct(targetId, {
            ...prod,
            barcode: newBarcode,
          });
          setLabelModalProduct((prev) =>
            prev && prev.id === prod.id ? { ...prev, barcode: newBarcode } : prev
          );
          showToast(
            language === 'bn' ? 'বারকোড প্রোডাক্টে সেভ হয়েছে!' : 'Barcode saved!',
            'success'
          );
        }}
      />
    </div>
  );
};
