import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Edit, Trash2, X, Image as ImageIcon, ArrowUp, ArrowDown } from 'lucide-react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { app, storage } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';

const MAX_CATEGORY_IMAGE_BYTES = 50 * 1024;

export default function Category() {
    const { showToast } = useToast();
    const confirm = useConfirm();
    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const manageCategory = useMemo(() => httpsCallable(functions, 'manageCategory'), [functions]);
    const manageSubCategory = useMemo(() => httpsCallable(functions, 'manageSubCategory'), [functions]);
    const [categories, setCategories] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingCategory, setEditingCategory] = useState(null);
    const [categoryName, setCategoryName] = useState('');
    const [categoryStatus, setCategoryStatus] = useState(true);
    const [categoryImage, setCategoryImage] = useState(null);
    const [subCategoryInputs, setSubCategoryInputs] = useState([{ id: '', subCategoryName: '', status: true }]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [reordering, setReordering] = useState(false);
    const [draggedId, setDraggedId] = useState(null);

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
        loadCategories();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const openAddModal = () => {
        setEditingCategory(null);
        setCategoryName('');
        setCategoryStatus(true);
        setCategoryImage(null);
        setSubCategoryInputs([{ id: '', subCategoryName: '', status: true }]);
        setIsModalOpen(true);
    };

    const openEditModal = (category) => {
        setEditingCategory(category);
        setCategoryName(category.categoryName || '');
        setCategoryStatus(category.status !== false);
        setCategoryImage(null);
        setSubCategoryInputs(category.subCategory?.length
            ? [...category.subCategory]
                .sort((a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER))
                .map((item, idx) => ({
                    id: item.id || '',
                    subCategoryName: item.subCategoryName || '',
                    status: item.status !== false,
                    order: item.order ?? idx + 1,
                }))
            : [{ id: '', subCategoryName: '', status: true }]);
        setIsModalOpen(true);
    };

    const closeModal = () => {
        setIsModalOpen(false);
        setEditingCategory(null);
        setCategoryName('');
        setCategoryStatus(true);
        setCategoryImage(null);
        setSubCategoryInputs([{ id: '', subCategoryName: '', status: true }]);
    };

    const handleCategoryImageChange = (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (!file.type || !file.type.startsWith('image/')) {
            showToast('Please select a valid image file.', 'error');
            event.target.value = '';
            return;
        }
        if (file.size <= 0) {
            showToast('Selected image file is empty.', 'error');
            event.target.value = '';
            return;
        }
        if (file.size >= MAX_CATEGORY_IMAGE_BYTES) {
            showToast('Category image must be smaller than 50 KB.', 'error');
            event.target.value = '';
            return;
        }

        setCategoryImage(file);
        event.target.value = '';
    };

    const addSubCategoryInput = () => {
        setSubCategoryInputs(previous => [...previous, { id: '', subCategoryName: '', status: true }]);
    };

    const updateSubCategoryInput = (index, value) => {
        setSubCategoryInputs(previous => previous.map((item, itemIndex) => (
            itemIndex === index ? { ...item, subCategoryName: value } : item
        )));
    };

    const updateSubCategoryStatus = (index, status) => {
        setSubCategoryInputs(previous => previous.map((item, itemIndex) => (
            itemIndex === index ? { ...item, status } : item
        )));
    };

    const removeSubCategoryInput = (index) => {
        setSubCategoryInputs(previous => previous.filter((_, itemIndex) => itemIndex !== index));
    };

    const moveSubCategoryInput = (index, direction) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= subCategoryInputs.length) return;
        setSubCategoryInputs(previous => {
            const next = [...previous];
            const [moved] = next.splice(index, 1);
            next.splice(targetIndex, 0, moved);
            return next;
        });
    };

    const persistCategoryOrder = async (reorderedCategories, previousCategories) => {
        const updatedCategories = reorderedCategories.map((category, idx) => ({
            ...category,
            order: idx + 1,
        }));
        setCategories(updatedCategories);
        setReordering(true);
        try {
            const response = await manageCategory({
                action: 'reorder',
                fields: {
                    orders: updatedCategories.map(category => ({
                        id: category.id,
                        order: category.order,
                    })),
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to save category order.');
            }
            showToast('Category order updated.', 'success');
        } catch (error) {
            setCategories(previousCategories);
            showToast(error.message || 'Failed to update category order.', 'error');
        } finally {
            setReordering(false);
        }
    };

    const handleMoveCategory = async (index, direction) => {
        const targetIndex = index + direction;
        if (reordering || targetIndex < 0 || targetIndex >= categories.length) return;
        const previousCategories = [...categories];
        const reorderedCategories = [...categories];
        const [moved] = reorderedCategories.splice(index, 1);
        reorderedCategories.splice(targetIndex, 0, moved);
        await persistCategoryOrder(reorderedCategories, previousCategories);
    };

    const handleDragStart = (event, category) => {
        setDraggedId(category.id);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', category.id);
    };

    const handleDragOver = (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    };

    const handleDrop = async (event, targetCategory) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData('text/plain') || draggedId;
        const targetId = targetCategory.id;
        setDraggedId(null);
        if (!sourceId || sourceId === targetId || reordering) return;

        const previousCategories = [...categories];
        const reorderedCategories = [...categories];
        const sourceIndex = reorderedCategories.findIndex(item => item.id === sourceId);
        const targetIndex = reorderedCategories.findIndex(item => item.id === targetId);
        if (sourceIndex === -1 || targetIndex === -1) return;

        const [moved] = reorderedCategories.splice(sourceIndex, 1);
        reorderedCategories.splice(targetIndex, 0, moved);
        await persistCategoryOrder(reorderedCategories, previousCategories);
    };

    const handleSaveCategory = async (event) => {
        event.preventDefault();
        const subCategory = subCategoryInputs
            .filter(item => item.subCategoryName.trim())
            .map((item, idx) => ({
                ...(item.id ? { id: item.id } : {}),
                subCategoryName: item.subCategoryName.trim(),
                status: item.status !== false,
                order: idx + 1,
            }));

        if (subCategory.length === 0) {
            showToast('Add at least one subcategory.', 'error');
            return;
        }

        if (editingCategory) {
            try {
                const warnings = [];
                if (editingCategory.status !== false && categoryStatus === false) {
                    const catImpactRes = await manageCategory({
                        action: 'impact',
                        fields: { categoryId: editingCategory.id },
                    });
                    const catImpact = catImpactRes.data?.data || {};
                    if ((catImpact.subCategoryCount || 0) > 0 || (catImpact.productCount || 0) > 0) {
                        warnings.push(
                            `Disabling category "${categoryName.trim()}" will affect ${catImpact.subCategoryCount || 0} active subcategor${catImpact.subCategoryCount === 1 ? 'y' : 'ies'} and ${catImpact.productCount || 0} active product${catImpact.productCount === 1 ? '' : 's'}.`
                        );
                    }
                } else {
                    const oldSubs = Array.isArray(editingCategory.subCategory) ? editingCategory.subCategory : [];
                    const nextSubById = new Map(
                        subCategory.filter(item => item.id).map(item => [item.id, item])
                    );
                    const disabledOrRemovedSubs = oldSubs.filter(oldSub => {
                        if (!oldSub.id || oldSub.status === false) return false;
                        const nextSub = nextSubById.get(oldSub.id);
                        return !nextSub || nextSub.status === false;
                    });
                    if (disabledOrRemovedSubs.length > 0) {
                        const subImpacts = await Promise.all(
                            disabledOrRemovedSubs.map(sub =>
                                manageSubCategory({
                                    action: 'impact',
                                    fields: { subCategoryId: sub.id },
                                }).then(res => ({
                                    name: sub.subCategoryName,
                                    count: res.data?.data?.productCount || 0,
                                }))
                            )
                        );
                        const affectedSubs = subImpacts.filter(item => item.count > 0);
                        if (affectedSubs.length > 0) {
                            const totalAffected = affectedSubs.reduce((sum, item) => sum + item.count, 0);
                            const names = affectedSubs.map(item => `"${item.name}" (${item.count})`).join(', ');
                            warnings.push(
                                `Disabling/removing subcategor${affectedSubs.length === 1 ? 'y' : 'ies'} ${names} will affect ${totalAffected} active product${totalAffected === 1 ? '' : 's'}.`
                            );
                        }
                    }
                }
                if (warnings.length > 0) {
                    const ok = await confirm({
                        title: 'Catalog Visibility Warning',
                        message: `${warnings.join(' ')} Customers will miss these products until re-enabled or reassigned. An admin notification will also be logged.`,
                        confirmLabel: 'Save & Notify Admin',
                    });
                    if (!ok) return;
                }
            } catch (err) {
                console.warn('Unable to check category impact:', err);
            }
        }

        setSaving(true);
        try {
            let image = editingCategory?.image || '';
            if (categoryImage) {
                const imageRef = ref(storage, `categories/${crypto.randomUUID()}-${categoryImage.name}`);
                await uploadBytes(imageRef, categoryImage);
                image = await getDownloadURL(imageRef);
            }

            const response = await manageCategory({
                action: editingCategory ? 'update' : 'add',
                fields: {
                    ...(editingCategory ? { categoryId: editingCategory.id } : {}),
                    categoryName: categoryName.trim(),
                    status: categoryStatus,
                    image,
                    subCategory,
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to save category.');
            }
            showToast(response.data.message || 'Category saved successfully.', 'success');
            closeModal();
            await loadCategories();
        } catch (error) {
            console.error('Failed to save category:', error);
            showToast(error.message || 'Unable to save category.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteCategory = async (category) => {
        let impactNote = '';
        try {
            const impactRes = await manageCategory({
                action: 'impact',
                fields: { categoryId: category.id },
            });
            const impact = impactRes.data?.data || {};
            if ((impact.subCategoryCount || 0) > 0 || (impact.productCount || 0) > 0) {
                impactNote = ` This will affect ${impact.subCategoryCount || 0} active subcategor${impact.subCategoryCount === 1 ? 'y' : 'ies'} and ${impact.productCount || 0} active product${impact.productCount === 1 ? '' : 's'}.`;
            }
        } catch (err) {
            console.warn('Unable to check category impact:', err);
        }
        const ok = await confirm({
            title: 'Delete Category',
            message: `Are you sure you want to delete "${category.categoryName}"?${impactNote}`,
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        try {
            const response = await manageCategory({
                action: 'delete',
                fields: { categoryId: category.id },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to delete category.');
            }
            showToast(response.data.message || 'Category deleted successfully.', 'success');
            await loadCategories();
        } catch (error) {
            console.error('Failed to delete category:', error);
            showToast(error.message || 'Unable to delete category.', 'error');
        }
    };

    const filteredCategories = categories.filter(category =>
        (category.categoryName || '').toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="min-h-screen bg-white pb-10 page-container">
            <div className="mx-auto max-w-7xl space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                        Category Management
                    </h1>
                    <div className="flex flex-wrap gap-3">
                        <button type="button" onClick={openAddModal} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-secondary">
                            <Plus size={18} /> Add Category
                        </button>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="relative w-full sm:max-w-md">
                        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary/50" />
                        <input type="text" placeholder="Search categories..." value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 py-2.5 pl-10 pr-4 text-sm font-medium text-gray-900 outline-none placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                    </div>
                    <div className="text-sm font-bold text-gray-900">Total: {filteredCategories.length} Categories</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                    {loading ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">Loading categories...</p>
                    ) : filteredCategories.length === 0 ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">No categories found.</p>
                    ) : filteredCategories.map(category => {
                        const categoryIndex = categories.indexOf(category);
                        const isSearching = Boolean(searchQuery.trim());
                        const isActive = category.status !== false;
                        return (
                            <div
                                key={category.id}
                                draggable={!reordering && !isSearching}
                                onDragStart={(event) => handleDragStart(event, category)}
                                onDragOver={handleDragOver}
                                onDrop={(event) => handleDrop(event, category)}
                                onDragEnd={() => setDraggedId(null)}
                                className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md flex flex-col ${draggedId === category.id ? 'opacity-40' : ''
                                    } ${!isSearching && !reordering ? 'cursor-grab active:cursor-grabbing' : ''}`}
                            >
                                <div className="relative h-32 w-full overflow-hidden bg-slate-100">
                                    {category.image ? (
                                        <img src={category.image} alt={category.categoryName} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                                    ) : (
                                        <div className="flex h-full items-center justify-center text-secondary/40"><ImageIcon size={28} /></div>
                                    )}
                                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/20 to-transparent" />
                                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-bold text-gray-800 shadow-sm backdrop-blur-sm">
                                        <span>#{categoryIndex + 1}</span>
                                    </div>
                                </div>
                                <div className="flex flex-col px-3.5 py-2.5 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="truncate text-sm font-bold text-gray-900" title={category.categoryName}>
                                            {category.categoryName}
                                        </h3>
                                        <span
                                            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${isActive
                                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                                                : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                                                }`}
                                        >
                                            {isActive ? 'Active' : 'Inactive'}
                                        </span>
                                    </div>
                                    {category.subCategory?.length > 0 && (
                                        <div className="mt-2.5 border-t border-slate-100 pt-2">
                                            <p className="text-[11px] font-bold text-secondary/70 mb-1.5">Sub Categories ({category.subCategory.length})</p>
                                            <div className="flex flex-wrap gap-1">
                                                {[...category.subCategory]
                                                    .sort((a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER))
                                                    .slice(0, 3)
                                                    .map(item => (
                                                        <span key={item.id || item.subCategoryName} className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-gray-800">
                                                            {item.subCategoryName}
                                                        </span>
                                                    ))}
                                                {category.subCategory.length > 3 && (
                                                    <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary" title={category.subCategory.slice(3).map(item => item.subCategoryName).join(', ')}>
                                                        +{category.subCategory.length - 3} more
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                                <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 bg-slate-50/70 px-3 py-2">
                                    <div className="flex items-center gap-1">
                                        {!isSearching && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleMoveCategory(categoryIndex, -1)}
                                                    disabled={reordering || categoryIndex === 0}
                                                    aria-label={`Move ${category.categoryName} up`}
                                                    title="Move up"
                                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-gray-600 shadow-2xs transition hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                                                >
                                                    <ArrowUp size={13} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleMoveCategory(categoryIndex, 1)}
                                                    disabled={reordering || categoryIndex === categories.length - 1}
                                                    aria-label={`Move ${category.categoryName} down`}
                                                    title="Move down"
                                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-gray-600 shadow-2xs transition hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                                                >
                                                    <ArrowDown size={13} />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => openEditModal(category)}
                                            aria-label={`Edit ${category.categoryName}`}
                                            title="Edit"
                                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-gray-700 shadow-2xs transition hover:border-primary/40 hover:text-primary"
                                        >
                                            <Edit size={13} />
                                        </button>
                                        {/* <button
                                            type="button"
                                            onClick={() => handleDeleteCategory(category)}
                                            aria-label={`Delete ${category.categoryName}`}
                                            title="Delete"
                                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50/70 text-rose-600 shadow-2xs transition hover:bg-rose-100"
                                        >
                                            <Trash2 size={13} />
                                        </button> */}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/45 backdrop-blur-sm p-4">
                    <form onSubmit={handleSaveCategory} className="flex h-[620px] max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl">
                        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-6 py-3.5">
                            <div>
                                <h2 className="text-lg font-bold text-gray-900">{editingCategory ? 'Edit Category' : 'Add New Category'}</h2>
                                <p className="text-xs text-secondary/70">Configure category details, image, and subcategories.</p>
                            </div>
                            <button type="button" onClick={closeModal} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition hover:bg-slate-100"><X size={20} /></button>
                        </div>

                        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                                <div className="sm:col-span-2">
                                    <label htmlFor="categoryName" className="mb-1 block text-xs font-bold uppercase tracking-wider text-secondary/80">Category Name <span className="text-rose-500">*</span></label>
                                    <input id="categoryName" type="text" value={categoryName} onChange={event => setCategoryName(event.target.value)} required maxLength={150} placeholder="e.g. Coffee Beans" className="h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm font-medium text-gray-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-secondary/80">Status</label>
                                    <div className="flex h-[42px] items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5">
                                        <span className={`text-xs font-bold ${categoryStatus ? 'text-emerald-700' : 'text-slate-500'}`}>
                                            {categoryStatus ? 'Active' : 'Inactive'}
                                        </span>
                                        <label className="relative inline-flex cursor-pointer items-center">
                                            <input
                                                type="checkbox"
                                                checked={categoryStatus}
                                                onChange={event => setCategoryStatus(event.target.checked)}
                                                className="peer sr-only"
                                            />
                                            <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500" />
                                            <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                                        </label>
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-secondary/80">Category Image</label>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                    {editingCategory?.image && !categoryImage && (
                                        <img src={editingCategory.image} alt="Current category" className="h-24 w-28 shrink-0 rounded-xl border border-slate-200 object-cover" />
                                    )}
                                    <label className="flex h-24 flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-4 text-center transition hover:border-primary/60 hover:bg-primary/[0.02]">
                                        <ImageIcon size={18} className="mb-1 text-secondary" />
                                        <p className="max-w-full truncate text-xs font-bold text-gray-900">{categoryImage?.name || 'Click to upload image'}</p>
                                        <p className="mt-0.5 text-[11px] text-secondary/70">JPG, PNG or WEBP (Max under 50 KB)</p>
                                        <input type="file" className="sr-only" accept="image/*" onChange={handleCategoryImageChange} />
                                    </label>
                                </div>
                            </div>

                            <div>
                                <div className="mb-1.5 flex items-center justify-between">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80">Sub Categories <span className="text-rose-500">*</span></label>
                                    <button type="button" onClick={addSubCategoryInput} className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary transition hover:bg-primary/20"><Plus size={13} /> Add Sub Category</button>
                                </div>
                                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/40 p-2.5">
                                    {subCategoryInputs.map((item, index) => (
                                        <div key={item.id || index} className="flex items-center gap-1.5 rounded-lg bg-white p-1.5 shadow-2xs ring-1 ring-slate-200/70">
                                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600">
                                                {index + 1}
                                            </span>
                                            <input type="text" value={item.subCategoryName} onChange={event => updateSubCategoryInput(index, event.target.value)} placeholder="e.g. Coffee Beans" className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-sm font-medium text-gray-900 outline-none transition focus:border-primary focus:bg-white" />
                                            <button type="button" onClick={() => moveSubCategoryInput(index, -1)} disabled={index === 0} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-700 hover:bg-slate-100 hover:text-primary disabled:opacity-30" title="Move up"><ArrowUp size={14} /></button>
                                            <button type="button" onClick={() => moveSubCategoryInput(index, 1)} disabled={index === subCategoryInputs.length - 1} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-700 hover:bg-slate-100 hover:text-primary disabled:opacity-30" title="Move down"><ArrowDown size={14} /></button>
                                            <label className="relative inline-flex shrink-0 cursor-pointer items-center" title={item.status !== false ? 'Active' : 'Inactive'}>
                                                <input
                                                    type="checkbox"
                                                    checked={item.status !== false}
                                                    onChange={event => updateSubCategoryStatus(index, event.target.checked)}
                                                    className="peer sr-only"
                                                />
                                                <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500" />
                                                <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                                            </label>
                                            {/* <button type="button" onClick={() => removeSubCategoryInput(index)} disabled={subCategoryInputs.length === 1} className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-rose-500 hover:bg-rose-50 disabled:opacity-30" title="Remove sub category"><Trash2 size={14} /></button> */}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200/80 bg-slate-50 px-6 py-3.5">
                            <button type="button" onClick={closeModal} className="rounded-xl px-4 py-2 text-sm font-bold text-gray-700 transition hover:bg-slate-200">Cancel</button>
                            <button type="submit" disabled={saving} className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:opacity-60">
                                {saving ? 'Saving...' : editingCategory ? 'Save Changes' : 'Save Category'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
