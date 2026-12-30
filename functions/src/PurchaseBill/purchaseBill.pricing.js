/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {round2} from "../Product/distributorBatch.helper.js";

/**
 * Computes line totals and grand total for purchase bill items.
 * @param {Array<{productId: string, quantity: number, unitCost: number}>} items
 * @return {{items: Array<Object>, totalAmount: number}}
 */
export const calculatePurchaseBillTotals = (items = []) => {
  let totalAmount = 0;
  const computedItems = items.map((item) => {
    const quantity = Number(item.quantity || 0);
    const unitCost = Number(item.unitCost || 0);
    const lineTotal = round2(quantity * unitCost);
    totalAmount = round2(totalAmount + lineTotal);
    return {
      productId: String(item.productId),
      quantity,
      unitCost,
      lineTotal,
    };
  });

  return {
    items: computedItems,
    totalAmount,
  };
};
