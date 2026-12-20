import assert from "node:assert/strict";
import test from "node:test";
import {updateProfileHandler} from "../src/User/user.callable.js";

const createMockDeps = ({
  authUser = {
    uid: "user_1",
    displayName: "Old Name",
    email: "old@example.com",
    phoneNumber: "+447700900001",
    disabled: false,
    providerData: [{providerId: "phone"}],
  },
  existingByEmail = null,
  existingByPhone = null,
  userDocExists = false,
  userDocData = {},
  failFirestoreSet = false,
} = {}) => {
  const calls = {
    updateUser: [],
    revokeRefreshTokens: [],
    firestoreSet: [],
  };

  const mockAuth = {
    getUser: async (uid) => {
      if (!authUser || authUser.uid !== uid) {
        throw new Error("User not found");
      }
      return authUser;
    },
    getUserByEmail: async (email) => {
      if (existingByEmail && existingByEmail.email === email) {
        return existingByEmail;
      }
      return null;
    },
    getUserByPhoneNumber: async (phone) => {
      if (existingByPhone && existingByPhone.phoneNumber === phone) {
        return existingByPhone;
      }
      return null;
    },
    updateUser: async (uid, payload) => {
      calls.updateUser.push({uid, payload});
    },
    revokeRefreshTokens: async (uid) => {
      calls.revokeRefreshTokens.push(uid);
    },
  };

  const mockDb = {
    collection: (name) => {
      assert.equal(name, "users");
      return {
        doc: (uid) => ({
          get: async () => ({
            exists: userDocExists,
            data: () => (userDocExists ? userDocData : undefined),
          }),
          set: async (data, options) => {
            if (failFirestoreSet) {
              throw new Error("Firestore write failed");
            }
            calls.firestoreSet.push({uid, data, options});
          },
        }),
      };
    },
  };

  return {
    deps: {
      db: mockDb,
      auth: mockAuth,
      serverTimestamp: () => "SERVER_TIMESTAMP",
    },
    calls,
  };
};

test("rejects unauthenticated callers", async () => {
  const result = await updateProfileHandler({auth: null, data: {}});
  assert.equal(result.success, false);
});

test("returns early when no fields changed", async () => {
  const {deps, calls} = createMockDeps({
    authUser: {
      uid: "user_1",
      displayName: "Same Name",
      email: "same@example.com",
      phoneNumber: "+447700900001",
      disabled: false,
      providerData: [{providerId: "password"}],
    },
    userDocExists: true,
    userDocData: {
      name: "Same Name",
      email: "same@example.com",
      mobile: "+447700900001",
    },
  });

  const result = await updateProfileHandler(
      {
        auth: {uid: "user_1"},
        data: {
          name: "Same Name",
          email: "same@example.com",
          mobile: "+447700900001",
        },
      },
      deps,
  );

  assert.equal(result.success, true);
  assert.equal(result.changed, false);
  assert.equal(result.requiresReauth, false);
  assert.equal(calls.updateUser.length, 0);
  assert.equal(calls.firestoreSet.length, 0);
  assert.equal(calls.revokeRefreshTokens.length, 0);
});

test("updates only name without revoking tokens", async () => {
  const {deps, calls} = createMockDeps({
    userDocExists: true,
    userDocData: {
      name: "Old Name",
      email: "old@example.com",
      mobile: "+447700900001",
    },
  });

  const result = await updateProfileHandler(
      {
        auth: {uid: "user_1"},
        data: {
          name: "New Name",
          email: "old@example.com",
          mobile: "+447700900001",
        },
      },
      deps,
  );

  assert.equal(result.success, true);
  assert.equal(result.changed, true);
  assert.equal(result.requiresReauth, false);
  assert.deepEqual(calls.updateUser, [
    {uid: "user_1", payload: {displayName: "New Name"}},
  ]);
  assert.equal(calls.revokeRefreshTokens.length, 0);
  assert.equal(calls.firestoreSet.length, 1);
  assert.equal(calls.firestoreSet[0].data.name, "New Name");
});

test("switches phone auth to email auth when phone is cleared", async () => {
  const {deps, calls} = createMockDeps({
    authUser: {
      uid: "user_1",
      displayName: "Old Name",
      email: null,
      phoneNumber: "+447700900001",
      disabled: false,
      providerData: [{providerId: "phone"}],
    },
    userDocExists: false,
  });

  const result = await updateProfileHandler(
      {
        auth: {uid: "user_1"},
        data: {
          name: "New Name",
          email: "NewUser@Example.com",
          mobile: "",
          password: "newSecret123",
        },
      },
      deps,
  );

  assert.equal(result.success, true);
  assert.equal(result.changed, true);
  assert.equal(result.requiresReauth, true);
  assert.deepEqual(calls.updateUser[0], {
    uid: "user_1",
    payload: {
      displayName: "New Name",
      email: "newuser@example.com",
      emailVerified: false,
      phoneNumber: null,
      password: "newSecret123",
      providersToUnlink: ["phone"],
    },
  });
  assert.deepEqual(calls.revokeRefreshTokens, ["user_1"]);
  assert.equal(calls.firestoreSet.length, 1);
  assert.equal(calls.firestoreSet[0].data.email, "newuser@example.com");
});

test("rejects blocked users", async () => {
  const {deps, calls} = createMockDeps({
    userDocExists: true,
    userDocData: {isBlocked: true},
  });

  const result = await updateProfileHandler(
      {
        auth: {uid: "user_1"},
        data: {name: "Alice", email: "alice@example.com"},
      },
      deps,
  );

  assert.equal(result.success, false);
  assert.match(result.error, /deactivated or restricted/);
  assert.equal(calls.updateUser.length, 0);
});

test("rejects email already used by another uid", async () => {
  const {deps, calls} = createMockDeps({
    existingByEmail: {uid: "other_user", email: "taken@example.com"},
  });

  const result = await updateProfileHandler(
      {
        auth: {uid: "user_1"},
        data: {name: "Alice", email: "taken@example.com"},
      },
      deps,
  );

  assert.equal(result.success, false);
  assert.match(result.error, /already exists/);
  assert.equal(calls.updateUser.length, 0);
});

test("rolls back Auth update if Firestore write fails", async () => {
  const {deps, calls} = createMockDeps({
    authUser: {
      uid: "user_1",
      displayName: "Old Name",
      email: "old@example.com",
      phoneNumber: "+447700900001",
      disabled: false,
      providerData: [{providerId: "phone"}],
    },
    failFirestoreSet: true,
  });

  await assert.rejects(
      () =>
        updateProfileHandler(
            {
              auth: {uid: "user_1"},
              data: {
                name: "New Name",
                email: "new@example.com",
              },
            },
            deps,
        ),
      /Firestore write failed/,
  );

  assert.equal(calls.updateUser.length, 2);
  assert.deepEqual(calls.updateUser[1], {
    uid: "user_1",
    payload: {
      displayName: "Old Name",
      email: "old@example.com",
      phoneNumber: "+447700900001",
    },
  });
  assert.equal(calls.revokeRefreshTokens.length, 0);
});
