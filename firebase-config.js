// Firebase Web 設定
// 到 Firebase Console → 專案設定 → 你的應用程式（Web）複製 firebaseConfig 後貼到這裡。
// 注意：apiKey 是公開識別碼、不是密碼，可以放在前端；
// 真正的權限防線是 Authentication + firestore.rules，請勿把 service account 金鑰放進 repo。
export const firebaseConfig = {
  apiKey: "REPLACE_ME",
  authDomain: "REPLACE_ME.firebaseapp.com",
  projectId: "REPLACE_ME",
  storageBucket: "REPLACE_ME.firebasestorage.app",
  messagingSenderId: "REPLACE_ME",
  appId: "REPLACE_ME"
};

// 本次活動在 Firestore 的文件 ID：events/food-tasting-2027-01-01
export const EVENT_ID = "food-tasting-2027-01-01";

// Cloud Functions 部署地區（與 functions/index.js 一致）
export const FUNCTIONS_REGION = "asia-east1";
