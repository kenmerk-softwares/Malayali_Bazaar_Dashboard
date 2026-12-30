/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onCall, HttpsError} from "firebase-functions/v2/https";
import {logger} from "firebase-functions";
import {persistLog} from "./auditLog.js";

export const callableWrapper = (handler) => {
  return onCall({region: "europe-west1"}, async (req) => {
    try {
      if (!req.auth) {
        throw new HttpsError(
            "unauthenticated",
            "You must be logged in to perform this action.",
        );
      }

      const result = await handler(req);

      if (
        result &&
        typeof result === "object" &&
        result.success === undefined
      ) {
        return {
          success: true,
          ...result,
        };
      }

      return result;
    } catch (error) {
      logger.error("Callable function failed", {
        message: error.message,
        stack: error.stack,
      });

      await persistLog({
        level: "error",
        category: "callable",
        action: (req.data && req.data.action) ? String(req.data.action) : "callable.error",
        message: error.message || "An unknown server error occurred.",
        operation: "callable",
        actorId: (req.auth && req.auth.uid) ? req.auth.uid : null,
        meta: {
          code: error.code || "internal",
        },
      });

      if (error instanceof HttpsError) {
        throw error;
      }

      throw new HttpsError(
          "internal",
          error.message || "An unknown server error occurred.",
      );
    }
  });
};
