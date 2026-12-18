// Firebase Web 設定（專案：gongguan-food-map）
// apiKey 是公開識別碼、不是密碼，可以放在前端；
// 真正的權限防線是 Authentication + firestore.rules，請勿把 service account 金鑰放進 repo。
export const firebaseConfig = {
  apiKey: "AIzaSyDmsJyA-qCg1byflTjf9zj1ihJGZ0VjijA",
  authDomain: "gongguan-food-map.firebaseapp.com",
  projectId: "gongguan-food-map",
  storageBucket: "gongguan-food-map.firebasestorage.app",
  messagingSenderId: "208515858894",
  appId: "1:208515858894:web:12488df6558712e1b76b9f",
  measurementId: "G-54GQCLFQ9W"
};

// 本次活動在 Firestore 的文件 ID：events/food-tasting-2027-01-01
export const EVENT_ID = "food-tasting-2027-01-01";

// Cloud Functions 部署地區（與 functions/index.js 一致）
export const FUNCTIONS_REGION = "asia-east1";
