/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Upload,
    Download,
    Boxes,
    Tag,
    Award,
    Layers,
    Loader2,
    CheckCircle2,
    AlertTriangle,
    Info,
    FileSpreadsheet,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import BulkUploadProgress from '../../Shared/ui/BulkUploadProgress';
import {
    downloadCsv,
    parseCsv,
    parseCsvStatus,
    runCatalogBulkUpload,
} from '../../Shared/utils/csv';

const PRODUCT_STANDARD_HEADERS = [
    'Product ID',
    'Name',
    'SKU',
    'Product Type',
    'Product Type ID',
    'Category',
    'Category ID',
    'Sub Category',
    'Sub Category ID',
    'Brand',
    'Brand ID',
    'Product Category',
    'Description',
    'Shelf Life',
    'Storage Instructions',
    'Ingredients',
    'Status',
    'Tax Applicable',
    'Tax %',
    'Visible',
    'Code Letters',
    'Code Number',
    'HSN Code',
    'Quantity',
    'Unit',
    'Stock',
    'Distributor Price (€)',
    'MRP (€)',
    'Offer Price (€)',
];

const STANDARD_HEADER_SET = new Set([
    'product id', 'productid',
    'name', 'product name', 'productname',
    'sku', 'productsku',
    'product type', 'producttype',
    'product type id', 'producttypeid',
    'category',
    'category id', 'categoryid',
    'sub category', 'subcategory',
    'sub category id', 'subcategoryid',
    'brand',
    'brand id', 'brandid',
    'product category', 'productcategory',
    'description',
    'shelf life', 'shelflife',
    'storage instructions', 'storageinstructions',
    'ingredients',
    'status', 'isactive',
    'tax applicable', 'taxapplicable',
    'tax %', 'taxpercentage',
    'visible', 'productvisible',
    'code letters', 'codeletters',
    'code number', 'codenumber',
    'hsn code', 'hsncode',
    'quantity',
    'unit',
    'stock',
    'distributor price (€)', 'distributor price', 'distributorprice',
    'mrp (€)', 'mrp',
    'offer price (€)', 'offer price', 'offerprice',
    'failure reason',
]);

const TABS = [
    { id: 'products', label: 'Products', icon: Boxes },
    { id: 'categories', label: 'Categories & Subcategories', icon: Tag },
    { id: 'brands', label: 'Brands', icon: Award },
    { id: 'productTypes', label: 'Product Types', icon: Layers },
];

const TAB_GUIDES = {
    products: {
        rules: [
            'Upload a UTF-8 .csv file. Download the Template or Sample CSV first to keep exact column headers.',
            'Bulk upload creates new products only. Existing Product IDs are skipped and exported in failed-products.csv.',
            'If Product Type ID, Category ID, Sub Category ID, or Brand ID is left blank, the system matches by name or automatically creates a new catalog entry.',
            'Offer Price (€) and every Scheme offer price must be less than or equal to MRP (€).',
        ],
        fields: [
            { header: 'Name', requirement: 'Required', rule: 'Product display name', example: 'Basmati Rice 5kg' },
            { header: 'SKU', requirement: 'Required', rule: 'Whole number (integer)', example: '10045' },
            { header: 'Product Type / Product Type ID', requirement: 'Required', rule: 'Existing ID or name (auto-created if new)', example: 'Grocery' },
            { header: 'Category / Category ID', requirement: 'Required', rule: 'Existing ID or name (auto-created if new)', example: 'Rice & Grains' },
            { header: 'Sub Category / Sub Category ID', requirement: 'Required', rule: 'Existing ID or name under the Category (auto-created if new)', example: 'Basmati Rice' },
            { header: 'Brand / Brand ID', requirement: 'Required', rule: 'Existing ID or name (auto-created if new)', example: 'India Gate' },
            { header: 'Code Letters & Code Number (or Product ID)', requirement: 'Required', rule: 'Unique product code (e.g. MB + 101 or MB101)', example: 'MB, 101' },
            { header: 'Quantity & Unit', requirement: 'Required', rule: 'Quantity > 0 and unit label', example: '5, kg' },
            { header: 'Stock', requirement: 'Required', rule: 'Available stock (>= 0)', example: '50' },
            { header: 'MRP (€)', requirement: 'Required', rule: 'Maximum retail price (>= 0)', example: '14.99' },
            { header: 'Offer Price (€)', requirement: 'Required', rule: 'Selling price (>= 0 and <= MRP)', example: '12.99' },
            { header: 'Distributor Price (€)', requirement: 'Required', rule: 'Purchase cost >= 0 (creates initial FIFO batch when Stock > 0)', example: '9.50' },
            { header: 'Product Category', requirement: 'Required', rule: 'Comma-separated delivery_settings doc IDs (at least 1 required)', example: 'Normal, Courier' },
            { header: 'Tax Applicable & Tax %', requirement: 'Conditional', rule: 'True/False. If True, Tax % is required (> 0 and <= 100)', example: 'True, 7' },
            { header: 'Status & Visible', requirement: 'Optional', rule: 'Active/Inactive (default Active) & Visible/Hidden (default Visible)', example: 'Active, Visible' },
            { header: 'Description, Shelf Life, Storage Instructions, Ingredients, HSN Code', requirement: 'Optional', rule: 'Additional product metadata text', example: 'Aged basmati rice' },
        ],
        sampleRow: [
            'MB101', 'Basmati Rice 5kg', '10045', 'Grocery', '', 'Rice & Grains', '', 'Basmati Rice', '',
            'India Gate', '', 'Normal, Courier', 'Premium aged basmati rice', '12 months',
            'Store in a cool dry place', '100% Basmati Rice', 'Active', 'True', '7', 'Visible',
            'MB', '101', '100630', '5', 'kg', '50', '9.50', '14.99', '12.99',
        ],
    },
    categories: {
        rules: [
            'Upload a UTF-8 .csv file with Category Name (1–150 characters).',
            'To add multiple subcategories under the same category, repeat the Category Name across rows with different Subcategory Names.',
            'Existing category or category + subcategory pairs are skipped and exported in failed-categories.csv.',
        ],
        fields: [
            { header: 'Category Name', requirement: 'Required', rule: '1–150 characters', example: 'Spices & Masalas' },
            { header: 'Subcategory Name', requirement: 'Optional', rule: '1–150 characters, linked to Category Name', example: 'Whole Spices' },
            { header: 'Image', requirement: 'Optional', rule: 'Public image URL (leave blank if none)', example: 'https://...' },
            { header: 'Status', requirement: 'Optional', rule: 'Active or Inactive (defaults to Active)', example: 'Active' },
            { header: 'Order', requirement: 'Optional', rule: 'Integer >= 0 (defaults to server count + 1)', example: '1' },
        ],
        sampleRow: ['Spices & Masalas', 'Whole Spices', '', 'Active', ''],
    },
    brands: {
        rules: [
            'Upload a UTF-8 .csv file with unique Brand Names (1–150 characters).',
            'Existing brand names (case-insensitive) are skipped and exported in failed-brands.csv.',
        ],
        fields: [
            { header: 'Brand Name', requirement: 'Required', rule: 'Unique name, 1–150 characters', example: 'Eastern' },
            { header: 'Image', requirement: 'Optional', rule: 'Public image URL (leave blank if none)', example: 'https://...' },
            { header: 'Status', requirement: 'Optional', rule: 'Active or Inactive (defaults to Active)', example: 'Active' },
            { header: 'Order', requirement: 'Optional', rule: 'Integer >= 0 (defaults to server count + 1)', example: '1' },
        ],
        sampleRow: ['Eastern', '', 'Active', ''],
    },
    productTypes: {
        rules: [
            'Upload a UTF-8 .csv file with unique Product Type Names (1–150 characters).',
            'Existing product type names (case-insensitive) are skipped and exported in failed-product-types.csv.',
        ],
        fields: [
            { header: 'Product Type Name', requirement: 'Required', rule: 'Unique name, 1–150 characters', example: 'Frozen Foods' },
            { header: 'Status', requirement: 'Optional', rule: 'Active or Inactive (defaults to Active)', example: 'Active' },
            { header: 'Order', requirement: 'Optional', rule: 'Integer >= 0 (defaults to server count + 1)', example: '1' },
        ],
        sampleRow: ['Frozen Foods', 'Active', ''],
    },
};

const REQUIREMENT_BADGE_CLASS = {
    Required: 'bg-rose-50 text-rose-700 border-rose-200',
    Conditional: 'bg-amber-50 text-amber-700 border-amber-200',
    Optional: 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function BulkUpload() {
    const { showToast } = useToast();
    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const manageProductCallable = useMemo(() => httpsCallable(functions, 'manageProduct'), [functions]);
    const manageCategoryCallable = useMemo(() => httpsCallable(functions, 'manageCategory'), [functions]);
    const manageBrandCallable = useMemo(() => httpsCallable(functions, 'manageBrand'), [functions]);
    const manageProductTypeCallable = useMemo(() => httpsCallable(functions, 'manageProductType'), [functions]);
    const manageSchemeCallable = useMemo(() => httpsCallable(functions, 'manageScheme'), [functions]);

    const [activeTab, setActiveTab] = useState('products');
    const [schemes, setSchemes] = useState([]);
    const [deliverySettings, setDeliverySettings] = useState([]);
    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(null);
    const [lastResult, setLastResult] = useState(null);
    const fileInputRef = useRef(null);

    useEffect(() => {
        let active = true;
        const loadSchemes = async () => {
            try {
                const response = await manageSchemeCallable({ action: 'list' });
                if (response.data?.success && active) {
                    const sorted = [...(response.data.data || [])].sort(
                        (a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER)
                    );
                    setSchemes(sorted);
                }
            } catch (error) {
                console.error('Failed to load schemes:', error);
            }
        };
        const loadDeliverySettings = async () => {
            try {
                const snapshot = await getDocs(query(collection(db, 'delivery_settings'), limit(50)));
                if (active) {
                    setDeliverySettings(snapshot.docs.map((docSnap) => docSnap.id));
                }
            } catch (error) {
                console.error('Failed to load delivery_settings:', error);
            }
        };
        loadSchemes();
        loadDeliverySettings();
        return () => {
            active = false;
        };
    }, [manageSchemeCallable]);

    const handleDownloadTemplate = (withSample = false) => {
        if (activeTab === 'products') {
            const schemeNames = schemes.map((s) => s.schemeName).filter(Boolean);
            const sampleRow = withSample
                ? [...TAB_GUIDES.products.sampleRow, ...schemeNames.map(() => '11.99')]
                : null;
            downloadCsv({
                filename: withSample ? 'products-sample.csv' : 'products-template.csv',
                headers: [...PRODUCT_STANDARD_HEADERS, ...schemeNames],
                rows: sampleRow ? [sampleRow] : [],
            });
            showToast(withSample ? 'Downloaded products sample CSV.' : 'Downloaded products CSV template.', 'success');
            return;
        }
        if (activeTab === 'categories') {
            downloadCsv({
                filename: withSample ? 'categories-sample.csv' : 'categories-template.csv',
                headers: ['Category Name', 'Subcategory Name', 'Image', 'Status', 'Order'],
                rows: withSample ? [TAB_GUIDES.categories.sampleRow] : [],
            });
            showToast(withSample ? 'Downloaded categories sample CSV.' : 'Downloaded categories CSV template.', 'success');
            return;
        }
        if (activeTab === 'brands') {
            downloadCsv({
                filename: withSample ? 'brands-sample.csv' : 'brands-template.csv',
                headers: ['Brand Name', 'Image', 'Status', 'Order'],
                rows: withSample ? [TAB_GUIDES.brands.sampleRow] : [],
            });
            showToast(withSample ? 'Downloaded brands sample CSV.' : 'Downloaded brands CSV template.', 'success');
            return;
        }
        downloadCsv({
            filename: withSample ? 'product-types-sample.csv' : 'product-types-template.csv',
            headers: ['Product Type Name', 'Status', 'Order'],
            rows: withSample ? [TAB_GUIDES.productTypes.sampleRow] : [],
        });
        showToast(withSample ? 'Downloaded product types sample CSV.' : 'Downloaded product types CSV template.', 'success');
    };

    const uploadProductsCsv = async (file) => {
        setProgress({
            label: 'Uploading Products',
            fileName: file.name,
            percent: 10,
            processed: 0,
            total: 0,
            inserted: 0,
            failed: 0,
            stage: 'Parsing CSV file...',
        });

        const text = await file.text();
        const { headers, rows } = parseCsv(text);
        if (headers.length === 0 || rows.length === 0) {
            throw new Error('The uploaded file is empty or missing product rows.');
        }

        const headerIndexMap = new Map(
            headers.map((header, idx) => [header.trim().toLowerCase(), idx])
        );
        const schemeHeaders = headers
            .map((header) => header.trim())
            .filter((header) => header && !STANDARD_HEADER_SET.has(header.toLowerCase()));

        const getCell = (row, ...names) => {
            for (const name of names) {
                const idx = headerIndexMap.get(name.toLowerCase());
                if (idx !== undefined) {
                    return String(row[idx] ?? '').trim();
                }
            }
            return '';
        };

        const mappedProducts = rows.map((row) => {
            const rawProductId = getCell(row, 'Product ID', 'productId');
            let codeLetters = getCell(row, 'Code Letters', 'codeLetters').toUpperCase();
            let rawCodeNumber = getCell(row, 'Code Number', 'codeNumber');
            if ((!codeLetters || rawCodeNumber === '') && rawProductId) {
                const match = rawProductId.match(/^([A-Za-z]+)(\d+)$/);
                if (match) {
                    if (!codeLetters) codeLetters = match[1].toUpperCase();
                    if (rawCodeNumber === '') rawCodeNumber = match[2];
                }
            }

            const statusText = getCell(row, 'Status', 'isActive').toLowerCase();
            const isActive = statusText === ''
                ? true
                : !['inactive', 'false', '0', 'no'].includes(statusText);

            const taxText = getCell(row, 'Tax Applicable', 'taxApplicable').toLowerCase();
            const taxApplicable = ['true', 'yes', '1', 'active'].includes(taxText);
            const rawTaxPct = getCell(row, 'Tax %', 'taxPercentage');
            const taxPercentage = taxApplicable && rawTaxPct !== '' ? Number(rawTaxPct) : null;

            const visibleText = getCell(row, 'Visible', 'productVisible').toLowerCase();
            const productVisible = visibleText === ''
                ? true
                : !['hidden', 'false', '0', 'no'].includes(visibleText);

            const productCategoryRaw = getCell(row, 'Product Category', 'productCategory');
            const productCategory = productCategoryRaw
                ? productCategoryRaw.split(',').map((item) => item.trim()).filter(Boolean)
                : [];

            const rawSku = getCell(row, 'SKU', 'productSKU');
            const rawQuantity = getCell(row, 'Quantity', 'quantity');
            const rawStock = getCell(row, 'Stock', 'stock');
            const rawDistPrice = getCell(row, 'Distributor Price (€)', 'Distributor Price', 'distributorPrice');
            const rawMrp = getCell(row, 'MRP (€)', 'MRP', 'mrp');
            const rawOfferPrice = getCell(row, 'Offer Price (€)', 'Offer Price', 'offerPrice');
            const schemeEntries = [];
            for (const schemeHeader of schemeHeaders) {
                const rawSchemePrice = getCell(row, schemeHeader);
                if (rawSchemePrice === '') continue;
                schemeEntries.push({
                    schemeName: schemeHeader,
                    offerPrice: rawSchemePrice,
                });
            }

            return {
                productName: getCell(row, 'Name', 'Product Name', 'productName'),
                productSKU: rawSku !== '' ? Number(rawSku) : undefined,
                productType: getCell(row, 'Product Type', 'productType'),
                productTypeId: getCell(row, 'Product Type ID', 'productTypeId'),
                category: getCell(row, 'Category', 'category'),
                categoryId: getCell(row, 'Category ID', 'categoryId'),
                subCategory: getCell(row, 'Sub Category', 'subCategory'),
                subCategoryId: getCell(row, 'Sub Category ID', 'subCategoryId'),
                brand: getCell(row, 'Brand', 'brand'),
                brandId: getCell(row, 'Brand ID', 'brandId'),
                productCategory,
                details: {
                    description: getCell(row, 'Description', 'description'),
                    shelfLife: getCell(row, 'Shelf Life', 'shelfLife'),
                    storageInstructions: getCell(row, 'Storage Instructions', 'storageInstructions'),
                    ingredients: getCell(row, 'Ingredients', 'ingredients'),
                },
                isActive,
                taxApplicable,
                taxPercentage,
                productVisible,
                codeLetters,
                codeNumber: rawCodeNumber !== '' ? Number(rawCodeNumber) : undefined,
                hsnCode: getCell(row, 'HSN Code', 'hsnCode'),
                quantity: rawQuantity !== '' ? Number(rawQuantity) : undefined,
                unit: getCell(row, 'Unit', 'unit'),
                stock: rawStock !== '' ? Number(rawStock) : 0,
                mrp: rawMrp !== '' ? Number(rawMrp) : undefined,
                offerPrice: rawOfferPrice !== '' ? Number(rawOfferPrice) : undefined,
                ...(rawDistPrice !== '' ? { distributorPrice: Number(rawDistPrice) } : {}),
                ...(schemeEntries.length > 0 ? { schemeEntries } : {}),
                thumbnail: '',
                images: [],
                relatedProduct: [],
            };
        });

        const totalProducts = mappedProducts.length;
        const chunkSize = 100;
        let insertedCount = 0;
        const failedProducts = [];

        setProgress({
            label: 'Uploading Products',
            fileName: file.name,
            percent: 20,
            processed: 0,
            total: totalProducts,
            inserted: 0,
            failed: 0,
            stage: `Uploading ${totalProducts} product(s)...`,
        });

        for (let start = 0; start < totalProducts; start += chunkSize) {
            const chunk = mappedProducts.slice(start, start + chunkSize);
            const response = await manageProductCallable({
                action: 'bulkUpload',
                fields: { products: chunk },
            });

            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Bulk upload failed.');
            }

            insertedCount += Number(response.data.insertedCount || 0);
            const chunkFailed = Array.isArray(response.data.failedProducts)
                ? response.data.failedProducts
                : [];
            chunkFailed.forEach((item) => {
                failedProducts.push({
                    ...item,
                    rowIndex: start + Number(item.rowIndex || 0),
                });
            });

            const processed = Math.min(start + chunk.length, totalProducts);
            const percent = 20 + Math.round((processed / totalProducts) * 75);
            setProgress({
                label: 'Uploading Products',
                fileName: file.name,
                percent,
                processed,
                total: totalProducts,
                inserted: insertedCount,
                failed: failedProducts.length,
                stage:
                    processed < totalProducts
                        ? `Uploaded ${processed} of ${totalProducts} product(s)...`
                        : 'Finalizing...',
            });
        }

        setProgress({
            label: 'Uploading Products',
            fileName: file.name,
            percent: 100,
            processed: totalProducts,
            total: totalProducts,
            inserted: insertedCount,
            failed: failedProducts.length,
            stage: 'Upload complete',
        });

        if (failedProducts.length > 0) {
            downloadCsv({
                filename: 'failed-products.csv',
                headers: [...headers, 'Failure Reason'],
                rows: failedProducts.map(({ rowIndex, reason }) => [
                    ...(rows[rowIndex] || []),
                    reason || 'Failed to store product',
                ]),
            });
        }

        return {
            tab: 'products',
            insertedCount,
            failedCount: failedProducts.length,
            summary: `Uploaded ${insertedCount} product(s). ${failedProducts.length} failed.`,
            failedFilename: failedProducts.length > 0 ? 'failed-products.csv' : null,
        };
    };

    const handleFileSelect = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setUploading(true);
        setLastResult(null);
        try {
            let result;
            if (activeTab === 'products') {
                result = await uploadProductsCsv(file);
            } else if (activeTab === 'categories') {
                const res = await runCatalogBulkUpload({
                    file,
                    callable: manageCategoryCallable,
                    failedFilename: 'failed-categories.csv',
                    onProgress: (p) => setProgress({ label: 'Uploading Categories', ...p }),
                    mapRow: (row, getCell) => {
                        const rawOrder = getCell(row, 'Order', 'order');
                        return {
                            categoryName: getCell(row, 'Category Name', 'Category', 'categoryName'),
                            subCategoryName: getCell(row, 'Subcategory Name', 'Sub Category Name', 'Subcategory', 'Sub Category', 'subCategoryName'),
                            image: getCell(row, 'Image', 'Image URL', 'image'),
                            status: parseCsvStatus(getCell(row, 'Status', 'status')),
                            ...(rawOrder !== '' ? { order: Number(rawOrder) } : {}),
                        };
                    },
                });
                result = {
                    tab: 'categories',
                    insertedCount: res.insertedCount,
                    failedCount: res.failedCount,
                    summary: `Uploaded ${res.insertedCategories || 0} category(s) and ${res.insertedSubCategories || 0} subcategory(s). ${res.failedCount} failed.`,
                    failedFilename: res.failedCount > 0 ? 'failed-categories.csv' : null,
                };
            } else if (activeTab === 'brands') {
                const res = await runCatalogBulkUpload({
                    file,
                    callable: manageBrandCallable,
                    failedFilename: 'failed-brands.csv',
                    onProgress: (p) => setProgress({ label: 'Uploading Brands', ...p }),
                    mapRow: (row, getCell) => {
                        const rawOrder = getCell(row, 'Order', 'order');
                        return {
                            brandName: getCell(row, 'Brand Name', 'Brand', 'Name', 'brandName'),
                            image: getCell(row, 'Image', 'Image URL', 'image'),
                            status: parseCsvStatus(getCell(row, 'Status', 'status')),
                            ...(rawOrder !== '' ? { order: Number(rawOrder) } : {}),
                        };
                    },
                });
                result = {
                    tab: 'brands',
                    insertedCount: res.insertedCount,
                    failedCount: res.failedCount,
                    summary: `Uploaded ${res.insertedCount} brand(s). ${res.failedCount} failed.`,
                    failedFilename: res.failedCount > 0 ? 'failed-brands.csv' : null,
                };
            } else {
                const res = await runCatalogBulkUpload({
                    file,
                    callable: manageProductTypeCallable,
                    failedFilename: 'failed-product-types.csv',
                    onProgress: (p) => setProgress({ label: 'Uploading Product Types', ...p }),
                    mapRow: (row, getCell) => {
                        const rawOrder = getCell(row, 'Order', 'order');
                        return {
                            productTypeName: getCell(row, 'Product Type Name', 'Product Type', 'Name', 'productTypeName'),
                            status: parseCsvStatus(getCell(row, 'Status', 'status')),
                            ...(rawOrder !== '' ? { order: Number(rawOrder) } : {}),
                        };
                    },
                });
                result = {
                    tab: 'productTypes',
                    insertedCount: res.insertedCount,
                    failedCount: res.failedCount,
                    summary: `Uploaded ${res.insertedCount} product type(s). ${res.failedCount} failed.`,
                    failedFilename: res.failedCount > 0 ? 'failed-product-types.csv' : null,
                };
            }

            setLastResult(result);
            showToast(
                result.summary,
                result.failedCount > 0 ? (result.insertedCount > 0 ? 'warning' : 'error') : 'success'
            );
        } catch (error) {
            console.error('Bulk upload failed:', error);
            showToast(error.message || 'Unable to complete bulk upload.', 'error');
        } finally {
            setUploading(false);
            setTimeout(() => setProgress(null), 1500);
        }
    };

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="mx-auto max-w-5xl space-y-6">
                <div>
                    <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                        Bulk Upload
                    </h1>
                    <p className="mt-1 text-sm text-secondary/80">
                        Import products, categories, subcategories, brands, and product types from CSV files.
                    </p>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap gap-2 border-b border-tertiary/30 pb-3">
                    {TABS.map(({ id, label, icon: Icon }) => {
                        const active = activeTab === id;
                        return (
                            <button
                                key={id}
                                type="button"
                                disabled={uploading}
                                onClick={() => {
                                    setActiveTab(id);
                                    setLastResult(null);
                                }}
                                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                                    active
                                        ? 'bg-primary text-white shadow-sm'
                                        : 'bg-slate-50 text-gray-800 border border-tertiary/40 hover:bg-slate-100'
                                } disabled:opacity-60`}
                            >
                                <Icon size={16} />
                                <span>{label}</span>
                            </button>
                        );
                    })}
                </div>

                <BulkUploadProgress progress={progress} />

                {/* Main Card */}
                <div className="rounded-2xl border border-tertiary/40 bg-white p-6 shadow-sm space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-lg font-bold text-gray-900">
                                {TABS.find((t) => t.id === activeTab)?.label} CSV Upload
                            </h2>
                            <p className="mt-1 text-xs text-secondary/80">
                                {activeTab === 'products' &&
                                    'Include scheme names as column headers to upload scheme offer prices. Blank catalog IDs will be matched or auto-created by name.'}
                                {activeTab === 'categories' &&
                                    'Columns: Category Name, Subcategory Name (optional), Image, Status, Order. New items get order = server count + 1.'}
                                {activeTab === 'brands' &&
                                    'Columns: Brand Name, Image, Status, Order. New brands get order = server count + 1.'}
                                {activeTab === 'productTypes' &&
                                    'Columns: Product Type Name, Status, Order. New product types get order = server count + 1.'}
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-3 shrink-0">
                            <button
                                type="button"
                                disabled={uploading}
                                onClick={() => handleDownloadTemplate(false)}
                                className="flex items-center gap-2 rounded-xl border border-tertiary/50 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-gray-900 hover:bg-slate-100 disabled:opacity-60"
                            >
                                <Download size={16} className="text-secondary" />
                                <span>Download Template</span>
                            </button>
                            <button
                                type="button"
                                disabled={uploading}
                                onClick={() => handleDownloadTemplate(true)}
                                className="flex items-center gap-2 rounded-xl border border-tertiary/50 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-gray-900 hover:bg-slate-100 disabled:opacity-60"
                            >
                                <FileSpreadsheet size={16} className="text-secondary" />
                                <span>Sample CSV</span>
                            </button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".csv,text/csv"
                                onChange={handleFileSelect}
                                className="hidden"
                            />
                            <button
                                type="button"
                                disabled={uploading}
                                onClick={() => fileInputRef.current?.click()}
                                className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-secondary disabled:opacity-60"
                            >
                                {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                                <span>{uploading ? 'Uploading...' : 'Upload CSV'}</span>
                            </button>
                        </div>
                    </div>

                    {lastResult && lastResult.tab === activeTab && (
                        <div
                            className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${
                                lastResult.failedCount > 0
                                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            }`}
                        >
                            {lastResult.failedCount > 0 ? (
                                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
                            ) : (
                                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
                            )}
                            <div>
                                <p className="font-semibold">{lastResult.summary}</p>
                                {lastResult.failedFilename && (
                                    <p className="mt-0.5 text-xs">
                                        Failed rows were downloaded to <span className="font-semibold">{lastResult.failedFilename}</span>.
                                    </p>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Upload Rules & Field Reference */}
                <div className="rounded-2xl border border-tertiary/40 bg-white p-6 shadow-sm space-y-5">
                    <div className="flex items-start gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <Info size={17} />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-gray-900">
                                Upload Rules &amp; Column Guide
                            </h3>
                            <p className="text-xs text-secondary/80">
                                Follow these rules to avoid row rejections during import.
                            </p>
                        </div>
                    </div>

                    <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-gray-700 list-disc pl-8">
                        {(TAB_GUIDES[activeTab]?.rules || []).map((rule) => (
                            <li key={rule}>{rule}</li>
                        ))}
                    </ul>

                    {activeTab === 'products' && deliverySettings.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <p className="text-xs font-bold text-gray-900">
                                Allowed Product Category values (from delivery_settings):
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {deliverySettings.map((item) => (
                                    <span
                                        key={item}
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800"
                                    >
                                        {item}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {activeTab === 'products' && schemes.length > 0 && (
                        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                            <p className="text-xs font-bold text-gray-900">
                                Active Scheme Headers (use exact scheme name as column header for scheme Offer Price):
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {schemes.map((scheme) => (
                                    <span
                                        key={scheme.schemeId || scheme.id || scheme.schemeName}
                                        className="rounded-md border border-primary/25 bg-white px-2.5 py-1 text-xs font-semibold text-primary"
                                    >
                                        {scheme.schemeName}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-gray-700 border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-2.5 font-bold">CSV Column Header</th>
                                    <th className="px-4 py-2.5 font-bold">Requirement</th>
                                    <th className="px-4 py-2.5 font-bold">Rules / Accepted Values</th>
                                    <th className="px-4 py-2.5 font-bold">Example</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {(TAB_GUIDES[activeTab]?.fields || []).map((field) => (
                                    <tr key={field.header} className="hover:bg-slate-50/60">
                                        <td className="px-4 py-2.5 font-semibold text-gray-900 whitespace-nowrap">
                                            {field.header}
                                        </td>
                                        <td className="px-4 py-2.5 whitespace-nowrap">
                                            <span
                                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                                                    REQUIREMENT_BADGE_CLASS[field.requirement] || REQUIREMENT_BADGE_CLASS.Optional
                                                }`}
                                            >
                                                {field.requirement}
                                            </span>
                                        </td>
                                        <td className="px-4 py-2.5 text-gray-700">{field.rule}</td>
                                        <td className="px-4 py-2.5 font-mono text-[11px] text-gray-600">{field.example}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
}
