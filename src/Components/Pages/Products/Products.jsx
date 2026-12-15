import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Search,
    Plus,
    Download,
    Tags,
    Layers,
    Archive,
    Edit,
    Trash2,
    X,
    Check,
    CopyPlus,
    ArrowUp,
    ArrowDown,
    GripVertical,
    Upload,
    Loader2
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import { downloadCsv, parseCsv } from '../../Shared/utils/csv';
import { formatCurrency } from '../../Shared/utils/formatters';

export default function Products() {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const confirm = useConfirm();
    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const manageProductCallable = useMemo(
        () => httpsCallable(functions, 'manageProduct'),
        [functions]
    );
    const manageProductTypeCallable = useMemo(
        () => httpsCallable(functions, 'manageProductType'),
        [functions]
    );
    const [productTypeModal, setProductTypeModal] = useState(false);
    const [productTypes, setProductTypes] = useState([]);
    const [newTypeName, setNewTypeName] = useState("");
    const [newTypeStatus, setNewTypeStatus] = useState(true);
    const [editingTypeId, setEditingTypeId] = useState(null);
    const [editingTypeName, setEditingTypeName] = useState("");
    const [editingTypeStatus, setEditingTypeStatus] = useState(true);
    const [productTypesLoading, setProductTypesLoading] = useState(false);
    const [savingProductType, setSavingProductType] = useState(false);
    const [deletingProductTypeId, setDeletingProductTypeId] = useState(null);
    const [reorderingProductTypes, setReorderingProductTypes] = useState(false);
    const [draggedTypeId, setDraggedTypeId] = useState(null);
    const PRODUCT_BATCH = 200;
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [productLimit, setProductLimit] = useState(PRODUCT_BATCH);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [updatingProductId, setUpdatingProductId] = useState(null);
    const [deletingProductId, setDeletingProductId] = useState(null);
    const [draggedProductId, setDraggedProductId] = useState(null);
    const [dragOverProductId, setDragOverProductId] = useState(null);
    const [reordering, setReordering] = useState(false);
    const [bulkUploading, setBulkUploading] = useState(false);
    const bulkUploadInputRef = useRef(null);
    const activeFetchIdRef = useRef(0);
    const [categories, setCategories] = useState([]);
    const [selectedCategory, setSelectedCategory] = useState('all');
    const manageCategory = useMemo(() => httpsCallable(functions, 'manageCategory'), [functions]);
    const isCategoryOrderingEnabled = selectedCategory !== 'all';

    useEffect(() => {
        let active = true;
        const loadCategories = async () => {
            try {
                const response = await manageCategory({ action: 'list' });
                if (!response.data?.success) {
                    throw new Error(response.data?.message || 'Unable to load categories.');
                }
                if (active) {
                    const sorted = [...(response.data.data || [])].sort(
                        (a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER)
                    );
                    setCategories(sorted);
                }
            } catch (error) {
                console.error('Failed to load categories:', error);
            }
        };
        loadCategories();
        return () => {
            active = false;
        };
    }, [manageCategory]);
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
        }, 350);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    useEffect(() => {
        let isMounted = true;
        let primaryUnsub = null;
        let fallbackUnsub = null;
        const fetchId = ++activeFetchIdRef.current;

        const sortProducts = (list) =>
            [...list].sort((a, b) => {
                const orderA = Number(a.order) > 0 ? Number(a.order) : Number.MAX_SAFE_INTEGER;
                const orderB = Number(b.order) > 0 ? Number(b.order) : Number.MAX_SAFE_INTEGER;
                if (orderA !== orderB) return orderA - orderB;
                const timeA = a.createdAt?.seconds || 0;
                const timeB = b.createdAt?.seconds || 0;
                return timeB - timeA;
            });

        if (debouncedSearch) {
            const runSearchQueries = async () => {
                setLoading(true);
                try {
                    const productsCol = collection(db, 'products');
                    const termLower = debouncedSearch.toLowerCase();
                    const termUpper = debouncedSearch.toUpperCase();

                    const searchQueries = [
                        query(
                            productsCol,
                            where('searchKey', '>=', termLower),
                            where('searchKey', '<=', `${termLower}\uf8ff`),
                            orderBy('searchKey'),
                            limit(productLimit)
                        ),
                        query(
                            productsCol,
                            where('productSKU', '>=', debouncedSearch),
                            where('productSKU', '<=', `${debouncedSearch}\uf8ff`),
                            orderBy('productSKU'),
                            limit(productLimit)
                        ),
                        query(
                            productsCol,
                            where('productId', '>=', termUpper),
                            where('productId', '<=', `${termUpper}\uf8ff`),
                            orderBy('productId'),
                            limit(productLimit)
                        ),
                        ...(/^\d+$/.test(debouncedSearch)
                            ? [
                                query(
                                    productsCol,
                                    where('productSKU', '==', Number(debouncedSearch)),
                                    limit(productLimit)
                                ),
                            ]
                            : []),
                    ];

                    const results = await Promise.allSettled(searchQueries.map((q) => getDocs(q)));
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;

                    const mergedMap = new Map();
                    results.forEach((result) => {
                        if (result.status === 'fulfilled') {
                            result.value.docs.forEach((docSnap) => {
                                if (!mergedMap.has(docSnap.id)) {
                                    mergedMap.set(docSnap.id, {
                                        ...docSnap.data(),
                                        id: docSnap.id,
                                    });
                                }
                            });
                        }
                    });

                    let resultList = Array.from(mergedMap.values());
                    if (selectedCategory !== 'all') {
                        resultList = resultList.filter(
                            (item) => (item.category || '') === selectedCategory
                        );
                        resultList = sortProducts(resultList);
                    }
                    setProducts(resultList);
                } catch (error) {
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                    console.error('Failed to search products:', error);
                    showToast('Unable to search products.', 'error');
                } finally {
                    if (isMounted && fetchId === activeFetchIdRef.current) {
                        setLoading(false);
                    }
                }
            };

            runSearchQueries();
            return () => {
                isMounted = false;
            };
        }

        if (selectedCategory !== 'all') {
            primaryUnsub = onSnapshot(
                query(
                    collection(db, 'products'),
                    where('category', '==', selectedCategory),
                    orderBy('order', 'asc'),
                    limit(productLimit)
                ),
                (snapshot) => {
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                    const list = snapshot.docs.map((document) => ({
                        ...document.data(),
                        id: document.id,
                    }));
                    setProducts(sortProducts(list));
                    setLoading(false);
                },
                (err) => {
                    console.warn('Category ordered query failed, falling back:', err?.message || err);
                    if (typeof primaryUnsub === 'function') {
                        primaryUnsub();
                        primaryUnsub = null;
                    }
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                    fallbackUnsub = onSnapshot(
                        query(
                            collection(db, 'products'),
                            where('category', '==', selectedCategory),
                            limit(productLimit)
                        ),
                        (snapshot) => {
                            if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                            const list = snapshot.docs.map((document) => ({
                                ...document.data(),
                                id: document.id,
                            }));
                            setProducts(sortProducts(list));
                            setLoading(false);
                        },
                        (error) => {
                            console.error('Failed to load category products:', error);
                            if (isMounted && fetchId === activeFetchIdRef.current) {
                                setLoading(false);
                                showToast('Unable to load products.', 'error');
                            }
                        }
                    );
                }
            );
        } else {
            primaryUnsub = onSnapshot(
                query(collection(db, 'products'), orderBy('createdAt', 'desc'), limit(productLimit)),
                (snapshot) => {
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                    setProducts(
                        snapshot.docs.map((document) => ({
                            ...document.data(),
                            id: document.id,
                        }))
                    );
                    setLoading(false);
                },
                (err) => {
                    console.warn('Products ordered query failed, falling back:', err?.message || err);
                    if (typeof primaryUnsub === 'function') {
                        primaryUnsub();
                        primaryUnsub = null;
                    }
                    if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                    fallbackUnsub = onSnapshot(
                        query(collection(db, 'products'), limit(productLimit)),
                        (snapshot) => {
                            if (!isMounted || fetchId !== activeFetchIdRef.current) return;
                            setProducts(
                                snapshot.docs.map((document) => ({
                                    ...document.data(),
                                    id: document.id,
                                }))
                            );
                            setLoading(false);
                        },
                        (error) => {
                            console.error('Failed to load products:', error);
                            if (isMounted && fetchId === activeFetchIdRef.current) {
                                setLoading(false);
                                showToast('Unable to load products.', 'error');
                            }
                        }
                    );
                }
            );
        }

        return () => {
            isMounted = false;
            if (typeof primaryUnsub === 'function') primaryUnsub();
            if (typeof fallbackUnsub === 'function') fallbackUnsub();
        };
    }, [showToast, productLimit, debouncedSearch, selectedCategory]);

    const loadProductTypes = async () => {
        setProductTypesLoading(true);
        try {
            const response = await manageProductTypeCallable({ action: 'list' });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to load product types.');
            }
            const sortedTypes = [...(response.data.data || [])].sort(
                (a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER)
            );
            setProductTypes(sortedTypes);
        } catch (error) {
            console.error('Failed to load product types:', error);
            showToast(error.message || 'Unable to load product types.', 'error');
        } finally {
            setProductTypesLoading(false);
        }
    };

    // CATEGORY FETCHING
    const loadCategories = async () => {
        setLoading(true);
        try {
            const response = await manageCategory({ action: 'list' });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to load categories.');
            }
            const sorted = [...(response.data.data || [])].sort(
                (a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER)
            );
            setCategories(sorted);
        } catch (error) {
            console.error('Failed to load categories:', error);
            showToast(error.message || 'Unable to load categories.', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadProductTypes();
        loadCategories();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleAddProductType = async () => {
        const productTypeName = newTypeName.trim();
        if (!productTypeName) return;
        setSavingProductType(true);
        try {
            const response = await manageProductTypeCallable({
                action: 'add',
                fields: { productTypeName, status: newTypeStatus },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to add product type.');
            }
            showToast(response.data.message || 'Product type added successfully.', 'success');
            setNewTypeName('');
            setNewTypeStatus(true);
            await loadProductTypes();
        } catch (error) {
            console.error('Failed to add product type:', error);
            showToast(error.message || 'Unable to add product type.', 'error');
        } finally {
            setSavingProductType(false);
        }
    };

    const handleDeleteProductType = async (type) => {
        let impactCount = 0;
        try {
            const impactRes = await manageProductTypeCallable({
                action: 'impact',
                fields: { productTypeId: type.id, productTypeName: type.productTypeName },
            });
            impactCount = impactRes.data?.data?.productCount || 0;
        } catch (err) {
            console.warn('Unable to fetch product type impact:', err);
        }
        const impactNote = impactCount > 0
            ? ` This will affect ${impactCount} active product${impactCount === 1 ? '' : 's'} (customers will miss them until reassigned).`
            : '';
        const ok = await confirm({
            title: 'Delete Product Type',
            message: `Are you sure you want to delete "${type.productTypeName}"?${impactNote}`,
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        setDeletingProductTypeId(type.id);
        try {
            const response = await manageProductTypeCallable({
                action: 'delete',
                fields: { productTypeId: type.id },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to delete product type.');
            }
            showToast(response.data.message || 'Product type deleted successfully.', 'success');
            if (editingTypeId === type.id) {
                setEditingTypeId(null);
                setEditingTypeName('');
            }
            await loadProductTypes();
        } catch (error) {
            console.error('Failed to delete product type:', error);
            showToast(error.message || 'Unable to delete product type.', 'error');
        } finally {
            setDeletingProductTypeId(null);
        }
    };

    const handleStartEdit = (type) => {
        setEditingTypeId(type.id);
        setEditingTypeName(type.productTypeName);
        setEditingTypeStatus(type.status !== false);
    };

    const handleSaveEdit = async (id) => {
        const productTypeName = editingTypeName.trim();
        if (!productTypeName) return;
        const previousType = productTypes.find((type) => type.id === id);
        if (previousType?.status !== false && editingTypeStatus === false) {
            try {
                const impactRes = await manageProductTypeCallable({
                    action: 'impact',
                    fields: {
                        productTypeId: id,
                        productTypeName: previousType?.productTypeName || productTypeName,
                    },
                });
                const productCount = impactRes.data?.data?.productCount || 0;
                if (productCount > 0) {
                    const ok = await confirm({
                        title: 'Disable Product Type?',
                        message: `Disabling "${productTypeName}" will affect ${productCount} active product${productCount === 1 ? '' : 's'} so customers cannot see them until re-enabled or reassigned. An admin notification will also be logged.`,
                        confirmLabel: 'Disable Anyway',
                    });
                    if (!ok) return;
                }
            } catch (err) {
                console.warn('Unable to check product type impact:', err);
            }
        }
        setSavingProductType(true);
        try {
            const response = await manageProductTypeCallable({
                action: 'update',
                fields: { productTypeId: id, productTypeName, status: editingTypeStatus },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to update product type.');
            }
            showToast(response.data.message || 'Product type updated successfully.', 'success');
            setEditingTypeId(null);
            setEditingTypeName('');
            setEditingTypeStatus(true);
            await loadProductTypes();
        } catch (error) {
            console.error('Failed to update product type:', error);
            showToast(error.message || 'Unable to update product type.', 'error');
        } finally {
            setSavingProductType(false);
        }
    };

    const persistProductTypeOrder = async (reorderedTypes, previousTypes) => {
        const updatedTypes = reorderedTypes.map((type, idx) => ({
            ...type,
            order: idx + 1,
        }));
        setProductTypes(updatedTypes);
        setReorderingProductTypes(true);
        try {
            const response = await manageProductTypeCallable({
                action: 'reorder',
                fields: {
                    orders: updatedTypes.map((type) => ({
                        id: type.id,
                        order: type.order,
                    })),
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to save product type order.');
            }
            showToast('Product type order updated.', 'success');
        } catch (error) {
            setProductTypes(previousTypes);
            showToast(error.message || 'Failed to update product type order.', 'error');
        } finally {
            setReorderingProductTypes(false);
        }
    };

    const handleMoveProductType = async (index, direction) => {
        const targetIndex = index + direction;
        if (reorderingProductTypes || targetIndex < 0 || targetIndex >= productTypes.length) return;
        const previousTypes = [...productTypes];
        const reorderedTypes = [...productTypes];
        const [moved] = reorderedTypes.splice(index, 1);
        reorderedTypes.splice(targetIndex, 0, moved);
        await persistProductTypeOrder(reorderedTypes, previousTypes);
    };

    const handleDragStartType = (event, type) => {
        setDraggedTypeId(type.id);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', type.id);
    };

    const handleDragOverType = (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    };

    const handleDropType = async (event, targetType) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData('text/plain') || draggedTypeId;
        const targetId = targetType.id;
        setDraggedTypeId(null);
        if (!sourceId || sourceId === targetId || reorderingProductTypes) return;

        const previousTypes = [...productTypes];
        const reorderedTypes = [...productTypes];
        const sourceIndex = reorderedTypes.findIndex((item) => item.id === sourceId);
        const targetIndex = reorderedTypes.findIndex((item) => item.id === targetId);
        if (sourceIndex === -1 || targetIndex === -1) return;

        const [moved] = reorderedTypes.splice(sourceIndex, 1);
        reorderedTypes.splice(targetIndex, 0, moved);
        await persistProductTypeOrder(reorderedTypes, previousTypes);
    };

    const handleToggleProductTypeStatus = async (type) => {
        const nextStatus = type.status === false;
        setSavingProductType(true);
        try {
            const response = await manageProductTypeCallable({
                action: 'update',
                fields: {
                    productTypeId: type.id,
                    productTypeName: type.productTypeName,
                    status: nextStatus,
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to update product type status.');
            }
            showToast(
                `Product type ${nextStatus ? 'activated' : 'deactivated'} successfully.`,
                'success'
            );
            await loadProductTypes();
        } catch (error) {
            console.error('Failed to toggle product type status:', error);
            showToast(error.message || 'Unable to update product type status.', 'error');
        } finally {
            setSavingProductType(false);
        }
    };

    const filteredProducts = products;

    const persistProductOrder = async (reorderedProducts, previousProducts) => {
        const updatedProducts = reorderedProducts.map((item, idx) => ({
            ...item,
            order: idx + 1,
        }));
        setProducts(updatedProducts);
        setReordering(true);
        try {
            const response = await manageProductCallable({
                action: 'reorder',
                fields: {
                    orders: updatedProducts.map((item) => ({
                        id: item.id,
                        order: item.order,
                    })),
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to update product order.');
            }
            showToast('Product order updated.', 'success');
        } catch (error) {
            setProducts(previousProducts);
            showToast(error.message || 'Failed to update product order.', 'error');
        } finally {
            setReordering(false);
        }
    };

    const handleDragStartProduct = (event, product) => {
        if (!isCategoryOrderingEnabled || reordering) return;
        setDraggedProductId(product.id);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', product.id);
    };

    const handleDragOverProduct = (event, targetProductId) => {
        if (!isCategoryOrderingEnabled) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (dragOverProductId !== targetProductId) {
            setDragOverProductId(targetProductId);
        }
    };

    const handleDropProduct = async (event, targetProduct) => {
        event.preventDefault();
        setDragOverProductId(null);
        const sourceId = event.dataTransfer.getData('text/plain') || draggedProductId;
        setDraggedProductId(null);
        if (!isCategoryOrderingEnabled || !sourceId || sourceId === targetProduct.id || reordering) return;

        const fromIndex = products.findIndex((item) => item.id === sourceId);
        const toIndex = products.findIndex((item) => item.id === targetProduct.id);
        if (fromIndex === -1 || toIndex === -1) return;

        const previousProducts = [...products];
        const reorderedProducts = [...products];
        const [moved] = reorderedProducts.splice(fromIndex, 1);
        reorderedProducts.splice(toIndex, 0, moved);

        await persistProductOrder(reorderedProducts, previousProducts);
    };

    const handleDragEndProduct = () => {
        setDraggedProductId(null);
        setDragOverProductId(null);
    };

    const handleExportProducts = () => {
        const productTypeIdByName = new Map(
            productTypes.map((type) => [type.productTypeName, type.id])
        );

        downloadCsv({
            filename: 'products.csv',
            headers: [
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
            ],
            rows: filteredProducts.map((p) => {
                const rawDistPrice = Array.isArray(p.distributorPrice)
                    ? p.distributorPrice[0]?.price
                    : p.distributorPrice;
                const distributorPrice =
                    rawDistPrice !== undefined && rawDistPrice !== null && rawDistPrice !== ''
                        ? Number(rawDistPrice).toFixed(2)
                        : '';

                return [
                    p.productId || '',
                    p.productName || '',
                    p.productSKU ?? '',
                    p.productType || '',
                    p.productTypeId || productTypeIdByName.get(p.productType) || '',
                    p.category || '',
                    p.categoryId || '',
                    p.subCategory || '',
                    p.subCategoryId || '',
                    p.brand || '',
                    p.brandId || '',
                    Array.isArray(p.productCategory)
                        ? p.productCategory.join(', ')
                        : (p.productCategory || ''),
                    p.details?.description || '',
                    p.details?.shelfLife || '',
                    p.details?.storageInstructions || '',
                    p.details?.ingredients || '',
                    p.isActive === true ? 'Active' : 'Inactive',
                    p.taxApplicable === true ? 'True' : 'False',
                    p.taxPercentage ?? '',
                    p.productVisible === false ? 'Hidden' : 'Visible',
                    p.codeLetters || '',
                    p.codeNumber ?? '',
                    p.hsnCode || '',
                    p.quantity ?? '',
                    p.unit || '',
                    p.stock ?? 0,
                    distributorPrice,
                    p.mrp !== undefined && p.mrp !== null && p.mrp !== ''
                        ? Number(p.mrp).toFixed(2)
                        : '',
                    p.offerPrice !== undefined && p.offerPrice !== null && p.offerPrice !== ''
                        ? Number(p.offerPrice).toFixed(2)
                        : '',

                ];
            }),
        });
        showToast(`Exported ${filteredProducts.length} products to Excel CSV.`, 'success');
    };

    const handleBulkUploadFile = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        setBulkUploading(true);
        try {
            const text = await file.text();
            const { headers, rows } = parseCsv(text);
            if (headers.length === 0 || rows.length === 0) {
                throw new Error('The uploaded file is empty or missing product rows.');
            }

            const headerIndexMap = new Map(
                headers.map((header, idx) => [header.trim().toLowerCase(), idx])
            );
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
                    thumbnail: '',
                    images: [],
                    relatedProduct: [],
                };
            });

            const response = await manageProductCallable({
                action: 'bulkUpload',
                fields: { products: mappedProducts },
            });

            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Bulk upload failed.');
            }

            const { insertedCount = 0, failedCount = 0, failedProducts = [] } = response.data;
            if (failedProducts.length > 0) {
                downloadCsv({
                    filename: 'failed-products.csv',
                    headers: [...headers, 'Failure Reason'],
                    rows: failedProducts.map(({ rowIndex, reason }) => [
                        ...(rows[rowIndex] || []),
                        reason || 'Failed to store product',
                    ]),
                });
                const firstReason = failedProducts[0]?.reason ? ` Reason: ${failedProducts[0].reason}` : '';
                showToast(
                    `Uploaded ${insertedCount} product(s). ${failedCount} product(s) failed — downloaded failed-products.csv.${firstReason}`,
                    insertedCount > 0 ? 'warning' : 'error'
                );
            } else {
                showToast(`Successfully uploaded ${insertedCount} product(s).`, 'success');
            }
        } catch (error) {
            console.error('Bulk upload failed:', error);
            showToast(error.message || 'Unable to bulk upload products.', 'error');
        } finally {
            setBulkUploading(false);
        }
    };

    const toggleActive = async (product) => {
        setUpdatingProductId(product.id);
        try {
            const response = await manageProductCallable({
                action: 'edit',
                productDocId: product.id,
                fields: { isActive: !product.isActive },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || response.data?.error || 'Unable to update product status.');
            }
            showToast(response.data.message || 'Product status updated.', 'success');
        } catch (error) {
            console.error('Failed to update product status:', error);
            showToast(error.message || 'Unable to update product status.', 'error');
        } finally {
            setUpdatingProductId(null);
        }
    };

    const toggleVisibility = async (product) => {
        setUpdatingProductId(product.id);
        try {
            const response = await manageProductCallable({
                action: 'edit',
                productDocId: product.id,
                fields: { productVisible: !product.productVisible },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || response.data?.error || 'Unable to update product visibility.');
            }
            showToast(response.data.message || 'Product visibility updated.', 'success');
        } catch (error) {
            console.error('Failed to update product visibility:', error);
            showToast(error.message || 'Unable to update product visibility.', 'error');
        } finally {
            setUpdatingProductId(null);
        }
    };

    const handleDeleteProduct = async (id) => {
        const ok = await confirm({
            title: 'Delete Product',
            message: 'Are you sure you want to delete this product?',
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        setDeletingProductId(id);
        try {
            const response = await manageProductCallable({
                action: 'delete',
                productDocId: id,
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || response.data?.error || 'Unable to delete product.');
            }
            showToast(response.data.message || 'Product deleted successfully.', 'success');
        } catch (error) {
            console.error('Failed to delete product:', error);
            showToast(error.message || 'Unable to delete product.', 'error');
        } finally {
            setDeletingProductId(null);
        }
    };

    const handleAddSimilarProduct = (product) => {
        const sourceProductId = product.id;

        if (!sourceProductId) {
            showToast(
                'Unable to identify the source product. Please refresh the page.',
                'error'
            );
            return;
        }

        navigate('/products/add', {
            state: {
                isSimilarProduct: true,
                sourceProductId,
                similarProduct: {
                    ...product,
                    id: sourceProductId,
                },
            },
        });
    };
    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="max-w-7xl mx-auto space-y-6">

                {/* Header Section */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Products Management
                        </h1>

                    </div>

                    <div className="flex flex-wrap gap-2">
                        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            onClick={() => navigate('/product/scheme')}>
                            <Archive size={16} className="text-secondary" /> Scheme Management
                        </button>
                        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            onClick={() => navigate('/products/stock')}>
                            <Archive size={16} className="text-secondary" /> Stock Management
                        </button>
                        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            onClick={() => setProductTypeModal(true)}>
                            <Layers size={16} className="text-secondary" /> Product Type
                        </button>
                        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            onClick={() => navigate('/products/category')}>
                            <Layers size={16} className="text-secondary" /> Categories
                        </button>
                        <button className="flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            onClick={() => navigate('/products/brand')}>
                            <Tags size={16} className="text-secondary" /> Brand
                        </button>
                    </div>
                </div>

                {/* Toolbar Section */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-col xl:flex-row justify-between items-center gap-4">

                    {/* Search & Category Filter */}
                    <div className="flex flex-col sm:flex-row gap-3 w-full xl:max-w-2xl">
                        <div className="relative flex-1">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <Search size={18} className="text-secondary/50" />
                            </div>
                            <input
                                type="text"
                                placeholder="Search Products..."
                                value={searchTerm}
                                onChange={event => setSearchTerm(event.target.value)}
                                className="block w-full pl-10 pr-3 py-2.5 border border-tertiary/60 rounded-xl focus:ring-1 focus:ring-tertiary/40 focus:border-tertiary sm:text-sm text-gray-900 bg-slate-50 hover:bg-white transition-colors outline-none placeholder:text-secondary/50 font-medium"
                            />
                        </div>
                        <select
                            id="categoryFilter"
                            value={selectedCategory}
                            onChange={(event) => setSelectedCategory(event.target.value)}
                            aria-label="Filter by category"
                            className="w-full sm:w-56 px-3.5 py-2.5 border border-tertiary/60 rounded-xl bg-slate-50 hover:bg-white focus:bg-white focus:ring-1 focus:ring-tertiary/40 focus:border-tertiary text-sm font-semibold text-gray-900 outline-none transition-colors"
                        >
                            <option value="all">All Categories</option>
                            {categories.map((cat) => (
                                <option key={cat.id || cat.categoryName} value={cat.categoryName}>
                                    {cat.categoryName}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Primary Actions */}
                    <div className="flex flex-wrap gap-3 w-full xl:w-auto">
                        <input
                            ref={bulkUploadInputRef}
                            type="file"
                            accept=".csv,text/csv"
                            onChange={handleBulkUploadFile}
                            className="hidden"
                        />
                        <button
                            type="button"
                            disabled={bulkUploading}
                            onClick={() => bulkUploadInputRef.current?.click()}
                            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-50 text-gray-900 border border-tertiary/50 rounded-xl text-sm font-semibold hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                        >
                            {bulkUploading ? (
                                <Loader2 size={16} className="animate-spin text-secondary" />
                            ) : (
                                <Upload size={16} className="text-secondary" />
                            )}
                            <span>{bulkUploading ? 'Uploading...' : 'Bulk Upload'}</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleExportProducts}
                            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-50 text-gray-900 border border-tertiary/50 rounded-xl text-sm font-semibold hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/20"
                        >
                            <Download size={16} className="text-secondary" />
                            <span>Export Excel</span>
                        </button>
                        <button className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-secondary transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40"
                            onClick={() => navigate('/products/add')}>
                            <Plus size={18} />
                            Add Product
                        </button>
                    </div>
                </div>

                {/* Products Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                    {loading ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">Loading products...</p>
                    ) : filteredProducts.length === 0 ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">
                            {searchTerm ? 'No products match your search.' : 'No products found.'}
                        </p>
                    ) : filteredProducts.map((product, index) => (
                        <div
                            key={product.id}
                            draggable={isCategoryOrderingEnabled && !reordering}
                            onDragStart={(event) => handleDragStartProduct(event, product)}
                            onDragOver={(event) => handleDragOverProduct(event, product.id)}
                            onDrop={(event) => handleDropProduct(event, product)}
                            onDragEnd={handleDragEndProduct}
                            className={`bg-white rounded-xl border overflow-hidden shadow-sm transition-all duration-300 group flex flex-col ${
                                isCategoryOrderingEnabled ? 'cursor-grab active:cursor-grabbing' : ''
                            } ${draggedProductId === product.id
                                ? 'opacity-50 border-primary'
                                : dragOverProductId === product.id
                                    ? 'border-primary ring-2 ring-primary/40 shadow-md'
                                    : 'border-tertiary/40 hover:shadow-md hover:border-tertiary/80'
                                }`}
                        >

                            {/* Image Container */}
                            <div className="h-32 w-full relative overflow-hidden bg-slate-100">
                                <img
                                    src={product.thumbnail || product.images?.[0] || ''}
                                    alt={product.productName || 'Product'}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                                />
                                {isCategoryOrderingEnabled && (
                                    <div className="absolute top-2 left-2 flex items-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-gray-800 shadow backdrop-blur">
                                        <GripVertical size={12} className="text-secondary" />
                                        <span>{product.order || index + 1}</span>
                                    </div>
                                )}
                            </div>

                            {/* Content */}
                            <div className="p-2.5 flex flex-col justify-between flex-1">
                                <div>
                                    <h3 className="text-xs sm:text-sm font-bold text-gray-900 line-clamp-1" title={product.productName}>
                                        {product.productName}
                                    </h3>

                                    <div className="mt-1 flex items-baseline justify-between">
                                        <span className="text-sm font-extrabold text-gray-900">{formatCurrency(product.offerPrice || product.mrp || 0)}</span>
                                        <span className="text-[11px] font-medium text-gray-500">{product.quantity}{product.unit}</span>
                                    </div>
                                </div>

                                {/* Bottom Row: Status, Visibility Toggles & Actions */}
                                <div className="mt-2 pt-2 border-t border-tertiary/20 flex items-center justify-between gap-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        {/* Active Status Toggle */}
                                        <label
                                            className={`inline-flex flex-col items-center gap-0.5 rounded-lg border px-2 py-1 cursor-pointer select-none whitespace-nowrap transition-all ${product.isActive
                                                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-700'
                                                : 'border-slate-200 bg-slate-50 text-slate-500'
                                                } ${updatingProductId === product.id ? 'opacity-60 pointer-events-none' : 'hover:shadow-sm'}`}
                                            title={product.isActive ? 'Product is active' : 'Product is inactive'}
                                        >
                                            <span className="relative inline-flex items-center shrink-0">
                                                <input
                                                    type="checkbox"
                                                    className="sr-only peer"
                                                    checked={Boolean(product.isActive)}
                                                    disabled={updatingProductId === product.id}
                                                    onChange={() => toggleActive(product)}
                                                />
                                                <span className="w-7 h-4 bg-slate-300 rounded-full transition-colors peer-checked:bg-emerald-500" />
                                                <span className="absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-3" />
                                            </span>
                                            <span className="text-[10px] font-semibold leading-none tracking-tight">
                                                {product.isActive ? 'Active' : 'Inactive'}
                                            </span>
                                        </label>

                                        {/* Visibility Toggle */}
                                        <label
                                            className={`inline-flex flex-col items-center gap-0.5 rounded-lg border px-2 py-1 cursor-pointer select-none whitespace-nowrap transition-all ${product.productVisible
                                                ? 'border-primary/25 bg-primary/5 text-primary'
                                                : 'border-slate-200 bg-slate-50 text-slate-500'
                                                } ${updatingProductId === product.id ? 'opacity-60 pointer-events-none' : 'hover:shadow-sm'}`}
                                            title={product.productVisible ? 'Visible to customers' : 'Hidden from customers'}
                                        >
                                            <span className="relative inline-flex items-center shrink-0">
                                                <input
                                                    type="checkbox"
                                                    className="sr-only peer"
                                                    checked={Boolean(product.productVisible)}
                                                    disabled={updatingProductId === product.id}
                                                    onChange={() => toggleVisibility(product)}
                                                />
                                                <span className="w-7 h-4 bg-slate-300 rounded-full transition-colors peer-checked:bg-primary" />
                                                <span className="absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-3" />
                                            </span>
                                            <span className="text-[10px] font-semibold leading-none tracking-tight">
                                                {product.productVisible ? 'Visible' : 'Hidden'}
                                            </span>
                                        </label>
                                    </div>

                                    {/* Actions */}
                                    <div className="flex items-center gap-1 shrink-0">
                                        {/* Add Related Product */}
                                        <button
                                            type="button"
                                            onClick={() => handleAddSimilarProduct(product)}
                                            className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-md border border-indigo-200 transition-colors"
                                            title="Add Similar Product"
                                        >
                                            <CopyPlus size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/products/add?edit=${encodeURIComponent(product.id)}`)}
                                            className="p-1.5 bg-slate-50 hover:bg-slate-100 text-secondary rounded-md border border-tertiary/40 transition-colors"
                                            title="Edit Product"
                                        >
                                            <Edit size={14} />
                                        </button>
                                        {/* <button
                                            type="button"
                                            onClick={() => handleDeleteProduct(product.id)}
                                            disabled={deletingProductId === product.id}
                                            className="p-1.5 bg-rose-50/70 hover:bg-rose-100 text-rose-600 rounded-md border border-rose-200/60 transition-colors"
                                            title="Delete Product"
                                        >
                                            <Trash2 size={14} />
                                        </button> */}
                                    </div>
                                </div>

                            </div>
                        </div>
                    ))}
                </div>

                {products.length >= productLimit && (
                    <div className="mt-6 flex justify-center">
                        <button
                            type="button"
                            onClick={() => setProductLimit((prev) => prev + PRODUCT_BATCH)}
                            className="rounded-xl border border-tertiary/60 bg-white px-5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50"
                        >
                            Load more products ({products.length} loaded)
                        </button>
                    </div>
                )}

            </div>
            {/*Add Product type Modal*/}
            {productTypeModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-4">
                    <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200">

                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-tertiary/30 px-6 py-4">
                            <h2 className="text-lg font-bold text-gray-900">Manage Product Types</h2>
                            <button
                                type="button"
                                onClick={() => setProductTypeModal(false)}
                                aria-label="Close product type management"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-slate-100 hover:text-gray-900 transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="px-6 py-6 space-y-5">
                            {/* Input Row */}
                            <div>
                                <label className="mb-1.5 block text-sm font-semibold text-gray-900">
                                    Product Type Name <span className="text-rose-500">*</span>
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={newTypeName}
                                        onChange={(e) => setNewTypeName(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleAddProductType()}
                                        disabled={savingProductType}
                                        placeholder="e.g. Coffee Beans"
                                        className="flex-1 rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddProductType}
                                        disabled={savingProductType || !newTypeName.trim()}
                                        className="flex items-center gap-1.5 rounded-lg bg-primary/80 px-4 py-2.5 text-sm font-bold text-white hover:bg-primary transition active:scale-95"
                                    >
                                        <Plus size={16} /> {savingProductType ? 'Saving...' : 'Add'}
                                    </button>
                                </div>
                                <div className="mt-2.5 flex items-center justify-between rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-2">
                                    <span className="text-xs font-semibold text-gray-700">Status</span>
                                    <label className="relative inline-flex cursor-pointer items-center">
                                        <input
                                            type="checkbox"
                                            checked={newTypeStatus}
                                            onChange={(e) => setNewTypeStatus(e.target.checked)}
                                            disabled={savingProductType}
                                            className="peer sr-only"
                                        />
                                        <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500" />
                                        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                                    </label>
                                </div>
                            </div>

                            {/* Product Types List */}
                            {productTypesLoading ? (
                                <p className="py-3 text-center text-sm text-gray-500">Loading product types...</p>
                            ) : productTypes.length > 0 ? (
                                <div>
                                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Added Types</p>
                                    <ul className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                        {productTypes.map((type, index) => (
                                            <li
                                                key={type.id}
                                                draggable={!reorderingProductTypes && !savingProductType && editingTypeId !== type.id}
                                                onDragStart={(event) => handleDragStartType(event, type)}
                                                onDragOver={handleDragOverType}
                                                onDrop={(event) => handleDropType(event, type)}
                                                onDragEnd={() => setDraggedTypeId(null)}
                                                className={`flex items-center justify-between gap-2 rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-2 transition ${draggedTypeId === type.id ? 'opacity-40' : ''
                                                    } ${!reorderingProductTypes && editingTypeId !== type.id ? 'cursor-grab active:cursor-grabbing' : ''}`}
                                            >
                                                <div className="flex shrink-0 items-center gap-1 text-gray-400">
                                                    <GripVertical size={14} />
                                                    <span className="flex h-5 w-5 items-center justify-center rounded bg-white text-[11px] font-bold text-slate-600 border border-tertiary/30">
                                                        {type.order ?? index + 1}
                                                    </span>
                                                </div>
                                                {editingTypeId === type.id ? (
                                                    <div className="flex flex-1 items-center gap-2">
                                                        <input
                                                            autoFocus
                                                            type="text"
                                                            value={editingTypeName}
                                                            onChange={(e) => setEditingTypeName(e.target.value)}
                                                            onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit(type.id)}
                                                            disabled={savingProductType}
                                                            className="flex-1 rounded border border-primary/40 bg-white px-2 py-1 text-sm font-medium text-gray-900 outline-none focus:ring-2 focus:ring-primary/10"
                                                        />
                                                        <label className="relative inline-flex shrink-0 cursor-pointer items-center" title={editingTypeStatus ? 'Active' : 'Inactive'}>
                                                            <input
                                                                type="checkbox"
                                                                checked={editingTypeStatus}
                                                                onChange={(e) => setEditingTypeStatus(e.target.checked)}
                                                                disabled={savingProductType}
                                                                className="peer sr-only"
                                                            />
                                                            <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500" />
                                                            <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                                                        </label>
                                                    </div>
                                                ) : (
                                                    <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                                                        <span className="truncate text-sm font-semibold text-gray-800">{type.productTypeName}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleProductTypeStatus(type)}
                                                            disabled={savingProductType || reorderingProductTypes || deletingProductTypeId === type.id}
                                                            className="relative inline-flex shrink-0 cursor-pointer items-center"
                                                            title={type.status !== false ? 'Active (click to deactivate)' : 'Inactive (click to activate)'}
                                                        >
                                                            <span
                                                                className={`h-5 w-9 rounded-full transition-colors ${type.status !== false ? 'bg-emerald-500' : 'bg-slate-300'
                                                                    }`}
                                                            />
                                                            <span
                                                                className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${type.status !== false ? 'translate-x-4' : 'translate-x-0'
                                                                    }`}
                                                            />
                                                        </button>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleMoveProductType(index, -1)}
                                                        disabled={reorderingProductTypes || savingProductType || index === 0}
                                                        className="p-1.5 rounded-md bg-white text-gray-600 hover:bg-slate-100 border border-tertiary/40 transition disabled:opacity-30"
                                                        title="Move up"
                                                    >
                                                        <ArrowUp size={13} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleMoveProductType(index, 1)}
                                                        disabled={reorderingProductTypes || savingProductType || index === productTypes.length - 1}
                                                        className="p-1.5 rounded-md bg-white text-gray-600 hover:bg-slate-100 border border-tertiary/40 transition disabled:opacity-30"
                                                        title="Move down"
                                                    >
                                                        <ArrowDown size={13} />
                                                    </button>
                                                    {editingTypeId === type.id ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveEdit(type.id)}
                                                            disabled={savingProductType || !editingTypeName.trim()}
                                                            className="p-1.5 rounded-md bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-200 transition"
                                                            title="Save"
                                                        >
                                                            <Check size={13} />
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStartEdit(type)}
                                                            disabled={savingProductType || deletingProductTypeId === type.id}
                                                            className="p-1.5 rounded-md bg-slate-100 text-gray-600 hover:bg-slate-200 border border-tertiary/40 transition"
                                                            title="Edit"
                                                        >
                                                            <Edit size={13} />
                                                        </button>
                                                    )}
                                                    {/* <button
                                                        type="button"
                                                        onClick={() => handleDeleteProductType(type)}
                                                        disabled={deletingProductTypeId === type.id || savingProductType}
                                                        className="p-1.5 rounded-md bg-rose-50 text-rose-500 hover:bg-rose-100 border border-rose-200/60 transition"
                                                        title="Delete"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button> */}
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ) : (
                                <p className="py-3 text-center text-sm text-gray-500">No product types found.</p>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-3 border-t border-tertiary/30 bg-slate-50 px-6 py-4">
                            <button
                                type="button"
                                onClick={() => setProductTypeModal(false)}
                                className="rounded-lg px-4 py-2.5 text-sm font-bold text-gray-900 transition hover:bg-slate-200"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    )
}
