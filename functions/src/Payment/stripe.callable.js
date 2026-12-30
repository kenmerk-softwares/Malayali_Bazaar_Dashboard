/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onCall, HttpsError} from "firebase-functions/v2/https";
import {validateCreateStripeCheckout} from "../Order/order.validation.js";
import {createStripeCheckoutSessionService} from "./stripe.service.js";
import {logInfo, logError} from "../../shared/logger.js";

/**
 * Core handler for `createStripeCheckoutSession`, exported for unit testing.
 * @param {Object} req
 * @param {Object} [stripeOverride]
 * @return {Promise<Object>}
 */
export const createStripeCheckoutSessionHandler = async (req, stripeOverride = null) => {
  if (!req.auth?.uid) {
    throw new HttpsError(
        "unauthenticated",
        "You must be logged in to initiate online payment.",
    );
  }

  const validation = validateCreateStripeCheckout(req.data || {});
  if (!validation.success) {
    return {
      success: false,
      message: validation.message,
    };
  }

  try {
    const data = await createStripeCheckoutSessionService(
        req.auth.uid,
        req.auth.token?.email || "",
        validation.data,
        stripeOverride,
    );

    logInfo(`Stripe Checkout session created: ${data.sessionId} for checkout ${data.checkoutId}`);
    return {
      success: true,
      data,
    };
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }
    logError("Failed to create Stripe Checkout session:", {
      userId: req.auth.uid,
      error: error.message,
    });
    return {
      success: false,
      message: error.message || "Failed to initiate Stripe checkout.",
    };
  }
};

export const createStripeCheckoutSession = onCall(
    {
      region: "europe-west1",
    },
    async (req) => createStripeCheckoutSessionHandler(req),
);
