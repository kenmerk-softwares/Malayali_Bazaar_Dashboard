/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Stripe from "stripe";
import {HttpsError} from "firebase-functions/v2/https";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://malayali-bazaar.web.app",
  "https://malayali-bazaar.firebaseapp.com",
  "https://malayalibazaar.de",
  "https://www.malayalibazaar.de",
  "https://asianavenue.de",
  "https://www.asianavenue.de",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:3000",
];

let cachedStripe = null;
let cachedApiKey = null;

/**
 * Returns a lazily-initialized Stripe SDK client.
 * @return {Stripe}
 */
export const getStripeClient = () => {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) {
    throw new HttpsError(
        "failed-precondition",
        "Stripe secret key is not configured.",
    );
  }
  if (!cachedStripe || cachedApiKey !== apiKey) {
    cachedStripe = new Stripe(apiKey);
    cachedApiKey = apiKey;
  }
  return cachedStripe;
};

/**
 * Returns the configured Stripe webhook signing secret.
 * @return {string}
 */
export const getStripeWebhookSecret = () => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("Stripe webhook secret is not configured.");
  }
  return secret;
};

/**
 * Returns the explicit server-side origin allowlist for Stripe redirect URLs.
 * @return {Set<string>}
 */
export const getAllowedRedirectOrigins = () => {
  const extra = String(process.env.STRIPE_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
};

const DEFAULT_ALLOWED_APP_SCHEMES = new Set(["asianavenue:"]);

/**
 * Validates that a redirect URL (successUrl / cancelUrl) is well-formed and
 * belongs to the server-side origin allowlist (or allowed app scheme on mobile).
 * @param {string} rawUrl
 * @param {string} fieldName
 * @param {Object} [options]
 * @param {boolean} [options.allowAppScheme=false]
 * @return {URL}
 */
export const validateRedirectUrl = (
    rawUrl,
    fieldName = "redirectUrl",
    {allowAppScheme = false} = {},
) => {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    throw new HttpsError(
        "invalid-argument",
        `${fieldName} must be a valid URL.`,
    );
  }

  const isHttp = parsed.protocol === "https:" || parsed.protocol === "http:";
  const isAllowedAppScheme =
    allowAppScheme && DEFAULT_ALLOWED_APP_SCHEMES.has(parsed.protocol);

  if (!isHttp && !isAllowedAppScheme) {
    throw new HttpsError(
        "invalid-argument",
        allowAppScheme ?
          `${fieldName} must use http, https, or asianavenue scheme.` :
          `${fieldName} must use http or https.`,
    );
  }

  if (isHttp) {
    const allowedOrigins = getAllowedRedirectOrigins();
    if (!allowedOrigins.has(parsed.origin)) {
      throw new HttpsError(
          "invalid-argument",
          `${fieldName} origin "${parsed.origin}" is not allowed.`,
      );
    }
  }

  return parsed;
};

/**
 * Resolves and validates successUrl & cancelUrl for "web" vs mobile ("android", "ios", "app") platforms.
 * Explicit URLs from payload override env defaults if provided.
 * @param {Object} params
 * @return {{platform: string, successUrlObj: URL, cancelUrlObj: URL}}
 */
export const resolveCheckoutRedirectUrls = ({
  platform = "web",
  successUrl = null,
  cancelUrl = null,
} = {}) => {
  const rawPlatform = String(platform || "web").trim().toLowerCase();
  const allowedPlatforms = new Set(["web", "app", "android", "ios"]);
  const normalizedPlatform = allowedPlatforms.has(rawPlatform) ? rawPlatform : "web";
  const isAppPlatform = normalizedPlatform !== "web";

  const defaultSuccess = isAppPlatform ?
    (process.env.STRIPE_APP_SUCCESS_URL || "https://asianavenue.de/app/checkout/success") :
    (process.env.STRIPE_WEB_SUCCESS_URL || "https://asianavenue.de/checkout/success");

  const defaultCancel = isAppPlatform ?
    (process.env.STRIPE_APP_CANCEL_URL || "https://asianavenue.de/app/checkout/cancel") :
    (process.env.STRIPE_WEB_CANCEL_URL || "https://asianavenue.de/checkout/cancel");

  const successUrlObj = validateRedirectUrl(
      successUrl || defaultSuccess,
      "successUrl",
      {allowAppScheme: isAppPlatform},
  );
  const cancelUrlObj = validateRedirectUrl(
      cancelUrl || defaultCancel,
      "cancelUrl",
      {allowAppScheme: isAppPlatform},
  );

  return {
    platform: normalizedPlatform,
    successUrlObj,
    cancelUrlObj,
  };
};
