/* eslint-disable max-len */
import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../shared/config.js";
import {
  DEFAULT_CLOSED_MESSAGE,
  getStoreControls,
} from "../shared/storeControls.js";
import {
  placeOrderService,
  validatePromoCodeService,
} from "../src/Order/order.service.js";
import {createStripeCheckoutSessionService} from "../src/Payment/stripe.service.js";

const createMockDocRef = (store, path) => ({
  id: path.split("/").pop(),
  path,
  collection: () => ({
    async get() {
      return {empty: true, docs: []};
    },
  }),
  async get() {
    const data = store.get(path);
    return {
      exists: data !== undefined,
      id: path.split("/").pop(),
      data: () => (data === undefined ? undefined : {...data}),
    };
  },
});

const mockStoreControlsDb = (controlsData) => {
  const store = new Map();
  if (controlsData !== undefined) {
    store.set("app_settings/store_controls", controlsData);
  }

  db.collection = (colName) => ({
    doc: (docId) => createMockDocRef(store, `${colName}/${docId}`),
  });
};

test("getStoreControls returns all-enabled defaults when document is missing", async () => {
  mockStoreControlsDb(undefined);
  const controls = await getStoreControls();
  assert.deepEqual(controls, {
    acceptingOrders: true,
    closedMessage: DEFAULT_CLOSED_MESSAGE,
    onlinePaymentEnabled: true,
    codEnabled: true,
    promoCodeEnabled: true,
  });
});

test("getStoreControls reads explicit false flags and custom closedMessage", async () => {
  mockStoreControlsDb({
    acceptingOrders: false,
    closedMessage: "Closed for Onam!",
    onlinePaymentEnabled: false,
    codEnabled: true,
    promoCodeEnabled: false,
  });
  const controls = await getStoreControls();
  assert.deepEqual(controls, {
    acceptingOrders: false,
    closedMessage: "Closed for Onam!",
    onlinePaymentEnabled: false,
    codEnabled: true,
    promoCodeEnabled: false,
  });
});

test("validatePromoCodeService rejects when promoCodeEnabled is false", async () => {
  mockStoreControlsDb({promoCodeEnabled: false});
  await assert.rejects(
      () => validatePromoCodeService("user1", {promoCode: "SAVE10"}),
      /Promo codes are currently disabled\./,
  );
});

test("placeOrderService rejects COD when acceptingOrders is false", async () => {
  mockStoreControlsDb({
    acceptingOrders: false,
    closedMessage: "Temporarily paused for inventory.",
  });
  await assert.rejects(
      () => placeOrderService("user1", "u@example.com", {paymentMethod: "Cash on Delivery"}),
      /Temporarily paused for inventory\./,
  );
});

test("placeOrderService rejects COD when codEnabled is false", async () => {
  mockStoreControlsDb({
    acceptingOrders: true,
    codEnabled: false,
    onlinePaymentEnabled: true,
  });
  await assert.rejects(
      () => placeOrderService("user1", "u@example.com", {paymentMethod: "Cash on Delivery"}),
      /Cash on Delivery is currently disabled\./,
  );
});

test("placeOrderService rejects promo code when promoCodeEnabled is false", async () => {
  mockStoreControlsDb({
    acceptingOrders: true,
    codEnabled: true,
    promoCodeEnabled: false,
  });
  await assert.rejects(
      () =>
        placeOrderService("user1", "u@example.com", {
          paymentMethod: "Cash on Delivery",
          promoCode: "SAVE10",
        }),
      /Promo codes are currently disabled\./,
  );
});

test("placeOrderService bypasses storeControls block when verifiedPayment is present", async () => {
  mockStoreControlsDb({
    acceptingOrders: false,
    closedMessage: "Store closed",
    codEnabled: false,
    onlinePaymentEnabled: false,
    promoCodeEnabled: false,
  });

  // Should proceed past storeControls check and fail on empty cart (not storeControls)
  await assert.rejects(
      () =>
        placeOrderService(
            "user1",
            "u@example.com",
            {productId: ""},
            {verifiedPayment: {paymentIntentId: "pi_123"}},
        ),
      /Your cart is empty\./,
  );
});

test("createStripeCheckoutSessionService rejects when onlinePaymentEnabled is false", async () => {
  mockStoreControlsDb({
    acceptingOrders: true,
    onlinePaymentEnabled: false,
    codEnabled: true,
  });

  await assert.rejects(
      () =>
        createStripeCheckoutSessionService(
            "user1",
            "u@example.com",
            {
              platform: "web",
              deliveryAddress: {
                fullName: "Test User",
                phone: "1234567890",
                addressLine1: "123 Main St",
                city: "Dublin",
                postalCode: "D01AB12",
              },
            },
            {},
        ),
      /Online payment is currently disabled\./,
  );
});

test("createStripeCheckoutSessionService rejects when acceptingOrders is false", async () => {
  mockStoreControlsDb({
    acceptingOrders: false,
    closedMessage: "Paused for holiday.",
    onlinePaymentEnabled: true,
  });

  await assert.rejects(
      () =>
        createStripeCheckoutSessionService(
            "user1",
            "u@example.com",
            {
              platform: "web",
              deliveryAddress: {
                fullName: "Test User",
                phone: "1234567890",
                addressLine1: "123 Main St",
                city: "Dublin",
                postalCode: "D01AB12",
              },
            },
            {},
        ),
      /Paused for holiday\./,
  );
});
