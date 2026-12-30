/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import Joi from "joi";
import {FieldPath, FieldValue} from "firebase-admin/firestore";
import {getMessaging} from "firebase-admin/messaging";
import {db} from "../../shared/config.js";
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {requireActiveAdmin} from "../../shared/utils.js";
import {logInfo, logError} from "../../shared/logger.js";

const TOKEN_BATCH_SIZE = 500;
const FIRESTORE_BATCH_SIZE = 450;
const USER_PAGE_SIZE = 450;
const SUBSCRIPTION_BATCH_SIZE = 1000;
const NEARBY_RADIUS_KM = 5;

const AUDIENCES = [
  "all_users",
  "all_android_users",
  "all_ios_users",
  "all_web_users",
  "normal",
  "monthly_van",
  "courier",
];

const DELIVERY_AUDIENCES = [
  "normal",
  "monthly_van",
  "courier",
];

const PLATFORM_TOPICS = {
  web: "all_web_users",
  android: "all_android_users",
  ios: "all_ios_users",
};

const INVALID_TOKEN_CODES = [
  "messaging/invalid-registration-token",
  "messaging/registration-token-not-registered",
];

const notificationSchema = Joi.object({
  targetType: Joi.string()
      .valid("token", "topic")
      .required(),
  userId: Joi.when("targetType", {
    is: "token",
    then: Joi.string().trim().required(),
    otherwise: Joi.forbidden(),
  }),
  audience: Joi.when("targetType", {
    is: "topic",
    then: Joi.string().valid(...AUDIENCES).required(),
    otherwise: Joi.forbidden(),
  }),
  title: Joi.string()
      .trim()
      .min(1)
      .max(100)
      .required(),
  body: Joi.string()
      .trim()
      .min(1)
      .max(500)
      .required(),
  type: Joi.string()
      .trim()
      .uppercase()
      .default("GENERAL"),
});

const validatePushNotification = (data = {}) => {
  const {error, value} = notificationSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
    convert: true,
  });

  if (error) {
    return {
      success: false,
      error: error.details
          .map((item) => item.message)
          .join(", "),
    };
  }

  return {
    success: true,
    data: value,
  };
};

const getTokenRecords = (userData = {}) => {
  const fcmToken = userData.fcmToken || {};
  const records = [];

  Object.keys(PLATFORM_TOPICS).forEach((platform) => {
    const platformTokens = Array.isArray(fcmToken[platform]) ?
      fcmToken[platform] :
      [];

    platformTokens.forEach((item) => {
      const token =
        typeof item === "string" ?
          item :
          item?.token;

      if (typeof token === "string" && token.trim()) {
        records.push({
          token: token.trim(),
          platform,
        });
      }
    });
  });
  const uniqueRecords = new Map();

  records.forEach((record) => {
    if (!uniqueRecords.has(record.token)) {
      uniqueRecords.set(record.token, record);
    }
  });

  return [...uniqueRecords.values()];
};

const getUserTokens = (userData = {}) => {
  return getTokenRecords(userData).map(
      (record) => record.token,
  );
};

const removeInvalidTokens = async (
    userId,
    invalidTokens,
    collectionName = "users",
) => {
  if (!invalidTokens.length) return;

  const invalidSet = new Set(invalidTokens);

  const userRef = db.collection(collectionName).doc(userId);

  await db.runTransaction(async (transaction) => {
    const userDoc = await transaction.get(userRef);

    if (!userDoc.exists) return;

    const fcmToken = userDoc.data()?.fcmToken || {};

    const updates = {};

    Object.keys(PLATFORM_TOPICS).forEach((platform) => {
      const currentTokens = Array.isArray(fcmToken[platform]) ?
        fcmToken[platform] :
        [];

      updates[`fcmToken.${platform}`] = currentTokens.filter(
          (item) => {
            const token =
            typeof item === "string" ?
              item :
              item?.token;

            return !invalidSet.has(token);
          },
      );
    });

    transaction.update(userRef, updates);
  });
};

const saveNotification = async (userId, data, notificationId = null) => {
  const notificationRef = db
      .collection("users")
      .doc(userId)
      .collection("notifications");

  const documentRef = notificationId ?
    notificationRef.doc(notificationId) :
    notificationRef.doc();

  await documentRef.set({
    title: data.title,
    body: data.body,
    type: data.type || "GENERAL",
    createdAt: FieldValue.serverTimestamp(),
    read: false,
  });

  return documentRef.id;
};

const saveBroadcastNotifications = async (
    users,
    data,
    campaignId,
) => {
  let savedCount = 0;

  for (
    let i = 0;
    i < users.length;
    i += FIRESTORE_BATCH_SIZE
  ) {
    const batch = db.batch();

    const currentUsers = users.slice(
        i,
        i + FIRESTORE_BATCH_SIZE,
    );

    currentUsers.forEach((user) => {
      const notificationRef = db
          .collection("users")
          .doc(user.id)
          .collection("notifications")
          .doc(campaignId);

      batch.set(notificationRef, {
        title: data.title,
        body: data.body,
        type: data.type || "GENERAL",
        createdAt: FieldValue.serverTimestamp(),
        read: false,
      });
    });

    await batch.commit();

    savedCount += currentUsers.length;
  }

  return savedCount;
};

const getMessageData = (data, notificationId) => ({
  title: String(data.title),
  body: String(data.body),
  type: String(data.type || "GENERAL"),
  notificationId: String(notificationId),
  sound: "default",
});

const sendToTokens = async (
    tokens,
    data,
    notificationId,
    tokenOwners = new Map(),
    collectionName = "users",
) => {
  const uniqueTokens = [...new Set(tokens)].filter(Boolean);

  if (!uniqueTokens.length) {
    return {
      totalTokens: 0,
      successCount: 0,
      failureCount: 0,
      removedInvalidTokens: 0,
      message: "No FCM tokens registered.",
    };
  }

  const messaging = getMessaging();

  let successCount = 0;
  let failureCount = 0;
  const invalidByUser = new Map();

  for (
    let i = 0;
    i < uniqueTokens.length;
    i += TOKEN_BATCH_SIZE
  ) {
    const batchTokens = uniqueTokens.slice(
        i,
        i + TOKEN_BATCH_SIZE,
    );

    const response = await messaging.sendEachForMulticast({
      tokens: batchTokens,

      data: getMessageData(data, notificationId),

      webpush: {
        headers: {
          Urgency: "high",
        },
      },
    });

    successCount += response.successCount;
    failureCount += response.failureCount;

    if (Array.isArray(response.responses)) {
      response.responses.forEach((result, index) => {
        if (
          !result.success &&
          INVALID_TOKEN_CODES.includes(result.error?.code)
        ) {
          const badToken = batchTokens[index];
          const ownerId = tokenOwners.get(badToken);
          if (ownerId) {
            const list = invalidByUser.get(ownerId) || [];
            list.push(badToken);
            invalidByUser.set(ownerId, list);
          }
        }
      });
    }
  }

  let removedInvalidTokens = 0;
  for (const [ownerId, badTokens] of invalidByUser.entries()) {
    await removeInvalidTokens(ownerId, badTokens, collectionName);
    removedInvalidTokens += badTokens.length;
  }

  return {
    totalTokens: uniqueTokens.length,
    successCount,
    failureCount,
    removedInvalidTokens,
  };
};

const sendToCustomer = async (userId, data) => {
  let userData = data.userData;
  if (userData === undefined) {
    const userRef = db.collection("users").doc(userId);
    const userDoc = await userRef.get();
    userData = userDoc.exists ? (userDoc.data() || {}) : null;
  }

  if (!userData) {
    return {
      success: false,
      error: "Customer account not found.",
    };
  }

  const tokens = getUserTokens(userData);

  const notificationId = await saveNotification(
      userId,
      data,
  );

  if (!tokens.length) {
    return {
      success: true,
      message: "Notification saved, but no FCM tokens are registered.",
      notificationId,
      delivery: {
        totalTokens: 0,
        successCount: 0,
        failureCount: 0,
      },
    };
  }

  const messaging = getMessaging();

  let successCount = 0;
  let failureCount = 0;

  const invalidTokens = [];

  for (
    let i = 0;
    i < tokens.length;
    i += TOKEN_BATCH_SIZE
  ) {
    const batchTokens = tokens.slice(
        i,
        i + TOKEN_BATCH_SIZE,
    );

    const response = await messaging.sendEachForMulticast({
      tokens: batchTokens,

      data: getMessageData(data, notificationId),

      webpush: {
        headers: {
          Urgency: "high",
        },
      },
    });

    successCount += response.successCount;
    failureCount += response.failureCount;

    response.responses.forEach((result, index) => {
      if (
        !result.success &&
        INVALID_TOKEN_CODES.includes(result.error?.code)
      ) {
        invalidTokens.push(batchTokens[index]);
      }

      if (!result.success) {
        logInfo(
            `FCM delivery failed: ${result.error?.code ||
          result.error?.message
            }`,
        );
      }
    });
  }

  if (invalidTokens.length) {
    await removeInvalidTokens(userId, invalidTokens);
  }

  return {
    success: true,
    message: "Customer notification processed.",
    notificationId,
    delivery: {
      totalTokens: tokens.length,
      successCount,
      failureCount,
      removedInvalidTokens: invalidTokens.length,
    },
  };
};

const getCoordinates = (userData = {}) => {
  const location = userData.location || {};

  const latitude = Number(
      location.latitude ?? location.lat,
  );

  const longitude = Number(
      location.longitude ?? location.lng,
  );

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return {
    latitude,
    longitude,
  };
};

const calculateDistanceKm = (point1, point2) => {
  const toRadians = (degrees) => degrees * (Math.PI / 180);

  const earthRadiusKm = 6371;

  const latDifference = toRadians(
      point2.latitude - point1.latitude,
  );

  const lngDifference = toRadians(
      point2.longitude - point1.longitude,
  );

  const a =
    Math.sin(latDifference / 2) ** 2 +
    Math.cos(toRadians(point1.latitude)) *
    Math.cos(toRadians(point2.latitude)) *
    Math.sin(lngDifference / 2) ** 2;

  return (
    2 *
    earthRadiusKm *
    Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a),
    )
  );
};

const getShopCoordinates = () => {
  const latitude = Number(process.env.SHOP_LATITUDE);
  const longitude = Number(process.env.SHOP_LONGITUDE);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return {
    latitude,
    longitude,
  };
};

const getDeliveryPlaceTypeMap = async () => {
  const snap = await db.collection("delivery_places").get();
  const map = new Map();
  snap.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const rawType = String(
        data.deliveryType || data.delivery_type || "normal",
    ).toLowerCase();
    const normalized = rawType.includes("van") ?
      "monthly_van" :
      rawType.includes("courier") ?
        "courier" :
        "normal";
    map.set(docSnap.id, normalized);
  });
  return map;
};

const isWithinNormalRadius = (user, shopCoordinates) => {
  if (!shopCoordinates) return false;
  const customerCoordinates = getCoordinates(user);
  if (!customerCoordinates) return false;
  return (
    calculateDistanceKm(shopCoordinates, customerCoordinates) <=
    NEARBY_RADIUS_KM
  );
};

const resolveUserDeliveryType = (user, shopCoordinates, placeTypeMap) => {
  const explicit = String(
      user.deliveryType || user.delivery_type || "",
  ).toLowerCase();
  if (
    explicit === "normal" ||
    explicit === "monthly_van" ||
    explicit === "courier"
  ) {
    return explicit;
  }

  if (user.placeId && placeTypeMap?.has(user.placeId)) {
    return placeTypeMap.get(user.placeId);
  }

  if (isWithinNormalRadius(user, shopCoordinates)) {
    return "normal";
  }

  return "courier";
};

const filterUsersForAudience = (
    users,
    audience,
    shopCoordinates = null,
    placeTypeMap = null,
) => {
  if (audience === "all_users") {
    return users;
  }

  if (audience === "all_web_users") {
    return users.filter((user) =>
      getTokenRecords(user).some(
          (record) => record.platform === "web",
      ),
    );
  }

  if (audience === "all_android_users") {
    return users.filter((user) =>
      getTokenRecords(user).some(
          (record) => record.platform === "android",
      ),
    );
  }

  if (audience === "all_ios_users") {
    return users.filter((user) =>
      getTokenRecords(user).some(
          (record) => record.platform === "ios",
      ),
    );
  }

  if (DELIVERY_AUDIENCES.includes(audience)) {
    const center = shopCoordinates || getShopCoordinates();

    return users.filter(
        (user) =>
          resolveUserDeliveryType(user, center, placeTypeMap) === audience,
    );
  }

  return [];
};

const getAudienceSelectFields = (audience) => {
  if (audience === "all_users") return [];
  if (DELIVERY_AUDIENCES.includes(audience)) {
    return ["location", "fcmToken", "placeId", "deliveryType"];
  }
  return ["fcmToken"];
};

const paginateUsersInBatches = async ({
  selectFields = null,
  pageSize = USER_PAGE_SIZE,
  onBatch,
}) => {
  let lastDoc = null;
  let totalScanned = 0;
  let hasMore = true;

  while (hasMore) {
    let baseQuery = db.collection("users");

    if (
      Array.isArray(selectFields) &&
      typeof baseQuery.select === "function"
    ) {
      baseQuery = baseQuery.select(...selectFields);
    }

    let pageQuery = baseQuery
        .orderBy(FieldPath.documentId())
        .limit(pageSize);

    if (lastDoc) {
      pageQuery = pageQuery.startAfter(lastDoc);
    }

    const snapshot = await pageQuery.get();
    if (snapshot.empty) {
      hasMore = false;
      break;
    }

    totalScanned += snapshot.docs.length;
    const usersBatch = snapshot.docs.map((document) => ({
      id: document.id,
      ...document.data(),
    }));

    await onBatch(usersBatch);

    if (snapshot.docs.length < pageSize) {
      hasMore = false;
    } else {
      lastDoc = snapshot.docs[snapshot.docs.length - 1];
    }
  }

  return totalScanned;
};

const sendToTopic = async (
    audience,
    data,
    campaignId,
) => {
  const topicMap = {
    all_users: "all_users",
    all_web_users: "all_web_users",
    all_android_users: "all_android_users",
    all_ios_users: "all_ios_users",
  };

  const topic = topicMap[audience];

  if (!topic) {
    throw new Error("Invalid FCM topic.");
  }

  const messageId = await getMessaging().send({
    topic,

    data: getMessageData(data, campaignId),

    webpush: {
      headers: {
        Urgency: "high",
      },
    },
  });

  return {
    pushSuccess: true,
    topic,
    messageId,
  };
};

const sendTargetedDeliveryNotification = async (data) => {
  const shopCoordinates = getShopCoordinates();
  const placeTypeMap = await getDeliveryPlaceTypeMap();
  const campaignId = db
      .collection("_notificationCampaigns")
      .doc().id;

  let recipientCount = 0;
  let savedCount = 0;
  const tokens = [];
  const tokenOwners = new Map();

  await paginateUsersInBatches({
    selectFields: getAudienceSelectFields(data.audience),
    pageSize: FIRESTORE_BATCH_SIZE,
    onBatch: async (batchUsers) => {
      const matched = filterUsersForAudience(
          batchUsers,
          data.audience,
          shopCoordinates,
          placeTypeMap,
      );

      if (!matched.length) return;

      recipientCount += matched.length;
      savedCount += await saveBroadcastNotifications(
          matched,
          data,
          campaignId,
      );

      matched.forEach((user) => {
        getTokenRecords(user).forEach((record) => {
          tokens.push(record.token);
          if (!tokenOwners.has(record.token)) {
            tokenOwners.set(record.token, user.id);
          }
        });
      });
    },
  });

  const delivery = await sendToTokens(
      tokens,
      data,
      campaignId,
      tokenOwners,
  );

  return {
    success: true,
    message: "Delivery notification processed.",
    notificationId: campaignId,
    recipientCount,
    savedCount,
    delivery,
  };
};

const saveTopicBroadcastDocument = async (data, campaignId) => {
  await db.collection("broadcast_notifications").doc(campaignId).set({
    title: data.title,
    body: data.body,
    type: data.type || "GENERAL",
    audience: data.audience,
    createdAt: FieldValue.serverTimestamp(),
  });
  return 1;
};

const sendTopicNotification = async (data) => {
  const campaignId = db
      .collection("_notificationCampaigns")
      .doc().id;

  const savedCount = await saveTopicBroadcastDocument(data, campaignId);

  if (DELIVERY_AUDIENCES.includes(data.audience)) {
    return {
      success: true,
      message: "Broadcast saved.",
      notificationId: campaignId,
      audience: data.audience,
      savedCount,
      delivery: {
        skipped: true,
        broadcastOnly: true,
      },
    };
  }

  try {
    const delivery = await sendToTopic(
        data.audience,
        data,
        campaignId,
    );

    return {
      success: true,
      message: "Notification submitted to Firebase.",
      notificationId: campaignId,
      audience: data.audience,
      savedCount,
      delivery,
    };
  } catch (error) {
    logInfo(
        `Topic notification failed: ${error.message}`,
    );

    return {
      success: true,
      message: "Broadcast saved, but topic delivery failed.",
      notificationId: campaignId,
      audience: data.audience,
      savedCount,
      delivery: {
        pushSuccess: false,
        error: error.message,
      },
    };
  }
};

const sendPushNotificationService = async (data) => {
  try {
    if (data.targetType === "token") {
      return await sendToCustomer(data.userId, data);
    }

    if (data.targetType === "topic") {
      return await sendTopicNotification(data);
    }

    return {
      success: false,
      error: "Invalid notification target.",
    };
  } catch (error) {
    logInfo(
        `Push notification failed: ${error.message}`,
    );

    return {
      success: false,
      error: error.message ||
        "Unable to send push notification.",
    };
  }
};

const sendPushNotification = callableWrapper(async (req) => {
  await requireActiveAdmin(
      req,
      "You are not authorized to send notifications.",
  );

  const validationResult = validatePushNotification(
      req.data || {},
  );

  if (!validationResult.success) {
    return validationResult;
  }

  return sendPushNotificationService(
      validationResult.data,
  );
});

const syncNotificationTopics = callableWrapper(async (req) => {
  if (!req.auth?.uid) {
    return {
      success: false,
      error: "Authentication is required.",
    };
  }

  const userId = req.auth.uid;

  const userDoc = await db
      .collection("users")
      .doc(userId)
      .get();

  if (!userDoc.exists) {
    return {
      success: false,
      error: "Customer account not found.",
    };
  }

  const userData = userDoc.data() || {};
  const records = getTokenRecords(userData);

  if (!records.length) {
    return {
      success: true,
      message: "No FCM tokens are registered.",
      subscribedCount: 0,
    };
  }

  let userPlaceTypeMap = null;
  if (userData.placeId) {
    const placeSnap = await db
        .collection("delivery_places")
        .doc(userData.placeId)
        .get();
    if (placeSnap.exists) {
      const pData = placeSnap.data() || {};
      const rawType = String(
          pData.deliveryType || pData.delivery_type || "normal",
      ).toLowerCase();
      const normalized = rawType.includes("van") ?
        "monthly_van" :
        rawType.includes("courier") ?
          "courier" :
          "normal";
      userPlaceTypeMap = new Map([[userData.placeId, normalized]]);
    }
  }

  const userDeliveryType = resolveUserDeliveryType(
      userData,
      getShopCoordinates(),
      userPlaceTypeMap,
  );
  const activeDeliveryTopic = userDeliveryType;
  const allTokens = [...new Set(records.map((record) => record.token))];

  const subscriptions = [
    {
      topic: "all_users",
      tokens: allTokens,
    },
    {
      topic: activeDeliveryTopic,
      tokens: allTokens,
    },
    ...Object.entries(PLATFORM_TOPICS).map(
        ([platform, topic]) => ({
          topic,
          tokens: [
            ...new Set(
                records
                    .filter(
                        (record) => record.platform === platform,
                    )
                    .map((record) => record.token),
            ),
          ],
        }),
    ),
  ];

  const messaging = getMessaging();
  const results = [];

  for (const subscription of subscriptions) {
    if (!subscription.tokens.length) continue;

    for (
      let i = 0;
      i < subscription.tokens.length;
      i += SUBSCRIPTION_BATCH_SIZE
    ) {
      const tokens = subscription.tokens.slice(
          i,
          i + SUBSCRIPTION_BATCH_SIZE,
      );

      const result = await messaging.subscribeToTopic(
          tokens,
          subscription.topic,
      );

      results.push({
        topic: subscription.topic,
        successCount: result.successCount,
        failureCount: result.failureCount,
      });
    }
  }

  // Unsubscribe from inactive delivery topics when address/place changes
  for (const deliveryTopic of DELIVERY_AUDIENCES) {
    if (deliveryTopic === activeDeliveryTopic || !allTokens.length) continue;

    for (let i = 0; i < allTokens.length; i += SUBSCRIPTION_BATCH_SIZE) {
      await messaging.unsubscribeFromTopic(
          allTokens.slice(i, i + SUBSCRIPTION_BATCH_SIZE),
          deliveryTopic,
      );
    }
  }

  return {
    success: true,
    message: "Notification topics synchronized.",
    subscribedCount: records.length,
    results,
  };
});

/**
 * Replaces {{variable_name}} placeholders in template text.
 * @param {string} content
 * @param {Object} variables
 * @return {string}
 */
const renderTemplateText = (content = "", variables = {}) => {
  return String(content).replace(
      /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
      (match, key) => {
        const value = variables[key];
        return value !== undefined && value !== null ? String(value) : match;
      },
  );
};

const TEMPLATE_CACHE_TTL_MS = 60 * 1000;
const templateCache = new Map();

/**
 * Clears the in-memory notification template cache.
 */
const clearNotificationTemplateCache = () => {
  templateCache.clear();
};

/**
 * Loads a notification template from notification_templates with short-TTL
 * in-memory caching to avoid repeated Firestore reads on warm instances.
 * @param {string} templateId
 * @return {Promise<Object>}
 */
const getNotificationTemplate = async (templateId) => {
  const now = Date.now();
  const cached = templateCache.get(templateId);
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }

  const templateSnap = await db
      .collection("notification_templates")
      .doc(templateId)
      .get();

  const value = {
    exists: templateSnap.exists,
    data: templateSnap.exists ? (templateSnap.data() || {}) : null,
  };

  templateCache.set(templateId, {
    value,
    expiresAt: now + TEMPLATE_CACHE_TTL_MS,
  });

  return value;
};

/**
 * Loads an Active template from notification_templates, renders placeholders,
 * and sends a customer push notification via sendPushNotificationService.
 * Never throws so caller transactions/triggers are not disrupted.
 * @param {string} templateId
 * @param {string} userId
 * @param {Object} variables
 * @param {Object} options
 * @return {Promise<Object>}
 */
const sendTemplatedNotification = async (
    templateId,
    userId,
    variables = {},
    options = {},
) => {
  if (!templateId || !userId) {
    return {
      success: false,
      skipped: true,
      reason: "Missing templateId or userId",
    };
  }

  try {
    const templateEntry = await getNotificationTemplate(templateId);

    if (!templateEntry.exists) {
      return {success: false, skipped: true, reason: "Template not found"};
    }

    const template = templateEntry.data || {};
    if (template.status !== "Active") {
      return {success: false, skipped: true, reason: "Template is inactive"};
    }

    const title = renderTemplateText(template.title || "", variables)
        .trim()
        .slice(0, 100);
    const body = renderTemplateText(template.message || "", variables)
        .trim()
        .slice(0, 500);

    if (!title || !body) {
      return {
        success: false,
        skipped: true,
        reason: "Rendered title or body is empty",
      };
    }

    return await sendPushNotificationService({
      targetType: "token",
      userId,
      title,
      body,
      type: templateId,
      ...(options.orderId ? {orderId: options.orderId} : {}),
      ...(options.url ? {url: options.url} : {}),
      ...(options.userData !== undefined ? {userData: options.userData} : {}),
    });
  } catch (error) {
    logError("Templated notification failed:", {
      templateId,
      userId,
      error: error.message,
    });
    return {success: false, error: error.message};
  }
};

/**
 * Loads an Active template from notification_templates, renders placeholders,
 * and writes an alert to admin_notification for the dashboard inbox.
 * @param {string} templateId
 * @param {Object} variables
 * @param {Object} extra
 * @return {Promise<Object>}
 */
const sendAdminTemplatedNotification = async (
    templateId,
    variables = {},
    extra = {},
) => {
  if (!templateId) {
    return {success: false, skipped: true, reason: "Missing templateId"};
  }

  try {
    const templateEntry = await getNotificationTemplate(templateId);

    if (!templateEntry.exists) {
      return {success: false, skipped: true, reason: "Template not found"};
    }

    const template = templateEntry.data || {};
    if (template.status !== "Active") {
      return {success: false, skipped: true, reason: "Template is inactive"};
    }

    const title = renderTemplateText(template.title || "", variables)
        .trim()
        .slice(0, 120);
    const message = renderTemplateText(template.message || "", variables)
        .trim()
        .slice(0, 500);

    if (!title || !message) {
      return {
        success: false,
        skipped: true,
        reason: "Rendered title or message is empty",
      };
    }

    const ref = await db.collection("admin_notification").add({
      title,
      message,
      body: message,
      type: extra.severity || "warning",
      templateId,
      status: "Unread",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
      ...(extra.orderId ? {orderId: extra.orderId} : {}),
      ...(extra.orderDocId ? {orderDocId: extra.orderDocId} : {}),
      ...(extra.details ? {details: extra.details} : {}),
    });

    return {success: true, notificationId: ref.id};
  } catch (error) {
    logError("Admin templated notification failed:", {
      templateId,
      error: error.message,
    });
    return {success: false, error: error.message};
  }
};

/**
 * Sends an FCM push notification to all active admins in adminUsers.
 * @param {Object} data
 * @param {string} notificationId
 * @return {Promise<Object>}
 */
const sendPushToAdmins = async (data, notificationId) => {
  const adminSnap = await db.collection("adminUsers").get();
  const tokens = [];
  const tokenOwners = new Map();

  adminSnap.docs.forEach((docSnap) => {
    const admin = docSnap.data() || {};
    if (
      admin.status === false ||
      admin.isActive === false ||
      admin.active === false
    ) {
      return;
    }

    getTokenRecords(admin).forEach((record) => {
      tokens.push(record.token);
      if (!tokenOwners.has(record.token)) {
        tokenOwners.set(record.token, docSnap.id);
      }
    });
  });

  return sendToTokens(
      tokens,
      data,
      notificationId,
      tokenOwners,
      "adminUsers",
  );
};

export {
  sendPushNotification,
  syncNotificationTopics,
  sendPushNotificationService,
  sendTemplatedNotification,
  sendAdminTemplatedNotification,
  sendPushToAdmins,
  getNotificationTemplate,
  clearNotificationTemplateCache,
  renderTemplateText,
  sendTargetedDeliveryNotification,
  sendTopicNotification,
  sendToTokens,
  filterUsersForAudience,
  paginateUsersInBatches,
  removeInvalidTokens,
};
