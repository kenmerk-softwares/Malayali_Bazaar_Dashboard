/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React from "react";
import { Building2, ShieldCheck } from "lucide-react";
import Modal from "./Modal";
import { useCompanyInfo } from "../hooks/CompanyInfoContext";
import { LEGAL_INFO } from "../constants/legal";

export default function AboutModal({ open, onClose }) {
  const { appName } = useCompanyInfo();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="About This Application"
      subtitle="Software ownership, version, and proprietary licensing information"
      size="md"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-white transition hover:bg-secondary"
        >
          Close
        </button>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3.5 rounded-xl border border-tertiary/30 bg-slate-50/70 p-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-sm">
            <Building2 size={22} />
          </div>
          <div className="min-w-0">
            <p className="font-jakarta text-base font-bold text-gray-900">
              {appName} — Admin Dashboard
            </p>
            <p className="text-xs font-medium text-gray-500">
              Version {LEGAL_INFO.appVersion} &middot; {LEGAL_INFO.licenseType}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-gray-100 bg-white p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Company
            </dt>
            <dd className="mt-1 font-semibold text-gray-900">
              {LEGAL_INFO.company}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Owner
            </dt>
            <dd className="mt-1 font-semibold text-gray-900">
              {LEGAL_INFO.owner}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Application Name
            </dt>
            <dd className="mt-1 font-medium text-gray-800">
              {appName} — Admin Dashboard
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Application Version
            </dt>
            <dd className="mt-1 font-medium text-gray-800">
              {LEGAL_INFO.appVersion}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Copyright
            </dt>
            <dd className="mt-1 font-medium text-gray-800">
              {LEGAL_INFO.copyright}
            </dd>
          </div>
        </dl>

        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-primary" />
          <p>{LEGAL_INFO.proprietaryNotice}</p>
        </div>
      </div>
    </Modal>
  );
}
