/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {db} from "./config.js";

export const DEFAULT_CLOSED_MESSAGE =
  "We are currently not accepting orders. Please check back soon.";

export const DEFAULT_STORE_CONTROLS = Object.freeze({
  acceptingOrders: true,
  closedMessage: DEFAULT_CLOSED_MESSAGE,
  onlinePaymentEnabled: true,
  codEnabled: true,
  promoCodeEnabled: true,
});

/**
 * Fetches store & checkout feature toggles from `app_settings/store_controls`.
 * Falls back to all-enabled defaults when the document does not exist.
 * @return {Promise<{
 *   acceptingOrders: boolean,
 *   closedMessage: string,
 *   onlinePaymentEnabled: boolean,
 *   codEnabled: boolean,
 *   promoCodeEnabled: boolean
 * }>}
 */
export const getStoreControls = async () => {
  try {
    const snap = await db
        .collection("app_settings")
        .doc("store_controls")
        .get();
    if (!snap || !snap.exists) {
      return {...DEFAULT_STORE_CONTROLS};
    }

    const data = snap.data() || {};
    const closedMessage =
      String(data.closedMessage || "").trim() || DEFAULT_CLOSED_MESSAGE;

    return {
      acceptingOrders: data.acceptingOrders !== false,
      closedMessage,
      onlinePaymentEnabled: data.onlinePaymentEnabled !== false,
      codEnabled: data.codEnabled !== false,
      promoCodeEnabled: data.promoCodeEnabled !== false,
    };
  } catch {
    return {...DEFAULT_STORE_CONTROLS};
  }
};
