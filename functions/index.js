// PokéScalperGang realtidsproxy (Cloud Functions 2nd gen).
// Deploy + secrets: se PROXY-SETUP.md. Nycklarna sätts av Robin med
// `firebase functions:secrets:set` och finns bara i Secret Manager —
// aldrig i repot, aldrig i chatten, aldrig i frontend.
"use strict";

const {onRequest} = require("firebase-functions/v2/https");
const {defineSecret} = require("firebase-functions/params");
const admin = require("firebase-admin");
const {createHandler} = require("./lib");

admin.initializeApp();

const TRADERA_APP_ID = defineSecret("TRADERA_APP_ID");
const TRADERA_APP_KEY = defineSecret("TRADERA_APP_KEY");

exports.traderaBids = onRequest(
  {
    region: "europe-west1",
    secrets: [TRADERA_APP_ID, TRADERA_APP_KEY],
    cors: false,               // CORS sätts i lib.js (allowlist)
    maxInstances: 3,           // kostnadstak; cachen delas per instans
    timeoutSeconds: 30,
    memory: "256MiB",
  },
  createHandler({
    fetchFn: fetch,
    verifyToken: token => admin.auth().verifyIdToken(token),
    getSecrets: () => ({
      appId: TRADERA_APP_ID.value(),
      appKey: TRADERA_APP_KEY.value(),
    }),
  }),
);
