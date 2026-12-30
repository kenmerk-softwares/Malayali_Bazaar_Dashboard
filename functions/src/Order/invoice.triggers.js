/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {logInfo, logError} from "../../shared/logger.js";
import {generateAndStoreOrderInvoice} from "./invoice.service.js";

/**
 * Automatically generates and stores a PDF invoice in Cloud Storage
 * whenever a new order document is created in Firestore.
 */
export const onOrderCreatedInvoiceTrigger = onDocumentCreated(
    {
      document: "orders/{orderId}",
      database: "default",
    },
    async (event) => {
      const orderDocId = event.params.orderId;
      const orderData = event.data?.data();

      if (!orderData) return;
      if (orderData.invoicePath) return;

      try {
        const storagePath = await generateAndStoreOrderInvoice(orderDocId, orderData);
        logInfo(`Generated order invoice PDF for ${orderDocId}`, {
          orderId: orderData.orderId || orderDocId,
          storagePath,
        });
      } catch (error) {
        logError(`Failed to generate order invoice PDF for ${orderDocId}:`, {
          orderId: orderData.orderId || orderDocId,
          error: error.message,
        });
      }
    },
);
