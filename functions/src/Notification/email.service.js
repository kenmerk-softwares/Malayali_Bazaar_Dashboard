/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import nodemailer from "nodemailer";
import {db} from "../../shared/config.js";
import {logInfo, logError, logWarn} from "../../shared/logger.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let cachedTransporter = null;
let cachedConfigKey = null;

const escapeHtml = (value) =>
  String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

const formatCurrency = (value) => {
  const num = Number(value ?? 0);
  return `€${(Number.isFinite(num) ? num : 0).toFixed(2)}`;
};

/**
 * Builds a Nodemailer transport configuration from environment variables.
 * Supports SMTP_URL, SMTP_SERVICE, or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS.
 * @param {Object} env
 * @return {Object|string|null}
 */
export const buildTransporterConfig = (env = process.env) => {
  const smtpUrl = String(env.SMTP_URL || "").trim();
  if (smtpUrl) {
    return smtpUrl;
  }

  const service = String(env.SMTP_SERVICE || "").trim();
  const user = String(env.SMTP_USER || "").trim();
  const pass = String(env.SMTP_PASS || "");

  if (service && user && pass) {
    return {
      service,
      auth: {user, pass},
    };
  }

  const host = String(env.SMTP_HOST || "").trim();
  if (!host) {
    return null;
  }

  const parsedPort = Number(env.SMTP_PORT || 587);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secure =
    String(env.SMTP_SECURE || "").trim().toLowerCase() === "true" ||
    port === 465;

  const config = {
    host,
    port,
    secure,
  };

  if (user && pass) {
    config.auth = {user, pass};
  }

  return config;
};

/**
 * Returns a cached Nodemailer transporter built from environment variables,
 * or null if SMTP settings are not configured.
 * @param {Object} env
 * @return {Object|null}
 */
export const getEmailTransporter = (env = process.env) => {
  const config = buildTransporterConfig(env);
  if (!config) {
    return null;
  }

  const configKey = JSON.stringify(config);
  if (cachedTransporter && cachedConfigKey === configKey) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport(config);
  cachedConfigKey = configKey;
  return cachedTransporter;
};

/**
 * Resolves the customer's email address from the order document, falling back
 * to the users/{userId} document if needed.
 * @param {Object} orderData
 * @param {string} userId
 * @param {Object} [options]
 * @return {Promise<string|null>}
 */
export const resolveOrderRecipientEmail = async (
    orderData = {},
    userId = "",
    options = {},
) => {
  const directEmail = String(orderData.customerEmail || "").trim();
  if (EMAIL_REGEX.test(directEmail)) {
    return directEmail;
  }

  if (options.userData !== undefined) {
    if (!options.userData) {
      return null;
    }
    const providedEmail = String(options.userData.email || "").trim();
    return EMAIL_REGEX.test(providedEmail) ? providedEmail : null;
  }

  if (!userId) {
    return null;
  }

  try {
    const userSnap = await db.collection("users").doc(userId).get();
    if (!userSnap.exists) {
      return null;
    }
    const userEmail = String(userSnap.data()?.email || "").trim();
    return EMAIL_REGEX.test(userEmail) ? userEmail : null;
  } catch (error) {
    logWarn("Failed to look up user email fallback", {
      userId,
      error: error.message,
    });
    return null;
  }
};

const formatAddressLines = (address = {}) => {
  if (!address || typeof address !== "object") {
    return [];
  }
  const cityPostal = [address.postalCode, address.city]
      .filter(Boolean)
      .join(" ");
  const stateCountry = [address.state, address.country]
      .filter(Boolean)
      .join(", ");

  return [
    address.fullName,
    address.addressLine || address.street,
    cityPostal,
    stateCountry,
    address.phone ? `Phone: ${address.phone}` : "",
  ].filter((line) => String(line || "").trim().length > 0);
};

const COMPANY_INFO_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedCompanyInfo = null;

/**
 * Clears the in-memory company info cache.
 */
export const clearCompanyInfoCache = () => {
  cachedCompanyInfo = null;
};

/**
 * Loads company/app info from app_settings/company_info (or companyInfo)
 * for the email header, falling back to APP_NAME env or "AsianAvenue".
 * @param {Object} env
 * @return {Promise<{companyName: string, address: string, phone: string, email: string}>}
 */
export const resolveCompanyInfo = async (env = process.env) => {
  const fallbackName = String(env.APP_NAME || "AsianAvenue").trim() || "AsianAvenue";
  const now = Date.now();
  if (
    cachedCompanyInfo &&
    cachedCompanyInfo.fallbackName === fallbackName &&
    now < cachedCompanyInfo.expiresAt
  ) {
    return cachedCompanyInfo.value;
  }

  const fallback = {
    companyName: fallbackName,
    address: "",
    phone: "",
    email: "",
  };

  try {
    let snap = await db.collection("app_settings").doc("company_info").get();
    if (!snap.exists) {
      snap = await db.collection("app_settings").doc("companyInfo").get();
    }
    const value = !snap.exists ? fallback : (() => {
      const data = snap.data() || {};
      const resolvedName = String(
          data.appName || data.companyName || data.name || fallbackName,
      ).trim();
      return {
        companyName: resolvedName || fallbackName,
        address: String(data.address || data.companyAddress || "").trim(),
        phone: String(data.phone || data.phoneNumber || data.contactPhone || "").trim(),
        email: String(data.email || data.contactEmail || data.supportEmail || "").trim(),
      };
    })();

    cachedCompanyInfo = {
      value,
      fallbackName,
      expiresAt: now + COMPANY_INFO_CACHE_TTL_MS,
    };
    return value;
  } catch (error) {
    logWarn("Failed to load company info from app_settings", {
      error: error.message,
    });
    return fallback;
  }
};

/**
 * Builds the subject, plain-text, and HTML invoice/confirmation bodies
 * for an order placement email.
 * @param {Object} orderData
 * @param {Object} companyInfo
 * @return {{subject: string, text: string, html: string}}
 */
export const buildOrderPlacedEmailContent = (
    orderData = {},
    companyInfo = {},
) => {
  const companyName = String(companyInfo.companyName || "AsianAvenue").trim();
  const companyAddress = String(companyInfo.address || "").trim();
  const companyPhone = String(companyInfo.phone || "").trim();
  const companyEmail = String(companyInfo.email || "").trim();

  const orderId = String(orderData.orderId || orderData.orderDocId || "N/A");
  const customerName = String(
      orderData.customerName ||
    orderData.deliveryAddress?.fullName ||
    "Customer",
  ).trim();
  const items = Array.isArray(orderData.items) ? orderData.items : [];
  const subtotal = Number(orderData.grossSubtotal ?? orderData.subtotal ?? 0);
  const taxAmount = Number(orderData.taxCollected ?? orderData.tax ?? 0);
  const deliveryCharge = Number(orderData.deliveryCharge ?? orderData.shipping ?? 0);
  const discount = Number(orderData.discount ?? orderData.promoCodeDetails?.discountAmount ?? 0);
  const promoCode = String(
      orderData.promoCode || orderData.promoCodeDetails?.code || "",
  ).trim();
  const promoDetails = orderData.promoCodeDetails && typeof orderData.promoCodeDetails === "object" ?
    orderData.promoCodeDetails :
    null;
  const promoName = String(promoDetails?.name || "").trim();
  const promoDiscountType = String(promoDetails?.discountType || "").trim().toLowerCase();
  const promoDiscountValue = Number(promoDetails?.discountValue ?? 0);
  const promoOfferLabel = promoDiscountValue > 0 ?
    (promoDiscountType === "percentage" ?
      `${promoDiscountValue}% off` :
      `${formatCurrency(promoDiscountValue)} off`) :
    "";
  const promoMetaParts = [
    promoName && promoName.toLowerCase() !== promoCode.toLowerCase() ? promoName : "",
    promoOfferLabel,
  ].filter(Boolean);
  const promoSummaryLabel = promoCode ?
    `${promoCode}${promoMetaParts.length > 0 ? ` (${promoMetaParts.join(" - ")})` : ""}` :
    "";

  const coinsRedeemed = Math.max(
      0,
      Math.floor(Number(orderData.coinsRedeemed ?? orderData.coinsToRedeem ?? orderData.superCoinsUsed ?? 0)),
  );
  const coinDiscountAmount = Math.max(0, Number(orderData.coinDiscountAmount ?? 0));
  const coinUnitLabel = coinsRedeemed === 1 ? "coin" : "coins";
  const hasSuperCoinsUsed = coinsRedeemed > 0 || coinDiscountAmount > 0;
  const totalAmount = Number(orderData.totalAmount ?? orderData.total ?? 0);
  const paymentMethod = String(orderData.paymentMethod || "N/A");
  const paymentStatus = String(orderData.paymentStatus || "Pending");
  const deliveryType = String(orderData.deliveryType || "Standard");
  const orderDateRaw = orderData.orderDate || new Date().toISOString();
  const parsedOrderDate = new Date(orderDateRaw);
  const formattedOrderDate = Number.isNaN(parsedOrderDate.getTime()) ?
    String(orderDateRaw) :
    parsedOrderDate.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  const addressLines = formatAddressLines(orderData.deliveryAddress);

  const subject = `Order Confirmation & Invoice - #${orderId} | ${companyName}`;

  const itemTextLines = items.map((item) => {
    const name = item.name || item.productName || "Item";
    const qty = Number(item.quantity ?? 1);
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
    const lineTotal = Number(item.lineTotal ?? item.totalPrice ?? unitPrice * qty);
    return `- ${name} x ${qty} (${formatCurrency(unitPrice)} each): ${formatCurrency(lineTotal)}`;
  });

  const companyContactText = [companyAddress, companyPhone, companyEmail]
      .filter(Boolean)
      .join(" | ");

  const textParts = [
    companyName,
    ...(companyContactText ? [companyContactText] : []),
    "",
    `Hi ${customerName},`,
    "",
    `Thank you for your order with ${companyName}! Here is your order confirmation & invoice for #${orderId}.`,
    "",
    `Order Date: ${formattedOrderDate}`,
    `Payment Method: ${paymentMethod} (${paymentStatus})`,
    `Delivery Type: ${deliveryType}`,
  ];

  if (promoSummaryLabel) {
    textParts.push(`Promo Code Applied: ${promoSummaryLabel}`);
  }
  if (hasSuperCoinsUsed) {
    const coinsText = coinsRedeemed > 0 ?
      `${coinsRedeemed} ${coinUnitLabel}${coinDiscountAmount > 0 ? ` (-${formatCurrency(coinDiscountAmount)})` : ""}` :
      `-${formatCurrency(coinDiscountAmount)}`;
    textParts.push(`Super Coins Used: ${coinsText}`);
  }

  if (itemTextLines.length > 0) {
    textParts.push("", "Invoice Items:", ...itemTextLines);
  }

  textParts.push("", `Subtotal: ${formatCurrency(subtotal)}`);
  if (taxAmount > 0) {
    textParts.push(`Tax / VAT: ${formatCurrency(taxAmount)}`);
  }
  textParts.push(`Delivery Charge: ${formatCurrency(deliveryCharge)}`);
  if (discount > 0) {
    const promoSuffix = promoCode ? ` (${promoCode})` : "";
    textParts.push(`Discount${promoSuffix}: -${formatCurrency(discount)}`);
  }
  if (coinDiscountAmount > 0) {
    const coinSuffix = coinsRedeemed > 0 ? ` (${coinsRedeemed} ${coinUnitLabel})` : "";
    textParts.push(`Super Coins Discount${coinSuffix}: -${formatCurrency(coinDiscountAmount)}`);
  }
  textParts.push(`Total: ${formatCurrency(totalAmount)}`);

  if (addressLines.length > 0) {
    textParts.push("", "Delivery Address:", ...addressLines);
  }

  textParts.push("", `Thank you for shopping with ${companyName}!`);

  const itemHtmlRows = items.map((item) => {
    const name = escapeHtml(item.name || item.productName || "Item");
    const qty = Number(item.quantity ?? 1);
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
    const lineTotal = Number(item.lineTotal ?? item.totalPrice ?? unitPrice * qty);
    return `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;">${name}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;text-align:center;">${qty}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;text-align:right;">${formatCurrency(unitPrice)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #eeeeee;text-align:right;">${formatCurrency(lineTotal)}</td>
      </tr>`;
  }).join("");

  const companyMetaParts = [
    companyAddress ? escapeHtml(companyAddress) : "",
    companyPhone ? `Tel: ${escapeHtml(companyPhone)}` : "",
    companyEmail ? escapeHtml(companyEmail) : "",
  ].filter(Boolean);

  const companyHeaderSubHtml = companyMetaParts.length > 0 ?
    `<p style="margin:6px 0 0;font-size:12px;opacity:0.88;">${companyMetaParts.join(" &bull; ")}</p>` :
    "";

  const addressHtml = addressLines.length > 0 ?
    `<div style="margin-top:20px;padding:12px 16px;background:#f9fafb;border-radius:6px;">
        <p style="margin:0 0 6px;font-weight:600;color:#111827;">Delivery Address</p>
        <p style="margin:0;color:#4b5563;line-height:1.5;">${addressLines.map(escapeHtml).join("<br/>")}</p>
      </div>` :
    "";

  const taxHtmlRow = taxAmount > 0 ?
    `<tr>
        <td style="padding:4px 0;color:#4b5563;">Tax / VAT</td>
        <td style="padding:4px 0;text-align:right;">${formatCurrency(taxAmount)}</td>
      </tr>` :
    "";

  const discountHtmlRow = discount > 0 ?
    `<tr>
        <td style="padding:4px 0;color:#15803d;">Discount${promoCode ? ` (${escapeHtml(promoCode)})` : ""}</td>
        <td style="padding:4px 0;text-align:right;color:#15803d;">-${formatCurrency(discount)}</td>
      </tr>` :
    "";

  const superCoinsHtmlRow = coinDiscountAmount > 0 ?
    `<tr>
        <td style="padding:4px 0;color:#b45309;">Super Coins Discount${coinsRedeemed > 0 ? ` (${coinsRedeemed} ${coinUnitLabel})` : ""}</td>
        <td style="padding:4px 0;text-align:right;color:#b45309;">-${formatCurrency(coinDiscountAmount)}</td>
      </tr>` :
    "";

  const promoMetaHtml = promoSummaryLabel ?
    `<br/><strong>Promo Code Applied:</strong> ${escapeHtml(promoSummaryLabel)}` :
    "";

  const superCoinsMetaText = coinsRedeemed > 0 ?
    `${coinsRedeemed} ${coinUnitLabel}${coinDiscountAmount > 0 ? ` (-${formatCurrency(coinDiscountAmount)})` : ""}` :
    `-${formatCurrency(coinDiscountAmount)}`;

  const superCoinsMetaHtml = hasSuperCoinsUsed ?
    `<br/><strong>Super Coins Used:</strong> ${escapeHtml(superCoinsMetaText)}` :
    "";

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#1f2937;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
      <div style="background:#14532d;color:#ffffff;padding:20px 24px;">
        <h2 style="margin:0;font-size:20px;">${escapeHtml(companyName)}</h2>
        ${companyHeaderSubHtml}
        <p style="margin:10px 0 0;font-size:14px;font-weight:600;">Invoice / Order Confirmation #${escapeHtml(orderId)}</p>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;">Hi ${escapeHtml(customerName)},</p>
        <p style="margin:0 0 18px;line-height:1.5;">Thank you for your order! Below is your order confirmation and invoice for <strong>#${escapeHtml(orderId)}</strong>.</p>
        <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.6;">
          <strong>Order Date:</strong> ${escapeHtml(formattedOrderDate)}<br/>
          <strong>Payment:</strong> ${escapeHtml(paymentMethod)} (${escapeHtml(paymentStatus)})<br/>
          <strong>Delivery:</strong> ${escapeHtml(deliveryType)}${promoMetaHtml}${superCoinsMetaHtml}
        </p>
        ${items.length > 0 ? `
          <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px;">
            <thead>
              <tr style="background:#f3f4f6;text-align:left;">
                <th style="padding:8px 12px;">Item</th>
                <th style="padding:8px 12px;text-align:center;">Qty</th>
                <th style="padding:8px 12px;text-align:right;">Unit Price</th>
                <th style="padding:8px 12px;text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>${itemHtmlRows}</tbody>
          </table>
        ` : ""}
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr>
            <td style="padding:4px 0;color:#4b5563;">Subtotal</td>
            <td style="padding:4px 0;text-align:right;">${formatCurrency(subtotal)}</td>
          </tr>
          ${taxHtmlRow}
          <tr>
            <td style="padding:4px 0;color:#4b5563;">Delivery Charge</td>
            <td style="padding:4px 0;text-align:right;">${formatCurrency(deliveryCharge)}</td>
          </tr>
          ${discountHtmlRow}
          ${superCoinsHtmlRow}
          <tr>
            <td style="padding:8px 0 0;font-weight:700;font-size:16px;border-top:1px solid #e5e7eb;">Total</td>
            <td style="padding:8px 0 0;text-align:right;font-weight:700;font-size:16px;border-top:1px solid #e5e7eb;">${formatCurrency(totalAmount)}</td>
          </tr>
        </table>
        ${addressHtml}
        <p style="margin:24px 0 0;font-size:13px;color:#6b7280;">Thank you for shopping with ${escapeHtml(companyName)}!</p>
      </div>
    </div>`.trim();

  return {
    subject,
    text: textParts.join("\n"),
    html,
  };
};

/**
 * Sends an order placement confirmation email via Nodemailer.
 * Never throws so Firestore triggers are not disrupted.
 * @param {Object} orderData
 * @param {Object} options
 * @return {Promise<Object>}
 */
export const sendOrderPlacedEmail = async (orderData = {}, options = {}) => {
  const env = options.env || process.env;

  if (String(env.ENABLE_EMAIL_NOTIFICATIONS || "").trim().toLowerCase() === "false") {
    return {
      success: false,
      skipped: true,
      reason: "Email notifications disabled",
    };
  }

  if (orderData.isSampleOrder === true || orderData.skipNotifications === true) {
    return {
      success: false,
      skipped: true,
      reason: "Sample or skipped order",
    };
  }

  const userId = options.userId || orderData.userId || orderData.customerId || "";
  const recipientEmail = await resolveOrderRecipientEmail(orderData, userId, options);

  if (!recipientEmail) {
    return {
      success: false,
      skipped: true,
      reason: "Missing or invalid recipient email",
    };
  }

  const transporter = options.transporter || getEmailTransporter(env);
  if (!transporter) {
    logWarn("Order placement email skipped: SMTP transporter not configured", {
      orderId: orderData.orderId || orderData.orderDocId,
    });
    return {
      success: false,
      skipped: true,
      reason: "SMTP transporter not configured",
    };
  }

  const companyInfo = options.companyInfo || await resolveCompanyInfo(env);
  const from = String(
      env.EMAIL_FROM || env.SMTP_FROM || env.SMTP_USER || "no-reply@malayalibazaar.de",
  ).trim();
  const {subject, text, html} = buildOrderPlacedEmailContent(orderData, companyInfo);

  try {
    const info = await transporter.sendMail({
      from,
      to: recipientEmail,
      subject,
      text,
      html,
    });
    logInfo("Order placement email sent", {
      orderId: orderData.orderId || orderData.orderDocId,
      to: recipientEmail,
      messageId: info?.messageId || null,
    });
    return {
      success: true,
      to: recipientEmail,
      messageId: info?.messageId || null,
    };
  } catch (error) {
    logError("Failed to send order placement email", {
      orderId: orderData.orderId || orderData.orderDocId,
      to: recipientEmail,
      error: error.message,
    });
    return {
      success: false,
      error: error.message,
    };
  }
};
