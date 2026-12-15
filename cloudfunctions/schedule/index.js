// 排班表云函数：按「科室 + 月份」存储，一个科室一个月对应 schedules 集合里的一条记录（_id 即 "digest_2026-12"）
const cloud = require("wx-server-sdk");

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const COLLECTION = "schedules";
// 改造前数据只按月份存放（_id 即 "2026-12"），读默认科室时兜底兼容，写回时仍落在原文档上
const LEGACY_DEPT = "digest";
const MAX_VALUE_LEN = 16;

const ok = (data) => ({ ok: true, data });
const fail = (errMsg) => ({ ok: false, errMsg });

const isDept = (v) => /^[a-z][a-z0-9_-]{0,19}$/.test(String(v || ""));
const isMonthKey = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));
const isDateKey = (v) => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(String(v || ""));

const docIdOf = (dept, month) => `${dept}_${month}`;

async function getDoc(docId) {
  try {
    const res = await db.collection(COLLECTION).doc(docId).get();
    return res.data;
  } catch (e) {
    // 集合或文档不存在时按空处理
    return null;
  }
}

// 读取科室某月记录，并返回实际命中的文档 id（老数据命中月份 id）
async function readMonth(dept, month) {
  const docId = docIdOf(dept, month);
  const doc = await getDoc(docId);
  if (doc) return { doc, docId };
  if (dept === LEGACY_DEPT) {
    const legacy = await getDoc(month);
    if (legacy) return { doc: legacy, docId: month };
  }
  return { doc: null, docId };
}

async function ensureCollection() {
  try {
    await db.createCollection(COLLECTION);
  } catch (e) {
    // 已存在时忽略
  }
}

// 批量读取若干科室月份的最新排班（跨月的周需要读取相邻月份）
async function getMonths(dept, months) {
  if (!isDept(dept)) return fail("dept 参数错误");
  if (!Array.isArray(months) || !months.length) return fail("months 参数为空");
  const result = {};
  for (let i = 0; i < months.length; i++) {
    const month = months[i];
    if (!isMonthKey(month)) continue;
    const { doc } = await readMonth(dept, month);
    result[month] = doc
      ? {
          days: doc.days || {},
          updatedAt: doc.updatedAt || null,
          updatedBy: doc.updatedBy || "",
        }
      : null;
  }
  return ok(result);
}

// 单格写入：只更新指定日期、指定医生的字段，避免并发覆盖别人刚填的格子
async function setCell(event, openid) {
  const dept = event.dept;
  const month = event.month;
  const date = event.date;
  const doctor = event.doctor;
  const value = typeof event.value === "string" ? event.value.trim() : "";

  if (!isDept(dept)) return fail("dept 参数错误");
  if (!isMonthKey(month)) return fail("month 参数错误");
  if (!isDateKey(date) || date.slice(0, 7) !== month) return fail("date 参数错误");
  if (!doctor || doctor.length > 12) return fail("doctor 参数错误");
  if (value.length > MAX_VALUE_LEN) return fail("value 过长");

  const { doc: existing, docId } = await readMonth(dept, month);

  if (!existing) {
    if (!value) return ok({ dept, month, date, doctor, value: "" });
    await ensureCollection();
    await db
      .collection(COLLECTION)
      .add({
        data: {
          _id: docId,
          dept,
          month,
          days: { [date]: { [doctor]: value } },
          updatedBy: openid,
          updatedAt: db.serverDate(),
        },
      });
    return ok({ dept, month, date, doctor, value });
  }

  const data = {
    [`days.${date}.${doctor}`]: value ? value : db.command.remove(),
    dept,
    updatedBy: openid,
    updatedAt: db.serverDate(),
  };
  await db.collection(COLLECTION).doc(docId).update({ data });
  return ok({ dept, month, date, doctor, value });
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || "";

  try {
    switch (event.action) {
      case "getMonths":
        return await getMonths(event.dept, event.months);
      case "setCell":
        return await setCell(event, openid);
      default:
        return fail(`未知 action: ${event.action}`);
    }
  } catch (e) {
    return fail((e && e.message) || String(e));
  }
};
