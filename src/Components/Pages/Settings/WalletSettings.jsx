/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useState } from "react";
import {
  Coins,
  TrendingUp,
  Gift,
  Truck,
  Calculator,
  Save,
  RotateCcw,
} from "lucide-react";
import { getFunctions, httpsCallable } from "firebase/functions";

import { app } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";

const DEFAULT_WALLET_SETTINGS = {
  enabled: true,
  coinName: "Super Coins",
  currency: "EUR",
  conversion: {
    coinsPerCurrencyUnit: 100,
    currencyPerCoin: 0.01,
  },
  earnRules: {
    earnEnabled: true,
    earnRatePercent: 2,
    maxCoinsPerOrder: 500,
  },
  redeemRules: {
    redeemEnabled: true,
    minCoinsToRedeem: 100,
    maxRedeemPercentOfOrder: 20,
  },
  bonuses: {
    signupBonusCoins: 50,
    firstOrderBonusCoins: 100,
  },
  expiry: {
    expiryEnabled: true,
    coinExpiryDays: 180,
  },
  deliveryMethods: {
    normal: true,
    monthly_van: true,
    courier: true,
  },
  allowWithPromoCode: true,
};

const INPUT_CLASS =
  "w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-gray-50 disabled:text-gray-500";
const LABEL_CLASS = "mb-1.5 block text-xs font-semibold text-gray-700";

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

const formatCurrency = (amount, currency = "EUR") => {
  const symbol = currency === "EUR" ? "€" : `${currency} `;
  return `${symbol}${Number(amount || 0).toFixed(2)}`;
};

function SectionCard({ icon: Icon, title, subtitle, children }) {
  return (
    <div className="rounded-2xl border border-tertiary/40 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3 border-b border-gray-100 pb-4">
        <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
          <Icon size={20} />
        </div>
        <div>
          <h2 className="text-base font-bold text-primary">{title}</h2>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function ToggleRow({ title, description, checked, onChange, disabled = false }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-gray-100 bg-gray-50/70 px-4 py-3">
      <div>
        <div className="text-sm font-semibold text-gray-800">{title}</div>
        {description && <div className="text-xs text-gray-500">{description}</div>}
      </div>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
      />
    </label>
  );
}

export default function WalletSettings() {
  const { showToast } = useToast();
  const [settings, setSettings] = useState(DEFAULT_WALLET_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sampleSubtotal, setSampleSubtotal] = useState(50);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const fn = httpsCallable(getFunctions(app, "europe-west1"), "manageWalletSettings");
      const res = await fn({ action: "get" });
      if (res.data?.success && res.data?.data) {
        setSettings({
          ...DEFAULT_WALLET_SETTINGS,
          ...res.data.data,
          conversion: {
            ...DEFAULT_WALLET_SETTINGS.conversion,
            ...res.data.data.conversion,
          },
          earnRules: {
            ...DEFAULT_WALLET_SETTINGS.earnRules,
            ...res.data.data.earnRules,
          },
          redeemRules: {
            ...DEFAULT_WALLET_SETTINGS.redeemRules,
            ...res.data.data.redeemRules,
          },
          bonuses: {
            ...DEFAULT_WALLET_SETTINGS.bonuses,
            ...res.data.data.bonuses,
          },
          expiry: {
            ...DEFAULT_WALLET_SETTINGS.expiry,
            ...res.data.data.expiry,
          },
          deliveryMethods: {
            ...DEFAULT_WALLET_SETTINGS.deliveryMethods,
            ...res.data.data.deliveryMethods,
          },
        });
      }
    } catch (error) {
      showToast(error?.message || "Failed to load Super Coins settings", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSection = (section, key, value) => {
    setSettings((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [key]: value,
      },
    }));
  };

  const handleCoinsPerUnitChange = (val) => {
    const coinsPerUnit = Number(val) || 0;
    setSettings((prev) => ({
      ...prev,
      conversion: {
        ...prev.conversion,
        coinsPerCurrencyUnit: val === "" ? "" : coinsPerUnit,
        currencyPerCoin:
          coinsPerUnit > 0 ? Number((1 / coinsPerUnit).toFixed(4)) : prev.conversion.currencyPerCoin,
      },
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fn = httpsCallable(getFunctions(app, "europe-west1"), "manageWalletSettings");
      const expiryDays = Math.max(0, Math.floor(Number(settings.expiry.coinExpiryDays || 0)));
      const coinsPerUnit = Math.max(1, Number(settings.conversion.coinsPerCurrencyUnit || 100));
      const currencyPerCoin = Number((1 / coinsPerUnit).toFixed(4));

      const payload = {
        enabled: Boolean(settings.enabled),
        coinName: String(settings.coinName || "Super Coins").trim() || "Super Coins",
        currency: String(settings.currency || "EUR").trim() || "EUR",
        conversion: {
          coinsPerCurrencyUnit: coinsPerUnit,
          currencyPerCoin,
        },
        earnRules: {
          earnEnabled: Boolean(settings.earnRules.earnEnabled),
          earnRatePercent: clamp(Number(settings.earnRules.earnRatePercent || 0), 0, 100),
          maxCoinsPerOrder: Math.max(0, Math.floor(Number(settings.earnRules.maxCoinsPerOrder || 0))),
        },
        redeemRules: {
          redeemEnabled: Boolean(settings.redeemRules.redeemEnabled),
          minCoinsToRedeem: Math.max(1, Math.floor(Number(settings.redeemRules.minCoinsToRedeem || 1))),
          maxRedeemPercentOfOrder: clamp(
            Number(settings.redeemRules.maxRedeemPercentOfOrder || 0),
            0,
            100
          ),
        },
        bonuses: {
          signupBonusCoins: Math.max(0, Math.floor(Number(settings.bonuses.signupBonusCoins || 0))),
          firstOrderBonusCoins: Math.max(
            0,
            Math.floor(Number(settings.bonuses.firstOrderBonusCoins || 0))
          ),
        },
        expiry: {
          expiryEnabled: expiryDays > 0,
          coinExpiryDays: expiryDays > 0 ? expiryDays : null,
        },
        deliveryMethods: {
          normal: Boolean(settings.deliveryMethods?.normal),
          monthly_van: Boolean(settings.deliveryMethods?.monthly_van),
          courier: Boolean(settings.deliveryMethods?.courier),
        },
        allowWithPromoCode: Boolean(settings.allowWithPromoCode),
      };

      const res = await fn({ action: "update", fields: payload });
      if (res.data?.success) {
        if (res.data?.data) {
          setSettings(res.data.data);
        }
        showToast("Super Coins & Wallet settings saved.", "success");
      } else {
        showToast(res.data?.message || "Failed to save settings.", "error");
      }
    } catch (error) {
      showToast(error?.message || "Failed to save settings.", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 text-sm text-gray-500">
        Loading Super Coins & Wallet settings...
      </div>
    );
  }

  const currency = settings.currency || "EUR";
  const coinName = settings.coinName || "Super Coins";
  const coinsPerUnit = Math.max(1, Number(settings.conversion.coinsPerCurrencyUnit || 100));
  const currencyPerCoin = Number((1 / coinsPerUnit).toFixed(4));
  const coinsToMoney = (coins) => formatCurrency(Number(coins || 0) * currencyPerCoin, currency);

  // Live Order Simulator calculations
  const simSubtotal = Math.max(0, Number(sampleSubtotal || 0));
  const maxRedeemPct = clamp(Number(settings.redeemRules.maxRedeemPercentOfOrder || 0), 0, 100);
  const minCoinsToRedeem = Math.max(1, Math.floor(Number(settings.redeemRules.minCoinsToRedeem || 1)));
  const simMaxRedeemCoins =
    settings.enabled && settings.redeemRules.redeemEnabled
      ? Math.floor((simSubtotal * (maxRedeemPct / 100)) / currencyPerCoin)
      : 0;
  const simCanRedeem = simMaxRedeemCoins >= minCoinsToRedeem;
  const simRedeemDiscount = simCanRedeem ? simMaxRedeemCoins * currencyPerCoin : 0;

  const earnRatePct = clamp(Number(settings.earnRules.earnRatePercent || 0), 0, 100);
  const maxEarnCoins = Math.max(0, Math.floor(Number(settings.earnRules.maxCoinsPerOrder || 0)));
  const computeSimEarn = (netBase) => {
    if (!settings.enabled || !settings.earnRules.earnEnabled || netBase <= 0 || earnRatePct <= 0) {
      return 0;
    }
    const raw = Math.floor((netBase * (earnRatePct / 100)) / currencyPerCoin);
    return maxEarnCoins > 0 ? Math.min(raw, maxEarnCoins) : raw;
  };
  const simEarnWithoutRedeem = computeSimEarn(simSubtotal);
  const simEarnWithMaxRedeem = computeSimEarn(Math.max(0, simSubtotal - simRedeemDiscount));

  return (
    <form onSubmit={handleSave} className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary">Super Coins & Wallet Settings</h1>
          <p className="text-sm text-gray-500">
            Configure coin value, earning, redemption, bonuses, expiry, and order eligibility.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadSettings}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <RotateCcw size={16} />
            Reload
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-60"
          >
            <Save size={16} />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </div>

      {/* 1. Wallet Status & Coin Value */}
      <SectionCard
        icon={Coins}
        title="Wallet Status & Coin Value"
        subtitle="Master switch, coin display name, and how many coins equal 1 currency unit."
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <ToggleRow
            title="Enable Super Coins Wallet"
            description="Master switch for all earning and redemption."
            checked={settings.enabled}
            onChange={(val) => setSettings((prev) => ({ ...prev, enabled: val }))}
          />

          <div>
            <label className={LABEL_CLASS}>Coin Display Name</label>
            <input
              type="text"
              maxLength={50}
              className={INPUT_CLASS}
              value={settings.coinName}
              onChange={(e) => setSettings((prev) => ({ ...prev, coinName: e.target.value }))}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Shown to customers at checkout and in wallet history.
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>Coins per 1 {currency}</label>
            <input
              type="number"
              min="1"
              className={INPUT_CLASS}
              value={settings.conversion.coinsPerCurrencyUnit}
              onChange={(e) => handleCoinsPerUnitChange(e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {coinsPerUnit} coins = {formatCurrency(1, currency)} (1 coin ={" "}
              {currency === "EUR" ? "€" : `${currency} `}
              {currencyPerCoin})
            </p>
          </div>
        </div>
      </SectionCard>

      {/* 2. Earning & Redemption Rules */}
      <SectionCard
        icon={TrendingUp}
        title="Earning & Redemption Rules"
        subtitle="Control how customers earn coins on delivered orders and redeem them at checkout."
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ToggleRow
            title="Allow Earning Coins"
            description="Customers earn coins when eligible orders are delivered."
            checked={settings.earnRules.earnEnabled}
            disabled={!settings.enabled}
            onChange={(val) => updateSection("earnRules", "earnEnabled", val)}
          />

          <ToggleRow
            title="Allow Redeeming Coins"
            description="Customers can apply wallet coins as a checkout discount."
            checked={settings.redeemRules.redeemEnabled}
            disabled={!settings.enabled}
            onChange={(val) => updateSection("redeemRules", "redeemEnabled", val)}
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className={LABEL_CLASS}>Earn Rate (% of net subtotal)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              className={INPUT_CLASS}
              value={settings.earnRules.earnRatePercent}
              onChange={(e) => updateSection("earnRules", "earnRatePercent", e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Calculated after promo and coin discounts.
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>Max Coins Earned / Order</label>
            <input
              type="number"
              min="0"
              className={INPUT_CLASS}
              value={settings.earnRules.maxCoinsPerOrder}
              onChange={(e) => updateSection("earnRules", "maxCoinsPerOrder", e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {Number(settings.earnRules.maxCoinsPerOrder) > 0
                ? `Cap: ${coinsToMoney(settings.earnRules.maxCoinsPerOrder)} per order`
                : "Set 0 for no cap."}
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>Min Coins to Redeem</label>
            <input
              type="number"
              min="1"
              className={INPUT_CLASS}
              value={settings.redeemRules.minCoinsToRedeem}
              onChange={(e) => updateSection("redeemRules", "minCoinsToRedeem", e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Minimum {coinsToMoney(settings.redeemRules.minCoinsToRedeem)} in coins.
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>Max % of Order Payable</label>
            <input
              type="number"
              min="0"
              max="100"
              className={INPUT_CLASS}
              value={settings.redeemRules.maxRedeemPercentOfOrder}
              onChange={(e) =>
                updateSection("redeemRules", "maxRedeemPercentOfOrder", e.target.value)
              }
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Max share of eligible subtotal payable with coins.
            </p>
          </div>
        </div>
      </SectionCard>

      {/* 3. Bonuses & Expiry */}
      <SectionCard
        icon={Gift}
        title="Welcome Bonuses & Expiry"
        subtitle="Set one-time coin rewards and how long earned coins remain valid."
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className={LABEL_CLASS}>Signup Bonus Coins</label>
            <input
              type="number"
              min="0"
              className={INPUT_CLASS}
              value={settings.bonuses.signupBonusCoins}
              onChange={(e) => updateSection("bonuses", "signupBonusCoins", e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {Number(settings.bonuses.signupBonusCoins) > 0
                ? `Worth ${coinsToMoney(settings.bonuses.signupBonusCoins)} on signup.`
                : "Disabled (0 coins)."}
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>First Order Bonus Coins</label>
            <input
              type="number"
              min="0"
              className={INPUT_CLASS}
              value={settings.bonuses.firstOrderBonusCoins}
              onChange={(e) => updateSection("bonuses", "firstOrderBonusCoins", e.target.value)}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {Number(settings.bonuses.firstOrderBonusCoins) > 0
                ? `Worth ${coinsToMoney(settings.bonuses.firstOrderBonusCoins)} on 1st delivered order.`
                : "Disabled (0 coins)."}
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS}>Coin Expiry (Days)</label>
            <input
              type="number"
              min="0"
              placeholder="0 = never expires"
              className={INPUT_CLASS}
              value={settings.expiry.expiryEnabled ? settings.expiry.coinExpiryDays ?? "" : ""}
              onChange={(e) => {
                const val = e.target.value;
                setSettings((prev) => ({
                  ...prev,
                  expiry: {
                    expiryEnabled: Number(val) > 0,
                    coinExpiryDays: val === "" ? 0 : Number(val),
                  },
                }));
              }}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              {settings.expiry.expiryEnabled && Number(settings.expiry.coinExpiryDays) > 0
                ? `Coins expire ${settings.expiry.coinExpiryDays} days after being credited.`
                : "Coins never expire (leave blank or 0)."}
            </p>
          </div>
        </div>
      </SectionCard>

      {/* 4. Eligibility & Live Order Simulator */}
      <SectionCard
        icon={Truck}
        title="Order Eligibility & Promo Stacking"
        subtitle="Disabling a delivery method or promo stacking blocks both earning and redeeming for those orders."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
          {[
            { key: "normal", label: "Normal Delivery" },
            { key: "monthly_van", label: "Monthly Van" },
            { key: "courier", label: "Courier" },
          ].map(({ key, label }) => (
            <label
              key={key}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50/70 px-4 py-3"
            >
              <span className="text-sm font-semibold text-gray-800">{label}</span>
              <input
                type="checkbox"
                checked={Boolean(settings.deliveryMethods?.[key])}
                onChange={(e) => updateSection("deliveryMethods", key, e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              />
            </label>
          ))}

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50/70 px-4 py-3">
            <span className="text-sm font-semibold text-gray-800">Allow with Promo Codes</span>
            <input
              type="checkbox"
              checked={Boolean(settings.allowWithPromoCode)}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, allowWithPromoCode: e.target.checked }))
              }
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
          </label>
        </div>

        <div className="mt-6 rounded-xl border border-primary/15 bg-primary/5 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-primary">
              <Calculator size={16} />
              Live Example Order Preview
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-gray-600">
                Sample Subtotal ({currency}):
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={sampleSubtotal}
                onChange={(e) => setSampleSubtotal(e.target.value)}
                className="w-24 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-sm font-semibold text-gray-900 focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
            <div className="rounded-lg bg-white p-3 shadow-xs">
              <div className="font-semibold text-gray-500">Max Redeemable at Checkout</div>
              <div className="mt-1 text-sm font-bold text-gray-900">
                {simCanRedeem
                  ? `${simMaxRedeemCoins} ${coinName} (${formatCurrency(simRedeemDiscount, currency)} off)`
                  : "Not redeemable"}
              </div>
              <div className="mt-0.5 text-[11px] text-gray-500">
                {!settings.enabled || !settings.redeemRules.redeemEnabled
                  ? "Redemption is turned off."
                  : simCanRedeem
                    ? `Up to ${maxRedeemPct}% of ${formatCurrency(simSubtotal, currency)}`
                    : `Needs at least ${minCoinsToRedeem} coins (${simMaxRedeemCoins} allowed at ${maxRedeemPct}%)`}
              </div>
            </div>

            <div className="rounded-lg bg-white p-3 shadow-xs">
              <div className="font-semibold text-gray-500">Earned (No Coins Redeemed)</div>
              <div className="mt-1 text-sm font-bold text-gray-900">
                {simEarnWithoutRedeem} {coinName} ({coinsToMoney(simEarnWithoutRedeem)})
              </div>
              <div className="mt-0.5 text-[11px] text-gray-500">
                {earnRatePct}% on {formatCurrency(simSubtotal, currency)}
              </div>
            </div>

            <div className="rounded-lg bg-white p-3 shadow-xs">
              <div className="font-semibold text-gray-500">Earned (Max Coins Redeemed)</div>
              <div className="mt-1 text-sm font-bold text-gray-900">
                {simEarnWithMaxRedeem} {coinName} ({coinsToMoney(simEarnWithMaxRedeem)})
              </div>
              <div className="mt-0.5 text-[11px] text-gray-500">
                {earnRatePct}% on net{" "}
                {formatCurrency(Math.max(0, simSubtotal - simRedeemDiscount), currency)}
              </div>
            </div>
          </div>
        </div>
      </SectionCard>
    </form>
  );
}
