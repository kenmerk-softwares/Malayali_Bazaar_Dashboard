import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Edit, Trash2, X, Image as ImageIcon, ArrowUp, ArrowDown } from 'lucide-react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { app, storage } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';

const MAX_BRAND_IMAGE_BYTES = 50 * 1024;

export default function Brand() {
    const { showToast } = useToast();
    const confirm = useConfirm();
    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const manageBrand = useMemo(() => httpsCallable(functions, 'manageBrand'), [functions]);
    const [brands, setBrands] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingBrand, setEditingBrand] = useState(null);
    const [brandName, setBrandName] = useState('');
    const [brandStatus, setBrandStatus] = useState(true);
    const [brandImage, setBrandImage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [reordering, setReordering] = useState(false);
    const [draggedId, setDraggedId] = useState(null);

    const loadBrands = async () => {
        setLoading(true);
        try {
            const response = await manageBrand({ action: 'list' });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to load brands.');
            }
            const sorted = [...(response.data.data || [])].sort(
                (a, b) => Number(a.order ?? Number.MAX_SAFE_INTEGER) - Number(b.order ?? Number.MAX_SAFE_INTEGER)
            );
            setBrands(sorted);
        } catch (error) {
            console.error('Failed to load brands:', error);
            showToast(error.message || 'Unable to load brands.', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadBrands();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const closeModal = () => {
        setIsModalOpen(false);
        setEditingBrand(null);
        setBrandName('');
        setBrandStatus(true);
        setBrandImage(null);
    };

    const openAddModal = () => {
        setEditingBrand(null);
        setBrandName('');
        setBrandStatus(true);
        setBrandImage(null);
        setIsModalOpen(true);
    };

    const openEditModal = (brand) => {
        setEditingBrand(brand);
        setBrandName(brand.brandName || '');
        setBrandStatus(brand.status !== false);
        setBrandImage(null);
        setIsModalOpen(true);
    };

    const handleBrandImageChange = (event) => {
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
        if (file.size >= MAX_BRAND_IMAGE_BYTES) {
            showToast('Brand image must be smaller than 50 KB.', 'error');
            event.target.value = '';
            return;
        }

        setBrandImage(file);
        event.target.value = '';
    };

    const handleSaveBrand = async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
            let image = editingBrand?.image || '';
            if (brandImage) {
                const imageRef = ref(storage, `brands/${crypto.randomUUID()}-${brandImage.name}`);
                await uploadBytes(imageRef, brandImage);
                image = await getDownloadURL(imageRef);
            }

            const response = await manageBrand({
                action: editingBrand ? 'update' : 'add',
                fields: {
                    ...(editingBrand ? { brandId: editingBrand.id } : {}),
                    brandName: brandName.trim(),
                    status: brandStatus,
                    image,
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to save brand.');
            }
            showToast(response.data.message || 'Brand saved successfully.', 'success');
            closeModal();
            await loadBrands();
        } catch (error) {
            console.error('Failed to save brand:', error);
            showToast(error.message || 'Unable to save brand.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteBrand = async (brand) => {
        const ok = await confirm({
            title: 'Delete Brand',
            message: `Are you sure you want to delete "${brand.brandName}"?`,
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        try {
            const response = await manageBrand({
                action: 'delete',
                fields: { brandId: brand.id },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to delete brand.');
            }
            showToast(response.data.message || 'Brand deleted successfully.', 'success');
            await loadBrands();
        } catch (error) {
            console.error('Failed to delete brand:', error);
            showToast(error.message || 'Unable to delete brand.', 'error');
        }
    };

    const persistBrandOrder = async (reorderedBrands, previousBrands) => {
        const updatedBrands = reorderedBrands.map((brand, idx) => ({
            ...brand,
            order: idx + 1,
        }));
        setBrands(updatedBrands);
        setReordering(true);
        try {
            const response = await manageBrand({
                action: 'reorder',
                fields: {
                    orders: updatedBrands.map(brand => ({
                        id: brand.id,
                        order: brand.order,
                    })),
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to save brand order.');
            }
            showToast('Brand order updated.', 'success');
        } catch (error) {
            setBrands(previousBrands);
            showToast(error.message || 'Failed to update brand order.', 'error');
        } finally {
            setReordering(false);
        }
    };

    const handleMoveBrand = async (index, direction) => {
        const targetIndex = index + direction;
        if (reordering || targetIndex < 0 || targetIndex >= brands.length) return;
        const previousBrands = [...brands];
        const reorderedBrands = [...brands];
        const [moved] = reorderedBrands.splice(index, 1);
        reorderedBrands.splice(targetIndex, 0, moved);
        await persistBrandOrder(reorderedBrands, previousBrands);
    };

    const handleDragStart = (event, brand) => {
        setDraggedId(brand.id);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', brand.id);
    };

    const handleDragOver = (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    };

    const handleDrop = async (event, targetBrand) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData('text/plain') || draggedId;
        const targetId = targetBrand.id;
        setDraggedId(null);
        if (!sourceId || sourceId === targetId || reordering) return;

        const previousBrands = [...brands];
        const reorderedBrands = [...brands];
        const sourceIndex = reorderedBrands.findIndex(item => item.id === sourceId);
        const targetIndex = reorderedBrands.findIndex(item => item.id === targetId);
        if (sourceIndex === -1 || targetIndex === -1) return;

        const [moved] = reorderedBrands.splice(sourceIndex, 1);
        reorderedBrands.splice(targetIndex, 0, moved);
        await persistBrandOrder(reorderedBrands, previousBrands);
    };

    const filteredBrands = brands.filter(brand =>
        (brand.brandName || '').toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="min-h-screen bg-white pb-10 page-container">
            <div className="mx-auto max-w-6xl space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-4">
                    <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                        Brand Management
                    </h1>
                    <div className="flex flex-wrap gap-3">
                        <button type="button" onClick={openAddModal} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-secondary">
                            <Plus size={18} /> Add Brand
                        </button>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="relative w-full sm:max-w-md">
                        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary/50" />
                        <input type="text" placeholder="Search brands..." value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 py-2.5 pl-10 pr-4 text-sm font-medium text-gray-900 outline-none placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                    </div>
                    <div className="text-sm font-bold text-gray-900">Total: {filteredBrands.length} Brands</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                    {loading ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">Loading brands...</p>
                    ) : filteredBrands.length === 0 ? (
                        <p className="col-span-full py-8 text-center text-sm text-gray-500">No brands found.</p>
                    ) : filteredBrands.map(brand => {
                        const brandIndex = brands.indexOf(brand);
                        const isSearching = Boolean(searchQuery.trim());
                        const isActive = brand.status !== false;
                        return (
                            <div
                                key={brand.id}
                                draggable={!reordering && !isSearching}
                                onDragStart={(event) => handleDragStart(event, brand)}
                                onDragOver={handleDragOver}
                                onDrop={(event) => handleDrop(event, brand)}
                                onDragEnd={() => setDraggedId(null)}
                                className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md flex flex-col ${draggedId === brand.id ? 'opacity-40' : ''
                                    } ${!isSearching && !reordering ? 'cursor-grab active:cursor-grabbing' : ''}`}
                            >
                                <div className="relative h-32 w-full overflow-hidden bg-slate-100">
                                    {brand.image ? (
                                        <img src={brand.image} alt={brand.brandName} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                                    ) : (
                                        <div className="flex h-full items-center justify-center text-secondary/40"><ImageIcon size={28} /></div>
                                    )}
                                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/20 to-transparent" />
                                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-bold text-gray-800 shadow-sm backdrop-blur-sm">
                                        <span>#{brandIndex + 1}</span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 flex-1">
                                    <h3 className="truncate text-sm font-bold text-gray-900" title={brand.brandName}>
                                        {brand.brandName}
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

                                <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 bg-slate-50/70 px-3 py-2">
                                    <div className="flex items-center gap-1">
                                        {!isSearching && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleMoveBrand(brandIndex, -1)}
                                                    disabled={reordering || brandIndex === 0}
                                                    aria-label={`Move ${brand.brandName} up`}
                                                    title="Move up"
                                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-gray-600 shadow-2xs transition hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                                                >
                                                    <ArrowUp size={13} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleMoveBrand(brandIndex, 1)}
                                                    disabled={reordering || brandIndex === brands.length - 1}
                                                    aria-label={`Move ${brand.brandName} down`}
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
                                            onClick={() => openEditModal(brand)}
                                            aria-label={`Edit ${brand.brandName}`}
                                            title="Edit"
                                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-gray-700 shadow-2xs transition hover:border-primary/40 hover:text-primary"
                                        >
                                            <Edit size={13} />
                                        </button>
                                        {/* <button
                                            type="button"
                                            onClick={() => handleDeleteBrand(brand)}
                                            aria-label={`Delete ${brand.brandName}`}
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
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-4">
                    <form onSubmit={handleSaveBrand} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
                        <div className="flex items-center justify-between border-b border-tertiary/30 px-6 py-4">
                            <h2 className="text-lg font-bold text-gray-900">{editingBrand ? 'Edit Brand' : 'Add New Brand'}</h2>
                            <button type="button" onClick={closeModal} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-slate-100"><X size={20} /></button>
                        </div>
                        <div className="px-6 py-6 space-y-5">
                            <div>
                                <label htmlFor="brandName" className="mb-1.5 block text-sm font-semibold text-gray-900">Brand Name <span className="text-rose-500">*</span></label>
                                <input id="brandName" type="text" placeholder="e.g. Nestlé" value={brandName} onChange={event => setBrandName(event.target.value)} required maxLength={150} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white" />
                            </div>
                            <div className="flex items-center justify-between rounded-xl border border-tertiary/40 bg-slate-50 px-4 py-2.5">
                                <span className="text-sm font-semibold text-gray-900">Status</span>
                                <label className="relative inline-flex cursor-pointer items-center">
                                    <input
                                        type="checkbox"
                                        checked={brandStatus}
                                        onChange={event => setBrandStatus(event.target.checked)}
                                        className="peer sr-only"
                                    />
                                    <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500" />
                                    <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
                                </label>
                            </div>
                            <div>
                                <label className="mb-1.5 block text-sm font-semibold text-gray-900">Brand Image</label>
                                {editingBrand?.image && !brandImage && <img src={editingBrand.image} alt="Current brand" className="mb-3 h-24 w-full rounded-lg object-cover" />}
                                <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-tertiary/60 bg-slate-50/70 p-4 text-center hover:border-primary/60">
                                    <ImageIcon size={20} className="mb-2 text-secondary" />
                                    <p className="text-sm font-bold text-gray-900">{brandImage?.name || 'Click to upload image'}</p>
                                    <p className="mt-1 text-xs text-secondary/70">JPG, PNG or WEBP (Max under 50 KB)</p>
                                    <input type="file" className="sr-only" accept="image/*" onChange={handleBrandImageChange} />
                                </label>
                            </div>
                        </div>
                        <div className="flex items-center justify-end gap-3 border-t border-tertiary/30 bg-slate-50 px-6 py-4">
                            <button type="button" onClick={closeModal} className="rounded-lg px-4 py-2.5 text-sm font-bold text-gray-900 hover:bg-slate-200">Cancel</button>
                            <button type="submit" disabled={saving} className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-bold text-white hover:bg-primary disabled:opacity-60">
                                {saving ? 'Saving...' : editingBrand ? 'Save Changes' : 'Save Brand'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
