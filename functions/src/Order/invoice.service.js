/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import PDFDocument from "pdfkit";
import {FieldValue} from "firebase-admin/firestore";
import {db, storage} from "../../shared/config.js";

/**
 * Formats a numeric value as EUR currency.
 * @param {number|string} value
 * @return {string}
 */
function formatEur(value) {
  const num = Number(value || 0);
  return `EUR ${Number.isFinite(num) ? num.toFixed(2) : "0.00"}`;
}

/**
 * Formats an order date string or Firestore Timestamp into YYYY-MM-DD.
 * @param {*} rawDate
 * @return {string}
 */
function formatOrderDate(rawDate) {
  if (!rawDate) return new Date().toISOString().slice(0, 10);
  if (typeof rawDate.toDate === "function") {
    return rawDate.toDate().toISOString().slice(0, 10);
  }
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return String(rawDate);
  return parsed.toISOString().slice(0, 10);
}

/**
 * Renders a PDF invoice buffer for an order using PDFKit.
 * @param {string} orderDocId
 * @param {Object} order
 * @return {Promise<Buffer>}
 */
export function buildOrderInvoicePdfBuffer(orderDocId, order = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({size: "A4", margin: 50});
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const orderNumber = order.orderId || orderDocId;
    const orderDate = formatOrderDate(order.orderDate || order.createdAt);
    const addr = order.deliveryAddress || {};

    // Header
    doc.fontSize(20).font("Helvetica-Bold").text("ASIANAVENUE", 50, 50);
    doc.fontSize(10).font("Helvetica").text("AsianAvenue", 50, 74);

    doc.fontSize(20).font("Helvetica-Bold").text("INVOICE", 350, 50, {align: "right"});
    doc.fontSize(10).font("Helvetica")
        .text(`Invoice / Order #: ${orderNumber}`, 300, 76, {align: "right"})
        .text(`Date: ${orderDate}`, 300, 91, {align: "right"})
        .text(`Payment: ${order.paymentMethod || "N/A"} (${order.paymentStatus || "Pending"})`, 300, 106, {align: "right"});

    doc.moveTo(50, 130).lineTo(545, 130).strokeColor("#cccccc").stroke();

    // Bill To / Delivery Address
    doc.fontSize(11).font("Helvetica-Bold").fillColor("#000000").text("Bill / Deliver To:", 50, 145);
    doc.fontSize(10).font("Helvetica")
        .text(order.customerName || addr.fullName || "Customer", 50, 162);

    const addressLines = [
      addr.addressLine,
      [addr.postalCode, addr.city].filter(Boolean).join(" "),
      [addr.state, addr.country].filter(Boolean).join(", "),
      order.customerPhone || addr.phone ? `Phone: ${order.customerPhone || addr.phone}` : null,
      order.customerEmail ? `Email: ${order.customerEmail}` : null,
    ].filter(Boolean);

    let y = 177;
    addressLines.forEach((line) => {
      doc.text(line, 50, y);
      y += 14;
    });

    y = Math.max(y + 15, 250);

    // Table Header
    const drawTableHeader = (topY) => {
      doc.rect(50, topY, 495, 22).fill("#f3f4f6");
      doc.fillColor("#111827").fontSize(9).font("Helvetica-Bold");
      doc.text("Item", 56, topY + 6, {width: 240});
      doc.text("Qty", 300, topY + 6, {width: 50, align: "right"});
      doc.text("Unit Price", 360, topY + 6, {width: 85, align: "right"});
      doc.text("Total", 455, topY + 6, {width: 84, align: "right"});
      return topY + 28;
    };

    y = drawTableHeader(y);
    doc.font("Helvetica").fontSize(9).fillColor("#000000");

    const items = Array.isArray(order.items) ? order.items : [];
    items.forEach((item) => {
      if (y > 720) {
        doc.addPage();
        y = drawTableHeader(50);
        doc.font("Helvetica").fontSize(9).fillColor("#000000");
      }

      const name = item.productName || item.name || item.productId || "Item";
      const qty = Number(item.quantity || 1);
      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const lineTotal = Number(item.itemSubtotal ?? item.total ?? unitPrice * qty);

      doc.text(String(name), 56, y, {width: 240});
      doc.text(String(qty), 300, y, {width: 50, align: "right"});
      doc.text(formatEur(unitPrice), 360, y, {width: 85, align: "right"});
      doc.text(formatEur(lineTotal), 455, y, {width: 84, align: "right"});
      y += 20;
    });

    if (y > 660) {
      doc.addPage();
      y = 50;
    }

    y += 10;
    doc.moveTo(320, y).lineTo(545, y).strokeColor("#cccccc").stroke();
    y += 10;

    const addSummaryRow = (label, value, bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9.5);
      doc.text(label, 330, y, {width: 115, align: "right"});
      doc.text(formatEur(value), 455, y, {width: 84, align: "right"});
      y += bold ? 18 : 15;
    };

    const subtotal = Number(order.grossSubtotal ?? order.subtotal ?? 0);
    const tax = Number(order.taxCollected ?? order.tax ?? 0);
    const delivery = Number(order.deliveryCharge ?? order.shipping ?? 0);
    const discount = Number(order.discount ?? 0);
    const coinDiscount = Number(order.coinDiscountAmount ?? 0);
    const total = Number(order.totalAmount ?? order.total ?? 0);

    addSummaryRow("Subtotal:", subtotal);
    if (tax > 0) addSummaryRow("Tax (incl.):", tax);
    addSummaryRow("Delivery:", delivery);
    if (discount > 0) addSummaryRow("Promo Discount:", -discount);
    if (coinDiscount > 0) addSummaryRow("Coin Discount:", -coinDiscount);

    y += 2;
    doc.moveTo(320, y).lineTo(545, y).strokeColor("#111827").stroke();
    y += 8;
    addSummaryRow("Total:", total, true);

    doc.end();
  });
}

/**
 * Generates an invoice PDF for an order, uploads it to Cloud Storage,
 * and records the storage path on the Firestore order document.
 * @param {string} orderDocId
 * @param {Object} order
 * @return {Promise<string>} Storage object path
 */
export async function generateAndStoreOrderInvoice(orderDocId, order) {
  const pdfBuffer = await buildOrderInvoicePdfBuffer(orderDocId, order);
  const storagePath = `invoices/orders/${orderDocId}.pdf`;
  const file = storage.bucket().file(storagePath);

  await file.save(pdfBuffer, {
    contentType: "application/pdf",
    resumable: false,
    metadata: {
      metadata: {
        orderDocId,
        orderId: String(order?.orderId || orderDocId),
      },
    },
  });

  await db.collection("orders").doc(orderDocId).update({
    invoicePath: storagePath,
    invoiceGeneratedAt: FieldValue.serverTimestamp(),
  });

  return storagePath;
}
