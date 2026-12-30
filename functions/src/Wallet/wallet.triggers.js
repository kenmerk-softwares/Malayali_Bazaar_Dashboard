/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {logInfo, logError} from "../../shared/logger.js";
import {awardSignupBonusService} from "./wallet.service.js";

const REGION = "europe-west1";
const DATABASE = "default";

/**
 * Trigger: Awards welcome/signup Super Coins bonus when a new user document is created.
 */
export const onUserSignupBonusTrigger = onDocumentCreated(
    {document: "users/{userId}", region: REGION, database: DATABASE},
    async (event) => {
      const userData = event.data?.data();
      if (!userData) return;

      const userId = event.params.userId;
      try {
        const result = await awardSignupBonusService(userId);
        if (result?.applied) {
          logInfo("Awarded signup bonus Super Coins", {
            userId,
            balanceAfter: result.balanceAfter,
          });
        }
      } catch (error) {
        logError("Failed to award signup bonus Super Coins", {
          userId,
          error: error?.message || String(error),
        });
      }
    },
);
