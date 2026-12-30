/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onSchedule} from "firebase-functions/v2/scheduler";
import {reconcilePendingCheckoutsService} from "./stripe.service.js";
import {logInfo, logError} from "../../shared/logger.js";

export const reconcilePendingCheckouts = onSchedule(
    {
      schedule: "every 15 minutes",
      region: "europe-west1",
    },
    async () => {
      try {
        const result = await reconcilePendingCheckoutsService();
        if (result.expiredCount > 0 || result.retriedCount > 0) {
          logInfo("Reconciled pending Stripe checkouts", result);
        }
      } catch (err) {
        logError("Pending Stripe checkout reconciliation failed:", {error: err.message});
      }
    },
);
