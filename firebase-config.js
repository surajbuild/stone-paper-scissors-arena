/* ==========================================================================
   Firebase Configuration
   --------------------------------------------------------------------------
   Replace the placeholder values below with your own Firebase Web App config
   from: Firebase Console -> Project Settings -> General -> Your apps (Web).

   Required Firebase services:
   1. Authentication -> Sign-in method -> Anonymous (Enabled)
   2. Realtime Database -> Create Database -> Paste database.rules.json

   Note: These keys identify your Firebase project for client SDK calls and
   are safe to expose in frontend code. Real protection comes from Firebase
   Authentication + database.rules.json security rules.
   ========================================================================== */

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDjByPaVEFZ2oqaMmETah8NTu44uFwgzxg",
  authDomain: "stone-paper-6ad6e.firebaseapp.com",
  databaseURL: "https://stone-paper-6ad6e-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "stone-paper-6ad6e",
  storageBucket: "stone-paper-6ad6e.firebasestorage.app",
  messagingSenderId: "488067488391",
  appId: "1:488067488391:web:3de59554e995adaf1e7622",
  measurementId: "G-T5LN75L0HG"
};

/**
 * Checks whether the Firebase config has been populated with real values.
 * @returns {boolean}
 */
window.isFirebaseConfigured = function isFirebaseConfigured() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || typeof cfg !== "object") return false;

  const requiredKeys = ["apiKey", "authDomain", "databaseURL", "projectId", "appId"];
  return requiredKeys.every((key) => {
    const value = cfg[key];
    if (typeof value !== "string" || value.trim().length === 0) return false;
    return !value.includes("YOUR_");
  });
};
