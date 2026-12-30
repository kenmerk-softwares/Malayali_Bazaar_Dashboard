/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React from 'react';
import { Loader2, FileSpreadsheet, CheckCircle2 } from 'lucide-react';

export default function BulkUploadProgress({ progress }) {
    if (!progress) return null;

    const {
        label = 'Bulk Upload',
        fileName = '',
        percent = 0,
        processed = 0,
        total = 0,
        inserted = 0,
        failed = 0,
        stage = 'Uploading...',
    } = progress;

    const clampedPercent = Math.max(0, Math.min(100, Math.round(percent)));
    const isComplete = clampedPercent >= 100;

    return (
        <div className="rounded-xl border border-primary/25 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        {isComplete ? (
                            <CheckCircle2 size={17} className="text-emerald-600" />
                        ) : (
                            <Loader2 size={17} className="animate-spin" />
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-gray-900">{label}</span>
                            {fileName && (
                                <span className="inline-flex items-center gap-1 truncate rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-gray-600 max-w-[220px]">
                                    <FileSpreadsheet size={12} />
                                    <span className="truncate">{fileName}</span>
                                </span>
                            )}
                        </div>
                        <p className="text-xs font-medium text-secondary/80">{stage}</p>
                    </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-semibold">
                    {total > 0 && (
                        <span className="text-gray-600">
                            {processed} / {total} rows
                        </span>
                    )}
                    {inserted > 0 && (
                        <span className="text-emerald-700">Inserted: {inserted}</span>
                    )}
                    {failed > 0 && (
                        <span className="text-rose-600">Failed: {failed}</span>
                    )}
                    <span className="min-w-[3ch] text-right text-sm font-bold text-primary">
                        {clampedPercent}%
                    </span>
                </div>
            </div>

            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                    className={`h-full rounded-full transition-all duration-300 ease-out ${
                        isComplete ? 'bg-emerald-500' : 'bg-primary'
                    }`}
                    style={{ width: `${clampedPercent}%` }}
                />
            </div>
        </div>
    );
}
