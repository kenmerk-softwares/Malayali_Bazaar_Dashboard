/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useState } from "react";
import { Coins, PlusCircle, MinusCircle } from "lucide-react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";

import { app, db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";

export default function UserWalletSection({ userId }) {
  const { showToast } = useToast();
  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [showAdjust, setShowAdjust] = useState(false);
  const [direction, setDirection] = useState("credit");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!userId) return undefined;

    const walletUnsub = onSnapshot(doc(db, "wallets", userId), (snap) => {
      setWallet(snap.exists() ? snap.data() : { balance: 0, lockedBalance: 0, lifetimeEarned: 0, lifetimeRedeemed: 0 });
    });

    const txQuery = query(
      collection(db, "wallet_transactions"),
      where("userId", "==", userId),
      orderBy("createdAt", "desc"),
      limit(15)
    );
    const txUnsub = onSnapshot(txQuery, (snap) => {
      setTransactions(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      walletUnsub();
      txUnsub();
    };
  }, [userId]);

  const available = Math.max(0, Number(wallet?.balance || 0) - Number(wallet?.lockedBalance || 0));

  const handleAdjust = async (e) => {
    e.preventDefault();
    const numericAmount = Math.floor(Number(amount));
    if (!numericAmount || numericAmount <= 0) {
      showToast("Enter a positive whole coin amount.", "error");
      return;
    }
    if (!note.trim()) {
      showToast("Please provide a reason/note for the adjustment.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const fn = httpsCallable(getFunctions(app, "europe-west1"), "adminAdjustWallet");
      const res = await fn({
        userId,
        direction,
        amount: numericAmount,
        note: note.trim(),
      });
      if (res.data?.success) {
        showToast("Super Coins wallet updated.", "success");
        setAmount("");
        setNote("");
        setShowAdjust(false);
      } else {
        showToast(res.data?.message || "Failed to adjust wallet.", "error");
      }
    } catch (error) {
      showToast(error?.message || "Failed to adjust wallet.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tertiary/30 pb-3">
        <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
          <Coins size={18} className="text-primary" />
          <span>Super Coins Wallet</span>
        </h3>
        <button
          type="button"
          onClick={() => setShowAdjust((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20"
        >
          {direction === "credit" ? <PlusCircle size={14} /> : <MinusCircle size={14} />}
          {showAdjust ? "Close Adjustment" : "Adjust Coins"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-tertiary/40 bg-amber-50/40 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">Available</p>
          <p className="mt-1 text-lg font-black text-amber-700">{available.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-tertiary/40 bg-slate-50/60 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">Locked</p>
          <p className="mt-1 text-lg font-black text-gray-700">{Number(wallet?.lockedBalance || 0).toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-tertiary/40 bg-slate-50/60 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">Lifetime Earned</p>
          <p className="mt-1 text-lg font-black text-emerald-600">{Number(wallet?.lifetimeEarned || 0).toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-tertiary/40 bg-slate-50/60 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">Lifetime Redeemed</p>
          <p className="mt-1 text-lg font-black text-primary">{Number(wallet?.lifetimeRedeemed || 0).toLocaleString()}</p>
        </div>
      </div>

      {showAdjust && (
        <form onSubmit={handleAdjust} className="grid grid-cols-1 gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 md:grid-cols-4">
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
          >
            <option value="credit">Credit (+ Coins)</option>
            <option value="debit">Debit (- Coins)</option>
          </select>
          <input
            type="number"
            min="1"
            placeholder="Coins amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Reason / Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
          >
            {submitting ? "Applying..." : "Apply"}
          </button>
        </form>
      )}

      {transactions.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-tertiary/40">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-gray-500 uppercase">
              <tr>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Coins</th>
                <th className="px-3 py-2.5">Balance After</th>
                <th className="px-3 py-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="px-3 py-2 font-semibold text-gray-700">{tx.type}</td>
                  <td className={`px-3 py-2 font-bold ${Number(tx.amount) >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {Number(tx.amount) >= 0 ? `+${tx.amount}` : tx.amount}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{tx.balanceAfter}</td>
                  <td className="px-3 py-2 text-gray-500">{tx.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
