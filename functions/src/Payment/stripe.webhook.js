/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onRequest} from "firebase-functions/v2/https";
import {
  getStripeClient,
  getStripeWebhookSecret,
} from "./stripe.client.js";
import {handleStripeWebhookEvent} from "./stripe.service.js";
import {logInfo, logError} from "../../shared/logger.js";

/**
 * Core HTTP handler for Stripe webhooks, exported for unit testing.
 * @param {Object} req
 * @param {Object} res
 * @param {Object} [deps]
 */
export const stripeWebhookHandler = async (req, res, deps = {}) => {
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return;
  }

  const signature = req.headers?.["stripe-signature"];
  if (!signature || !req.rawBody) {
    res.status(400).send("Missing Stripe signature or raw request body.");
    return;
  }

  let event;
  try {
    const stripe = deps.stripe || getStripeClient();
    const webhookSecret = deps.webhookSecret || getStripeWebhookSecret();
    event = stripe.webhooks.constructEvent(req.rawBody, signature, webhookSecret);
  } catch (err) {
    logError("Stripe webhook signature verification failed:", {error: err.message});
    res.status(400).send(`Webhook Error: ${err.message}`);
    return;
  }

  try {
    const result = await handleStripeWebhookEvent(event);
    logInfo(`Processed Stripe webhook ${event.type} (${event.id})`);
    res.status(200).json(result);
  } catch (err) {
    logError("Stripe webhook processing failed:", {
      eventId: event?.id,
      type: event?.type,
      error: err.message,
    });
    res.status(500).json({received: false, error: err.message});
  }
};

export const stripeWebhook = onRequest(
    {
      region: "europe-west1",
      maxInstances: 10,
    },
    async (req, res) => stripeWebhookHandler(req, res),
);
