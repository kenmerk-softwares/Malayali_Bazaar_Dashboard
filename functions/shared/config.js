/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {getAuth} from "firebase-admin/auth";
import {getStorage} from "firebase-admin/storage";

// Initialize Firebase Admin only once.
if (getApps().length === 0) {
  initializeApp();
}

const db = getFirestore(undefined, "default");
const auth = getAuth();
const storage = getStorage();

export {db, auth, storage};
