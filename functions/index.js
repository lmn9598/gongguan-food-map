/**
 * 美食評鑑活動後端（Cloud Functions v2, asia-east1）
 *
 * - 新使用者建立時自動建立會員資料 + Custom Claims
 * - registerForEvent：交易檢查名額，正取 / 候補，避免超額與重複報名
 * - cancelRegistration：取消並自動遞補候補
 * - setUserRole：管理員調整會員角色 / 等級
 * - checkIn：管理員核銷報到
 *
 * 前端只能呼叫這些 callable functions；Firestore Rules 禁止前端直接寫報名資料。
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onUserCreated } = require("firebase-functions/v2/identity");
const { setGlobalOptions } = require("firebase-functions/v2");
const admin = require("firebase-admin");

admin.initializeApp();
setGlobalOptions({ region: "asia-east1", maxInstances: 10 });

const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "請先登入會員帳號。");
  }
  return request.auth;
}

async function requireAdmin(request) {
  const auth = requireAuth(request);
  if (auth.token.role === "admin") return auth;
  // 第一位管理員可能只在 Firestore 會員資料標記 role=admin（claims 尚未同步）
  const snap = await db.doc(`users/${auth.uid}`).get();
  if (!snap.exists || snap.data().role !== "admin") {
    throw new HttpsError("permission-denied", "只有管理員可以執行這個操作。");
  }
  return auth;
}

async function assertActiveMember(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists || snap.data().membershipStatus !== "active") {
    throw new HttpsError("permission-denied", "會員狀態不是 active，請聯絡主辦單位。");
  }
  return snap.data();
}

/** 新帳號建立 → 建立會員資料並設定 claims（member / free） */
exports.onUserCreated = onUserCreated(async (event) => {
  const user = event.data;
  await db.doc(`users/${user.uid}`).set(
    {
      displayName: user.displayName || "",
      email: user.email || "",
      photoURL: user.photoURL || "",
      role: "member",
      tier: "free",
      membershipStatus: "active",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      lastLoginAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  await admin.auth().setCustomUserClaims(user.uid, {
    role: "member",
    tier: "free",
    member: true,
  });
});

/**
 * 報名活動
 * data: { eventId, displayName, phone, guests, dietary, notes }
 * 回傳: { status: "confirmed" | "waitlist", alreadyRegistered: boolean }
 */
exports.registerForEvent = onCall(async (request) => {
  const auth = requireAuth(request);
  const { eventId, displayName, phone, guests, dietary, notes } = request.data || {};
  if (!eventId || typeof eventId !== "string") {
    throw new HttpsError("invalid-argument", "缺少 eventId。");
  }
  if (!displayName || !phone) {
    throw new HttpsError("invalid-argument", "請填寫姓名與聯絡電話。");
  }
  const guestCount = Math.max(0, Math.min(3, Number(guests) || 0));
  await assertActiveMember(auth.uid);

  const eventRef = db.doc(`events/${eventId}`);
  const regRef = eventRef.collection("registrations").doc(auth.uid);

  return db.runTransaction(async (tx) => {
    const [eventSnap, regSnap] = await Promise.all([tx.get(eventRef), tx.get(regRef)]);
    if (!eventSnap.exists) {
      throw new HttpsError("not-found", "活動不存在。");
    }
    const event = eventSnap.data();
    if (event.status !== "published") {
      throw new HttpsError("failed-precondition", "活動目前未開放報名。");
    }

    // 已報名（正取或候補）→ 回傳既有狀態，不重複扣名額
    if (regSnap.exists && ["confirmed", "waitlist", "checked_in"].includes(regSnap.data().status)) {
      return { status: regSnap.data().status, alreadyRegistered: true };
    }

    const capacity = Number(event.capacity) || 0;
    const registeredCount = Number(event.registeredCount) || 0;
    const waitlistCount = Number(event.waitlistCount) || 0;
    const seatsNeeded = 1 + guestCount;
    const confirmed = registeredCount + seatsNeeded <= capacity;
    const status = confirmed ? "confirmed" : "waitlist";

    tx.set(regRef, {
      uid: auth.uid,
      displayName: String(displayName).slice(0, 50),
      email: auth.token.email || "",
      phone: String(phone).slice(0, 30),
      guests: guestCount,
      dietary: String(dietary || "").slice(0, 100),
      notes: String(notes || "").slice(0, 500),
      status,
      registeredAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(eventRef, {
      registeredCount: confirmed ? registeredCount + seatsNeeded : registeredCount,
      waitlistCount: confirmed ? waitlistCount : waitlistCount + seatsNeeded,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { status, alreadyRegistered: false };
  });
});

/**
 * 取消報名；若釋出正取名額，自動遞補候補第一位（以 registeredAt 排序）
 * data: { eventId }
 */
exports.cancelRegistration = onCall(async (request) => {
  const auth = requireAuth(request);
  const { eventId } = request.data || {};
  if (!eventId) throw new HttpsError("invalid-argument", "缺少 eventId。");

  const eventRef = db.doc(`events/${eventId}`);
  const regRef = eventRef.collection("registrations").doc(auth.uid);

  return db.runTransaction(async (tx) => {
    const [eventSnap, regSnap] = await Promise.all([tx.get(eventRef), tx.get(regRef)]);
    if (!eventSnap.exists || !regSnap.exists) {
      throw new HttpsError("not-found", "找不到你的報名紀錄。");
    }
    const reg = regSnap.data();
    if (reg.status === "cancelled") return { status: "cancelled" };
    if (reg.status === "checked_in") {
      throw new HttpsError("failed-precondition", "已報到，無法取消。");
    }

    const event = eventSnap.data();
    const seats = 1 + (Number(reg.guests) || 0);
    let registeredCount = Number(event.registeredCount) || 0;
    let waitlistCount = Number(event.waitlistCount) || 0;
    let promotedUid = null;

    tx.update(regRef, { status: "cancelled", updatedAt: FieldValue.serverTimestamp() });

    if (reg.status === "waitlist") {
      waitlistCount = Math.max(0, waitlistCount - seats);
    } else {
      registeredCount = Math.max(0, registeredCount - seats);
      // 遞補候補第一位（若其人數塞得進釋出的名額）
      const waitlistSnap = await tx.get(
        eventRef.collection("registrations")
          .where("status", "==", "waitlist")
          .orderBy("registeredAt", "asc")
          .limit(1)
      );
      if (!waitlistSnap.empty) {
        const next = waitlistSnap.docs[0];
        const nextSeats = 1 + (Number(next.data().guests) || 0);
        if (registeredCount + nextSeats <= (Number(event.capacity) || 0)) {
          tx.update(next.ref, { status: "confirmed", updatedAt: FieldValue.serverTimestamp() });
          registeredCount += nextSeats;
          waitlistCount = Math.max(0, waitlistCount - nextSeats);
          promotedUid = next.id;
        }
      }
    }

    tx.update(eventRef, {
      registeredCount,
      waitlistCount,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { status: "cancelled", promotedUid };
  });
});

/**
 * 管理員調整會員角色 / 等級 / 狀態，同步更新 Custom Claims
 * data: { uid, role?, tier?, membershipStatus? }
 */
exports.setUserRole = onCall(async (request) => {
  await requireAdmin(request);
  const { uid, role, tier, membershipStatus } = request.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "缺少 uid。");
  if (role && !["member", "admin"].includes(role)) {
    throw new HttpsError("invalid-argument", "role 只能是 member 或 admin。");
  }
  if (tier && !["free", "premium"].includes(tier)) {
    throw new HttpsError("invalid-argument", "tier 只能是 free 或 premium。");
  }
  if (membershipStatus && !["active", "suspended"].includes(membershipStatus)) {
    throw new HttpsError("invalid-argument", "membershipStatus 只能是 active 或 suspended。");
  }

  const userRef = db.doc(`users/${uid}`);
  const snap = await userRef.get();
  if (!snap.exists) throw new HttpsError("not-found", "會員不存在。");
  const current = snap.data();
  const next = {
    role: role || current.role || "member",
    tier: tier || current.tier || "free",
    membershipStatus: membershipStatus || current.membershipStatus || "active",
  };

  await userRef.update({ ...next, updatedAt: FieldValue.serverTimestamp() });
  await admin.auth().setCustomUserClaims(uid, {
    role: next.role,
    tier: next.tier,
    member: next.membershipStatus === "active",
  });
  return { uid, ...next, note: "會員需重新登入或刷新 token 後新權限才生效。" };
});

/**
 * 管理員核銷報到
 * data: { eventId, uid }
 */
exports.checkIn = onCall(async (request) => {
  await requireAdmin(request);
  const { eventId, uid } = request.data || {};
  if (!eventId || !uid) throw new HttpsError("invalid-argument", "缺少 eventId 或 uid。");

  const regRef = db.doc(`events/${eventId}/registrations/${uid}`);
  const snap = await regRef.get();
  if (!snap.exists) throw new HttpsError("not-found", "找不到報名紀錄。");
  if (snap.data().status !== "confirmed") {
    throw new HttpsError("failed-precondition", `目前狀態為 ${snap.data().status}，無法報到。`);
  }
  await regRef.update({ status: "checked_in", updatedAt: FieldValue.serverTimestamp() });
  return { uid, status: "checked_in" };
});
