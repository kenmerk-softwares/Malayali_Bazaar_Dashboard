import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../shared/config.js";
import {
  buildTransporterConfig,
  buildOrderPlacedEmailContent,
  resolveCompanyInfo,
  clearCompanyInfoCache,
  sendOrderPlacedEmail,
} from "../src/Notification/email.service.js";

test.beforeEach(() => {
  clearCompanyInfoCache();
});

test("buildTransporterConfig handles URL, service, and host", () => {
  assert.equal(buildTransporterConfig({}), null);

  assert.equal(
      buildTransporterConfig({SMTP_URL: "smtps://u:p@smtp.example.com"}),
      "smtps://u:p@smtp.example.com",
  );

  assert.deepEqual(
      buildTransporterConfig({
        SMTP_SERVICE: "gmail",
        SMTP_USER: "shop@example.com",
        SMTP_PASS: "secret",
      }),
      {
        service: "gmail",
        auth: {user: "shop@example.com", pass: "secret"},
      },
  );

  assert.deepEqual(
      buildTransporterConfig({
        SMTP_HOST: "smtp.mailtrap.io",
        SMTP_PORT: "465",
        SMTP_USER: "user1",
        SMTP_PASS: "pass1",
      }),
      {
        host: "smtp.mailtrap.io",
        port: 465,
        secure: true,
        auth: {user: "user1", pass: "pass1"},
      },
  );
});

test("buildOrderPlacedEmailContent renders invoice and company header", () => {
  const content = buildOrderPlacedEmailContent({
    orderId: "ORD-2026-01",
    orderDate: "2026-12-20T10:00:00.000Z",
    customerName: "Asha <VIP>",
    paymentMethod: "Stripe",
    paymentStatus: "Paid",
    deliveryType: "normal",
    grossSubtotal: 25,
    taxCollected: 1.75,
    deliveryCharge: 4.99,
    discount: 2,
    promoCode: "SAVE2",
    totalAmount: 27.99,
    items: [
      {name: "Matta Rice 5kg", quantity: 2, unitPrice: 12.5, lineTotal: 25},
    ],
    deliveryAddress: {
      fullName: "Asha",
      addressLine: "Main St 10",
      postalCode: "80331",
      city: "Munich",
      country: "Germany",
    },
  }, {
    companyName: "Malayali Bazaar GmbH",
    address: "Munich, Germany",
    phone: "+49 170 000000",
    email: "support@malayalibazaar.de",
  });

  assert.equal(
      content.subject,
      "Order Confirmation & Invoice - #ORD-2026-01 | Malayali Bazaar GmbH",
  );
  assert.match(content.text, /Matta Rice 5kg x 2 \(€12\.50 each\): €25\.00/);
  assert.match(content.text, /Tax \/ VAT: €1\.75/);
  assert.match(content.text, /Discount \(SAVE2\): -€2\.00/);
  assert.match(content.text, /Total: €27\.99/);
  assert.match(content.html, /Malayali Bazaar GmbH/);
  assert.match(content.html, /Asha &lt;VIP&gt;/);
  assert.match(content.html, /€27\.99/);
});

test("sendOrderPlacedEmail sends and falls back to user doc", async () => {
  const originalCollection = db.collection;
  const sentMails = [];
  const mockTransporter = {
    sendMail: async (mail) => {
      sentMails.push(mail);
      return {messageId: "msg-123"};
    },
  };

  db.collection = (col) => ({
    doc: (id) => ({
      get: async () => ({
        exists: col === "users" && id === "user-42",
        data: () => ({email: "fallback@example.com"}),
      }),
    }),
  });

  try {
    const res = await sendOrderPlacedEmail(
        {
          orderId: "ORD-100",
          userId: "user-42",
          customerName: "Rohan",
          totalAmount: 19.5,
          items: [{name: "Coconut Oil", quantity: 1, lineTotal: 19.5}],
        },
        {
          transporter: mockTransporter,
          env: {EMAIL_FROM: "orders@malayalibazaar.de"},
        },
    );

    assert.equal(res.success, true);
    assert.equal(res.to, "fallback@example.com");
    assert.equal(res.messageId, "msg-123");
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].from, "orders@malayalibazaar.de");
    assert.equal(sentMails[0].to, "fallback@example.com");
  } finally {
    db.collection = originalCollection;
  }
});

test("sendOrderPlacedEmail skips sample, disabled, unconfigured", async () => {
  const sampleRes = await sendOrderPlacedEmail(
      {orderId: "ORD-S1", customerEmail: "a@b.com", isSampleOrder: true},
      {env: {SMTP_HOST: "smtp.example.com"}},
  );
  assert.equal(sampleRes.skipped, true);

  const envDisabled = {
    ENABLE_EMAIL_NOTIFICATIONS: "false",
    SMTP_HOST: "smtp.example.com",
  };
  const disabledRes = await sendOrderPlacedEmail(
      {orderId: "ORD-S2", customerEmail: "a@b.com"},
      {env: envDisabled},
  );
  assert.equal(disabledRes.skipped, true);

  const unconfiguredRes = await sendOrderPlacedEmail(
      {orderId: "ORD-S3", customerEmail: "a@b.com"},
      {env: {}},
  );
  assert.equal(unconfiguredRes.skipped, true);
  assert.equal(unconfiguredRes.reason, "SMTP transporter not configured");
});

test("sendOrderPlacedEmail skips when no email exists", async () => {
  const originalCollection = db.collection;
  let mailCalled = false;
  const mockTransporter = {
    sendMail: async () => {
      mailCalled = true;
      return {messageId: "should-not-send"};
    },
  };

  db.collection = () => ({
    doc: () => ({
      get: async () => ({exists: false, data: () => undefined}),
    }),
  });

  try {
    const res = await sendOrderPlacedEmail(
        {orderId: "ORD-NO-EMAIL", userId: "user-no-email", totalAmount: 15},
        {transporter: mockTransporter, env: {EMAIL_FROM: "shop@example.com"}},
    );
    assert.equal(res.skipped, true);
    assert.equal(res.reason, "Missing or invalid recipient email");
    assert.equal(mailCalled, false);
  } finally {
    db.collection = originalCollection;
  }
});

test("resolveCompanyInfo reads app_settings/company_info", async () => {
  const originalCollection = db.collection;
  db.collection = (col) => ({
    doc: (id) => ({
      get: async () => ({
        exists: col === "app_settings" && id === "company_info",
        data: () => ({
          appName: "Malayali Bazaar App",
          address: "Berlin, Germany",
          phone: "+49 30 123456",
          email: "hello@malayalibazaar.de",
        }),
      }),
    }),
  });

  try {
    const info = await resolveCompanyInfo({});
    assert.deepEqual(info, {
      companyName: "Malayali Bazaar App",
      address: "Berlin, Germany",
      phone: "+49 30 123456",
      email: "hello@malayalibazaar.de",
    });
  } finally {
    db.collection = originalCollection;
  }
});

test("sendOrderPlacedEmail catches transporter errors", async () => {
  const failingTransporter = {
    sendMail: async () => {
      throw new Error("SMTP connection refused");
    },
  };

  const res = await sendOrderPlacedEmail(
      {orderId: "ORD-ERR", customerEmail: "a@b.com", totalAmount: 10},
      {transporter: failingTransporter, env: {EMAIL_FROM: "shop@example.com"}},
  );

  assert.equal(res.success, false);
  assert.equal(res.error, "SMTP connection refused");
});


test("resolveCompanyInfo caches app_settings reads across calls", async () => {
  const originalCollection = db.collection;
  let settingsReads = 0;

  db.collection = () => ({
    doc: (id) => ({
      get: async () => {
        settingsReads += 1;
        return {
          exists: id === "company_info",
          data: () => ({appName: "Malayali Bazaar"}),
        };
      },
    }),
  });

  try {
    const first = await resolveCompanyInfo({});
    const second = await resolveCompanyInfo({});
    assert.equal(first.companyName, "Malayali Bazaar");
    assert.equal(second.companyName, "Malayali Bazaar");
    assert.equal(settingsReads, 1);

    clearCompanyInfoCache();
    await resolveCompanyInfo({});
    assert.equal(settingsReads, 2);
  } finally {
    db.collection = originalCollection;
  }
});


test("sendOrderPlacedEmail uses provided userData without reading users collection", async () => {
  const originalCollection = db.collection;
  let userReads = 0;
  const sentMails = [];
  const mockTransporter = {
    sendMail: async (mail) => {
      sentMails.push(mail);
      return {messageId: "msg-userdata"};
    },
  };

  db.collection = (col) => ({
    doc: () => ({
      get: async () => {
        if (col === "users") userReads += 1;
        return {exists: false, data: () => ({})};
      },
    }),
  });

  try {
    const res = await sendOrderPlacedEmail(
        {orderId: "ORD-UD", userId: "u1", totalAmount: 15},
        {
          transporter: mockTransporter,
          userData: {email: "provided@example.com"},
          companyInfo: {companyName: "Malayali Bazaar"},
          env: {EMAIL_FROM: "shop@example.com"},
        },
    );
    assert.equal(res.success, true);
    assert.equal(sentMails[0].to, "provided@example.com");
    assert.equal(userReads, 0);

    const emptyRes = await sendOrderPlacedEmail(
        {orderId: "ORD-UD-EMPTY", userId: "u1", totalAmount: 15},
        {
          transporter: mockTransporter,
          userData: {email: ""},
          companyInfo: {companyName: "Malayali Bazaar"},
          env: {EMAIL_FROM: "shop@example.com"},
        },
    );
    assert.equal(emptyRes.skipped, true);
    assert.equal(userReads, 0);
  } finally {
    db.collection = originalCollection;
  }
});
