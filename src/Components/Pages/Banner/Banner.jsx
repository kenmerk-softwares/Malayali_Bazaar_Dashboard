import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { app, storage } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import {
    Plus,
    Search,
    Edit,
    Trash2,
    X,
    ImagePlus,
    GripVertical
} from 'lucide-react';

const ASPECT_RATIO_PRESETS = [
    { label: 'Desktop (4.5:1)', value: 4.5 / 1 },
    { label: 'Mobile (21:9)', value: 21 / 9 },
    { label: 'Square (1:1)', value: 1 }
];

const BANNER_RATIO_CONFIG = {
    website: {
        banner_1: { label: '16:9', value: 16 / 9 },
        banner_2: { label: '88:31', value: 88 / 31 },
        banner_3: { label: '2.5:1', value: 2.5 / 1 },
    },
    app: {
        banner_1: { label: '16:9', value: 16 / 9 },
        banner_2: { label: '88:31', value: 88 / 31 },
        banner_3: { label: '21:9', value: 21 / 9 },
    }
};

const BANNER_SECTION_OPTIONS = [
    { value: 'banner_1', label: 'Banner 1', webratio: '16:9', appratio: '16:9' },
    { value: 'banner_2', label: 'Banner 2', webratio: '88:31', appratio: '88:31' },
    { value: 'banner_3', label: 'Banner 3', webratio: '', appratio: '' },
];

const INITIAL_FORM_DATA = {
    desktop_img_url: '',
    mobile_img_url: '',
    title: '',
    subtitle: '',
    date: '',
    linkText: '',
    link: '',
    type: 'blank',
    platform: 'website',
    whatsapp_number: '',
    whatsappMessage: '',
    title_color: '#ffffff',
    subtitle_color: '#f8fafc',
    tag_color: '#ffffff',
    tag_bg_color: '#ffffff26',
    btn_color: '#1e293b',
    btn_bg_color: '#ffffff',
    bannerSection: 'banner_1',
    status: true,
};

export default function Banner() {
    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const manageBanner = useMemo(
        () => httpsCallable(functions, 'manageBanner'),
        [functions]
    );
    const { showToast } = useToast();
    const confirm = useConfirm();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingBannerId, setEditingBannerId] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [banners, setBanners] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [desktopImageFile, setDesktopImageFile] = useState(null);
    const [isReordering, setIsReordering] = useState(false);
    const [draggedBanner, setDraggedBanner] = useState(null);
    const [dragOverId, setDragOverId] = useState(null);

    const [cropImageSrc, setCropImageSrc] = useState(null);
    const [zoom, setZoom] = useState(1);
    const [aspect, setAspect] = useState(4.5 / 1);

    const desktopFileInputRef = useRef(null);
    // const mobileFileInputRef = useRef(null);

    const [formData, setFormData] = useState(INITIAL_FORM_DATA);

    const loadBanners = useCallback(async () => {
        setIsLoading(true);
        try {
            const response = await manageBanner({ action: 'list' });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to load banners.');
            }
            setBanners((response.data.data || []).map(banner => {
                const resolvedSection = banner.bannerSection || 'banner_1';

                return {
                    ...banner,
                    id: banner.bannerId,
                    desktop_img_url: banner.image || banner.desktop_img_url || '',
                    title: banner.title || '',
                    subtitle: banner.subtitle || '',
                    platform: banner.platform || 'website',
                    order: Number(banner.order) || 0,
                    whatsapp_number: banner.whatsappNo || banner.whatsapp_number || '',
                    whatsappMessage: banner.whatsappMessage || '',
                    bannerSection: resolvedSection,
                    status: banner.status ?? true,
                };
            }));
        } catch (error) {
            console.error('Failed to load banners:', error);
            showToast(error.message || 'Unable to load banners.', 'error');
        } finally {
            setIsLoading(false);
        }
    }, [manageBanner, showToast]);

    useEffect(() => {
        loadBanners();
    }, [loadBanners]);

    const handleCloseModal = () => {
        if (formData.desktop_img_url && formData.desktop_img_url.startsWith('blob:')) {
            URL.revokeObjectURL(formData.desktop_img_url);
        }
        setIsModalOpen(false);
        setEditingBannerId(null);
        setCropImageSrc(null);
        setDesktopImageFile(null);
        setFormData(INITIAL_FORM_DATA);
    };

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const handleDesktopImageChange = (e) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            if (formData.desktop_img_url && formData.desktop_img_url.startsWith('blob:')) {
                URL.revokeObjectURL(formData.desktop_img_url);
            }
            setDesktopImageFile(file);
            setFormData(prev => ({ ...prev, desktop_img_url: URL.createObjectURL(file) }));
        }
    };

    const websiteRatioConfig =
        BANNER_RATIO_CONFIG.website[formData.bannerSection] ||
        BANNER_RATIO_CONFIG.website.banner_1;
    const appRatioConfig =
        BANNER_RATIO_CONFIG.app[formData.bannerSection] ||
        BANNER_RATIO_CONFIG.app.banner_1;
    const currentRatioConfig = formData.platform === 'app' ? appRatioConfig : websiteRatioConfig;

    const handleAdjustDesktopCrop = () => {
        setAspect(currentRatioConfig.value);
        setCropImageSrc(formData.desktop_img_url);
    };

    const handleApplyCrop = () => {
        setCropImageSrc(null);
    };

    const handleSubmit = async () => {
        setIsSaving(true);
        try {
            let image = formData.desktop_img_url;
            if (desktopImageFile) {
                const imageRef = ref(storage, `banners/${crypto.randomUUID()}-${desktopImageFile.name}`);
                await uploadBytes(imageRef, desktopImageFile);
                image = await getDownloadURL(imageRef);
            }
            if (!image) {
                throw new Error('Please upload a desktop banner image.');
            }

            const targetSection = formData.bannerSection || 'banner_1';
            const targetPlatform = formData.platform || 'website';
            const maxOrder = banners
                .filter(
                    banner =>
                        (banner.bannerSection || 'banner_1') === targetSection &&
                        (banner.platform || 'website') === targetPlatform
                )
                .reduce((max, banner) => Math.max(max, Number(banner.order) || 0), 0);

            const fields = {
                // tag: formData.tag,
                title: formData.title,
                subtitle: formData.subtitle,
                date: formData.date,
                linkText: formData.linkText,
                link: formData.link,
                ...(!editingBannerId ? { order: maxOrder + 1 } : {}),
                type: formData.type,
                platform: targetPlatform,
                whatsappNo: formData.whatsapp_number,
                whatsappMessage: formData.whatsappMessage,
                bannerSection: targetSection,
                status: Boolean(formData.status),
                image,
            };
            const response = await manageBanner({
                action: editingBannerId ? 'update' : 'add',
                fields: {
                    ...(editingBannerId ? { bannerId: editingBannerId } : {}),
                    ...fields,
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to save banner.');
            }

            showToast(response.data.message || 'Banner saved successfully.', 'success');
            handleCloseModal();
            await loadBanners();
        } catch (error) {
            console.error('Failed to save banner:', error);
            showToast(error.message || 'Unable to save banner.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (banner) => {
        const ok = await confirm({
            title: 'Delete Banner',
            message: `Delete banner "${banner.title || 'Untitled'}"?`,
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        try {
            const response = await manageBanner({
                action: 'delete',
                fields: { bannerId: banner.id },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to delete banner.');
            }
            showToast(response.data.message || 'Banner deleted successfully.', 'success');
            await loadBanners();
        } catch (error) {
            console.error('Failed to delete banner:', error);
            showToast(error.message || 'Unable to delete banner.', 'error');
        }
    };

    const toggleVisibility = async (banner) => {
        try {
            const response = await manageBanner({
                action: 'update',
                fields: {
                    bannerId: banner.id,
                    status: !banner.status,
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Unable to update banner status.');
            }
            await loadBanners();
        } catch (error) {
            console.error('Failed to update banner status:', error);
            showToast(error.message || 'Unable to update banner status.', 'error');
        }
    };

    const filteredBanners = banners.filter(banner => (
        [banner.title, banner.subtitle]
            .some(value => String(value || '').toLowerCase().includes(searchTerm.trim().toLowerCase()))
    ));

    const bannerGroups = useMemo(() => {
        const groupedMap = new Map();

        filteredBanners.forEach((banner) => {
            const sectionValue = banner.bannerSection || 'banner_1';
            const platformValue = banner.platform === 'app' ? 'app' : 'website';
            const key = `${sectionValue}__${platformValue}`;

            if (!groupedMap.has(key)) {
                const sectionOption = BANNER_SECTION_OPTIONS.find(opt => opt.value === sectionValue);
                const ratioLabel =
                    BANNER_RATIO_CONFIG[platformValue]?.[sectionValue]?.label || '';
                groupedMap.set(key, {
                    key,
                    sectionValue,
                    sectionLabel: sectionOption?.label || sectionValue,
                    platformValue,
                    platformLabel: platformValue === 'app' ? 'App' : 'Website',
                    ratioLabel,
                    items: [],
                });
            }

            groupedMap.get(key).items.push(banner);
        });

        const sectionOrder = BANNER_SECTION_OPTIONS.map(opt => opt.value);
        const platformOrder = ['website', 'app'];

        return Array.from(groupedMap.values())
            .map(group => ({
                ...group,
                items: [...group.items].sort((a, b) => {
                    const orderA = Number(a.order) > 0 ? Number(a.order) : Number.MAX_SAFE_INTEGER;
                    const orderB = Number(b.order) > 0 ? Number(b.order) : Number.MAX_SAFE_INTEGER;
                    return orderA - orderB;
                }),
            }))
            .sort((a, b) => {
                const sIdxA = sectionOrder.indexOf(a.sectionValue);
                const sIdxB = sectionOrder.indexOf(b.sectionValue);
                const normSA = sIdxA === -1 ? Number.MAX_SAFE_INTEGER : sIdxA;
                const normSB = sIdxB === -1 ? Number.MAX_SAFE_INTEGER : sIdxB;
                if (normSA !== normSB) return normSA - normSB;
                if (a.sectionValue !== b.sectionValue) {
                    return a.sectionValue.localeCompare(b.sectionValue);
                }
                return platformOrder.indexOf(a.platformValue) - platformOrder.indexOf(b.platformValue);
            });
    }, [filteredBanners]);

    const persistSectionOrder = async (reorderedGroupItems, previousBanners) => {
        const updatedOrdersMap = new Map(
            reorderedGroupItems.map((banner, idx) => [banner.id, idx + 1])
        );

        setBanners(prev =>
            prev.map(banner =>
                updatedOrdersMap.has(banner.id)
                    ? { ...banner, order: updatedOrdersMap.get(banner.id) }
                    : banner
            )
        );
        setIsReordering(true);

        try {
            const response = await manageBanner({
                action: 'reorder',
                fields: {
                    orders: reorderedGroupItems.map((banner, idx) => ({
                        id: banner.id,
                        order: idx + 1,
                    })),
                },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to update banner order.');
            }
            showToast('Banner order updated.', 'success');
        } catch (error) {
            setBanners(previousBanners);
            showToast(error.message || 'Failed to update banner order.', 'error');
        } finally {
            setIsReordering(false);
        }
    };

    const handleDragStart = (event, banner, groupKey) => {
        if (isReordering) return;
        setDraggedBanner({ id: banner.id, groupKey });
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', banner.id);
    };

    const handleDragOver = (event, targetBannerId, groupKey) => {
        if (!draggedBanner || draggedBanner.groupKey !== groupKey) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (dragOverId !== targetBannerId) {
            setDragOverId(targetBannerId);
        }
    };

    const handleDrop = async (event, targetBanner, groupKey, groupItems) => {
        event.preventDefault();
        setDragOverId(null);
        if (!draggedBanner || draggedBanner.groupKey !== groupKey || draggedBanner.id === targetBanner.id) {
            setDraggedBanner(null);
            return;
        }

        const fromIndex = groupItems.findIndex(item => item.id === draggedBanner.id);
        const toIndex = groupItems.findIndex(item => item.id === targetBanner.id);
        setDraggedBanner(null);
        if (fromIndex === -1 || toIndex === -1) return;

        const previousBanners = [...banners];
        const reorderedItems = [...groupItems];
        const [moved] = reorderedItems.splice(fromIndex, 1);
        reorderedItems.splice(toIndex, 0, moved);

        await persistSectionOrder(reorderedItems, previousBanners);
    };

    const handleDragEnd = () => {
        setDraggedBanner(null);
        setDragOverId(null);
    };

    return (
        <div className="min-h-screen bg-white pb-6 page-container">
            <div className="mx-auto w-full max-w-[1500px] space-y-4 pt-2">

                {/* Header Section */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className='text-left'>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Banners</h1>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <button
                            onClick={() => {
                                setFormData(INITIAL_FORM_DATA);
                                setEditingBannerId(null);
                                setDesktopImageFile(null);
                                setIsModalOpen(true);
                            }}
                            className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-secondary focus:outline-none focus:ring-4 focus:ring-primary/20"
                        >
                            <Plus size={18} />
                            Add Banner
                        </button>
                    </div>
                </div>

                {/* Toolbar */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-tertiary/40 bg-white px-4 py-2.5 shadow-sm">
                    <div className="relative w-full sm:max-w-md">
                        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-secondary/50" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={event => setSearchTerm(event.target.value)}
                            placeholder="Search banners..."
                            className="w-full rounded-lg border border-tertiary/60 bg-slate-50 py-2 pl-10 pr-4 text-sm font-medium text-gray-900 outline-none transition-colors placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                        />
                    </div>
                    <div className="text-sm font-bold text-gray-900">
                        Total: {banners.length} Banners
                    </div>
                </div>

                {/* Banners Grid */}
                {isLoading ? (
                    <div className="rounded-xl border border-tertiary/40 bg-white px-6 py-12 text-center text-sm text-secondary/70">
                        Loading banners...
                    </div>
                ) : filteredBanners.length === 0 ? (
                    <div className="rounded-xl border border-tertiary/40 bg-white px-6 py-12 text-center text-sm text-secondary/70">
                        {searchTerm ? 'No banners match your search.' : 'No banners have been added yet.'}
                    </div>
                ) : (
                    <div className="space-y-4">
                        {bannerGroups.map((group) => (
                            <section
                                key={group.key}
                                className="rounded-2xl border border-tertiary/40 bg-slate-50/50 p-3.5 space-y-3"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-tertiary/30 pb-2">
                                    <div className="flex flex-wrap items-center gap-2.5">
                                        <h2 className="text-lg font-bold text-gray-900">
                                            {group.sectionLabel}
                                        </h2>
                                        <span
                                            className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
                                                group.platformValue === 'app'
                                                    ? 'bg-indigo-100 text-indigo-700'
                                                    : 'bg-primary/10 text-primary'
                                            }`}
                                        >
                                            {group.platformLabel}
                                        </span>
                                        {group.ratioLabel && (
                                            <span className="inline-flex items-center rounded-md bg-white px-2.5 py-0.5 text-xs font-semibold text-gray-600 border border-tertiary/50">
                                                Ratio: {group.ratioLabel}
                                            </span>
                                        )}
                                        <span className="inline-flex items-center rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-gray-700 border border-tertiary/40">
                                            {group.items.length} {group.items.length === 1 ? 'Banner' : 'Banners'}
                                        </span>
                                    </div>
                                    
                                </div>

                                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-4">
                                    {group.items.map((banner, index) => {
                                        const isDragging = draggedBanner?.id === banner.id;
                                        const isDragOver = dragOverId === banner.id && draggedBanner?.groupKey === group.key;

                                        return (
                                            <div
                                                key={banner.id}
                                                draggable={!isReordering}
                                                onDragStart={(e) => handleDragStart(e, banner, group.key)}
                                                onDragOver={(e) => handleDragOver(e, banner.id, group.key)}
                                                onDrop={(e) => handleDrop(e, banner, group.key, group.items)}
                                                onDragEnd={handleDragEnd}
                                                className={`group relative overflow-hidden rounded-2xl border bg-white shadow-sm transition-all flex flex-col cursor-grab active:cursor-grabbing ${
                                                    isDragging
                                                        ? 'opacity-50 border-primary'
                                                        : isDragOver
                                                            ? 'border-primary ring-2 ring-primary/30 shadow-md'
                                                            : 'border-tertiary/40 hover:shadow-lg hover:border-tertiary/60'
                                                }`}
                                            >
                                                {/* Banner Image */}
                                                <div className="relative h-24 w-full overflow-hidden bg-slate-100">
                                                    <img
                                                        src={banner.desktop_img_url}
                                                        alt={banner.title}
                                                        className={`h-full w-full object-cover transition-transform duration-700 group-hover:scale-105 ${!banner.status ? 'grayscale opacity-70' : ''}`}
                                                    />
                                                    <div className="absolute inset-0 bg-black/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

                                                    <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-lg bg-white/95 px-2.5 py-1 text-xs font-bold text-gray-800 shadow backdrop-blur">
                                                        <GripVertical size={14} className="text-secondary" />
                                                        <span>#{index + 1}</span>
                                                    </div>

                                                    <div className="absolute top-3 right-3 flex gap-2 opacity-100 transition-all duration-300 translate-y-2 group-hover:translate-y-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setFormData({
                                                                    ...INITIAL_FORM_DATA,
                                                                    ...banner,
                                                                    desktop_img_url: banner.desktop_img_url || banner.image || '',
                                                                    title: banner.title || '',
                                                                    subtitle: banner.subtitle || '',
                                                                    platform: banner.platform || 'website',
                                                                    whatsapp_number: banner.whatsapp_number || banner.whatsappNo || '',
                                                                    whatsappMessage: banner.whatsappMessage || '',
                                                                    bannerSection: banner.bannerSection || 'banner_1',
                                                                });
                                                                setEditingBannerId(banner.id);
                                                                setDesktopImageFile(null);
                                                                setIsModalOpen(true);
                                                            }}
                                                            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/95 text-gray-900 shadow-lg backdrop-blur transition hover:bg-white hover:text-primary focus:outline-none"
                                                        >
                                                            <Edit size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDelete(banner)}
                                                            title="Delete banner"
                                                            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/95 text-rose-500 shadow-lg backdrop-blur transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Card Body */}
                                                <div className="flex flex-col px-3.5 py-2.5 flex-1 bg-white">
                                                    <div className="flex items-start justify-between gap-4">
                                                        <div>
                                                            <h3 className="text-lg font-bold text-gray-900">{banner.title || 'Untitled Banner'}</h3>
                                                            {banner.subtitle && (
                                                                <p className="mt-0.5 text-xs text-secondary line-clamp-1">{banner.subtitle}</p>
                                                            )}
                                                        </div>

                                                        <label className="relative inline-flex items-center cursor-pointer mt-1">
                                                            <input
                                                                type="checkbox"
                                                                className="sr-only peer"
                                                                checked={Boolean(banner.status)}
                                                                onChange={() => toggleVisibility(banner)}
                                                            />
                                                            <div className="h-6 w-11 rounded-full bg-slate-200 shadow-inner peer-focus:outline-none peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                                                        </label>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        ))}
                    </div>
                )}
            </div>

            {/* Banner Form Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200" onClick={handleCloseModal}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[1072px] overflow-hidden animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                        <div className="px-6 py-4 border-b border-tertiary/30 flex items-center justify-between bg-slate-50">
                            <h3 className="text-lg font-bold text-gray-900">{editingBannerId ? 'Edit Banner' : 'Add New Banner'}</h3>
                            <button
                                className="text-secondary hover:text-gray-900 p-1.5 rounded-lg hover:bg-slate-200 transition-colors"
                                onClick={handleCloseModal}
                                type="button"
                                disabled={isSaving}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto" style={{ opacity: isSaving ? 0.6 : 1, pointerEvents: isSaving ? 'none' : 'auto' }}>
                            {cropImageSrc ? (
                                <div className="space-y-6">
                                    <div className="relative flex w-full h-[228px] items-center justify-center bg-slate-900 rounded-xl overflow-hidden border border-slate-200">
                                        <img
                                            src={cropImageSrc}
                                            alt="Banner crop preview"
                                            style={{ aspectRatio: String(aspect), transform: `scale(${zoom})` }}
                                            className="max-h-full w-full object-cover transition-transform duration-150"
                                        />
                                    </div>

                                    {/* Aspect Ratio Selector */}
                                    <div className="space-y-2">
                                        <label className="block text-xs font-semibold text-gray-900 uppercase tracking-wider">Aspect Ratio</label>
                                        <div className="flex flex-wrap gap-2">
                                            {ASPECT_RATIO_PRESETS.map((preset) => (
                                                <button
                                                    key={preset.label}
                                                    type="button"
                                                    onClick={() => setAspect(preset.value)}
                                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${aspect === preset.value
                                                        ? 'bg-primary border-primary text-white shadow-sm'
                                                        : 'bg-white border-tertiary/60 text-gray-900 hover:bg-slate-50'
                                                        }`}
                                                >
                                                    {preset.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Zoom Slider */}
                                    <div className="space-y-2">
                                        <div className="flex justify-between text-xs font-semibold text-gray-900 uppercase tracking-wider">
                                            <span>Zoom</span>
                                            <span>{Math.round(zoom * 100)}%</span>
                                        </div>
                                        <input
                                            type="range"
                                            min={1}
                                            max={3}
                                            step={0.1}
                                            value={zoom}
                                            onChange={(e) => setZoom(parseFloat(e.target.value))}
                                            className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-primary"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="grid grid-cols-1 gap-6">
                                        {/* Banner Image Slot */}
                                        <div className="space-y-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <label className="block text-sm font-semibold text-gray-900">
                                                    {formData.platform === 'app' ? 'App Banner Image' : 'Website Banner Image'}{' '}
                                                    <span className="text-rose-500">*</span>
                                                </label>
                                                <span className="text-xs font-semibold text-primary">
                                                    Recommended Ratio: {currentRatioConfig.label}
                                                </span>
                                            </div>
                                            {formData.desktop_img_url ? (
                                                <div className="space-y-3">
                                                    <div
                                                        className="relative w-full max-h-64 rounded-xl overflow-hidden border border-tertiary/60 shadow-sm"
                                                        style={{ aspectRatio: String(currentRatioConfig.value) }}
                                                    >
                                                        <img
                                                            src={formData.desktop_img_url}
                                                            alt="banner preview"
                                                            className="w-full h-full object-cover"
                                                        />
                                                    </div>
                                                    <div className="flex gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => desktopFileInputRef.current?.click()}
                                                            className="flex-1 py-2 rounded-lg text-xs font-bold border border-tertiary/60 bg-white text-gray-900 shadow-sm hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                                        >
                                                            <ImagePlus size={14} />
                                                            Change
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={handleAdjustDesktopCrop}
                                                            className="flex-1 py-2 rounded-lg text-xs font-bold border border-tertiary/60 bg-white text-gray-900 shadow-sm hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                                        >
                                                            <Edit size={14} />
                                                            Crop
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div
                                                    className="border-2 border-dashed border-tertiary/60 rounded-xl p-6 text-center cursor-pointer hover:bg-primary/5 hover:border-primary/60 transition-colors w-full max-h-64 flex flex-col items-center justify-center gap-1 text-secondary"
                                                    style={{ aspectRatio: String(currentRatioConfig.value) }}
                                                    onClick={() => desktopFileInputRef.current?.click()}
                                                >
                                                    <ImagePlus size={28} className="text-secondary/70 mb-1" />
                                                    <span className="text-xs font-bold text-gray-900">
                                                        Upload {formData.platform === 'app' ? 'App' : 'Website'} Banner
                                                    </span>
                                                    <span className="text-[10px] font-semibold">
                                                        ({currentRatioConfig.label} ratio)
                                                    </span>
                                                </div>
                                            )}
                                            <input
                                                ref={desktopFileInputRef}
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={handleDesktopImageChange}
                                            />
                                        </div>

                                        {/* Mobile Image Slot */}
                                        {/* <div className="space-y-2">
                                            <label className="block text-sm font-semibold text-gray-900">
                                                Mobile Banner Image
                                            </label>
                                            {formData.mobile_img_url ? (
                                                <div className="space-y-3">
                                                    <div className="relative w-full aspect-[21/9] rounded-xl overflow-hidden border border-tertiary/60 shadow-sm">
                                                        <img
                                                            src={formData.mobile_img_url}
                                                            alt="mobile preview"
                                                            className="w-full h-full object-cover"
                                                        />
                                                    </div>
                                                    <div className="flex gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => mobileFileInputRef.current?.click()}
                                                            className="flex-1 py-2 rounded-lg text-xs font-bold border border-tertiary/60 bg-white text-gray-900 shadow-sm hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                                        >
                                                            <ImagePlus size={14} />
                                                            Change
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={handleAdjustMobileCrop}
                                                            className="flex-1 py-2 rounded-lg text-xs font-bold border border-tertiary/60 bg-white text-gray-900 shadow-sm hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                                        >
                                                            <Edit size={14} />
                                                            Crop
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div
                                                    className="border-2 border-dashed border-tertiary/60 rounded-xl p-6 text-center cursor-pointer hover:bg-primary/5 hover:border-primary/60 transition-colors w-full aspect-[21/9] flex flex-col items-center justify-center gap-1 text-secondary"
                                                    onClick={() => mobileFileInputRef.current?.click()}
                                                >
                                                    <ImagePlus size={28} className="text-secondary/70 mb-1" />
                                                    <span className="text-xs font-bold text-gray-900">Upload Mobile Banner</span>
                                                    <span className="text-[10px] font-semibold">(21:9 or custom)</span>
                                                </div>
                                            )}
                                            <input
                                                ref={mobileFileInputRef}
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={handleMobileImageChange}
                                            />
                                        </div> */}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Title</label>
                                            <input type="text" name="title" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" placeholder="e.g. Buy 5 Save 5%" value={formData.title} onChange={handleChange} />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Subtitle</label>
                                            <input type="text" name="subtitle" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" placeholder="e.g. Discounts" value={formData.subtitle} onChange={handleChange} />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Date / Info</label>
                                            <input type="text" name="date" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" placeholder="e.g. Valid till 30th June" value={formData.date} onChange={handleChange} />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Link Text</label>
                                            <input type="text" name="linkText" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" placeholder="e.g. Shop Now" value={formData.linkText} onChange={handleChange} />
                                        </div>
                                    </div>



                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Link</label>
                                            <input
                                                type="url"
                                                name="link"
                                                className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                                placeholder="https://example.com"
                                                value={formData.link}
                                                onChange={handleChange}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Type</label>
                                            <select
                                                name="type"
                                                value={formData.type}
                                                onChange={handleChange}
                                                className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                            >
                                                <option value="blank">Blank</option>
                                                <option value="link">Link</option>
                                                <option value="whatsapp">WhatsApp</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">Platform</label>
                                            <select
                                                name="platform"
                                                value={formData.platform}
                                                onChange={handleChange}
                                                className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                            >
                                                <option value="website">Website</option>
                                                <option value="app">App</option>
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">WhatsApp Number</label>
                                            <input
                                                type="tel"
                                                name="whatsapp_number"
                                                className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 disabled:opacity-50"
                                                placeholder="+4915123456789"
                                                value={formData.whatsapp_number}
                                                maxLength={18}
                                                disabled={formData.type !== 'whatsapp'}
                                                onChange={(e) => {
                                                    const cleaned = e.target.value.replace(/[^\d+]/g, '');
                                                    const normalized = cleaned.startsWith('+')
                                                        ? `+${cleaned.slice(1).replace(/\+/g, '')}`
                                                        : cleaned.replace(/\+/g, '');
                                                    handleChange({ target: { name: 'whatsapp_number', value: normalized, type: 'tel' } });
                                                }}
                                            />
                                        </div>
                                    </div>

                                    {formData.type === 'whatsapp' && (
                                        <div>
                                            <label className="block text-sm font-semibold text-gray-900 mb-2">WhatsApp Message</label>
                                            <input
                                                type="text"
                                                name="whatsappMessage"
                                                className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-4 py-2.5 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                                placeholder="e.g. Hi, I'm interested!"
                                                value={formData.whatsappMessage}
                                                onChange={handleChange}
                                            />
                                        </div>
                                    )}

                                    {/* Banner Section Select */}
                                    <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="space-y-1.5">
                                            <label htmlFor="bannerSection" className="block text-sm font-bold text-gray-900">
                                                Banner Section
                                            </label>
                                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                                <span
                                                    className={`inline-flex items-center rounded-md px-2 py-0.5 font-semibold border ${formData.platform !== 'app'
                                                        ? 'bg-primary text-white border-primary'
                                                        : 'bg-white text-gray-700 border-tertiary/60'
                                                        }`}
                                                >
                                                    Web Ratio: {websiteRatioConfig.label}
                                                </span>
                                                <span
                                                    className={`inline-flex items-center rounded-md px-2 py-0.5 font-semibold border ${formData.platform === 'app'
                                                        ? 'bg-primary text-white border-primary'
                                                        : 'bg-white text-gray-700 border-tertiary/60'
                                                        }`}
                                                >
                                                    App Ratio: {appRatioConfig.label}
                                                </span>
                                            </div>
                                        </div>
                                        <select
                                            id="bannerSection"
                                            name="bannerSection"
                                            value={formData.bannerSection}
                                            onChange={handleChange}
                                            className="w-full sm:w-56 rounded-lg border border-tertiary/60 bg-white px-4 py-2.5 text-sm font-bold text-gray-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10"
                                        >
                                            {BANNER_SECTION_OPTIONS.map((option) => (
                                                <option key={option.value} value={option.value}>
                                                    {option.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Color Styling */}
                                    {/* <div className="bg-slate-50 p-5 rounded-xl border border-tertiary/40 space-y-4">
                                        <h4 className="text-sm font-bold text-gray-900">Banner Colors Styling</h4>
                                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                                            {[
                                                { label: 'Title Color', name: 'title_color' },
                                                { label: 'Subtitle Color', name: 'subtitle_color' },
                                                { label: 'Tag Color', name: 'tag_color' },
                                                { label: 'Tag BG', name: 'tag_bg_color' },
                                                { label: 'Button Color', name: 'btn_color' },
                                                { label: 'Button BG', name: 'btn_bg_color' }
                                            ].map(colorField => (
                                                <div key={colorField.name}>
                                                    <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-2">
                                                        {colorField.label}
                                                    </label>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="color"
                                                            name={colorField.name}
                                                            className="w-10 h-10 p-0.5 rounded-lg border border-tertiary/60 cursor-pointer bg-white"
                                                            value={formData[colorField.name]}
                                                            onChange={handleChange}
                                                        />
                                                        <span className="text-[10px] font-bold uppercase text-gray-900">{formData[colorField.name]}</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div> */}
                                </>
                            )}
                        </div>

                        {cropImageSrc ? (
                            <div className="px-6 py-4 bg-slate-50 border-t border-tertiary/30 flex items-center justify-end gap-3">
                                <button
                                    className="rounded-lg px-4 py-2.5 text-sm font-bold text-gray-900 bg-white border border-tertiary/60 transition hover:bg-slate-100 shadow-sm"
                                    onClick={() => setCropImageSrc(null)}
                                    type="button"
                                >
                                    Cancel Crop
                                </button>
                                <button
                                    className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-primary"
                                    onClick={handleApplyCrop}
                                    type="button"
                                >
                                    Apply Crop
                                </button>
                            </div>
                        ) : (
                            <div className="px-6 py-4 bg-slate-50 border-t border-tertiary/30 flex items-center justify-end gap-3">
                                <button
                                    className="rounded-lg px-4 py-2.5 text-sm font-bold text-gray-900 transition hover:bg-slate-200"
                                    onClick={handleCloseModal}
                                    disabled={isSaving}
                                    type="button"
                                >
                                    Cancel
                                </button>
                                <button
                                    className="flex items-center gap-2 rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-primary active:scale-95 disabled:bg-slate-300 disabled:text-slate-500"
                                    onClick={handleSubmit}
                                    disabled={(!formData.desktop_img_url && !formData.mobile_img_url) || isSaving}
                                >
                                    {isSaving ? 'Saving...' : (editingBannerId ? 'Update Banner' : 'Save Banner')}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
