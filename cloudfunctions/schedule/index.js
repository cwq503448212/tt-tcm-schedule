// 排班表云函数：按「科室 + 月份」存储，一个科室一个月对应 schedules 集合里的一条记录（_id 即 "digest_2026-12"）
// 成员权限：members 集合，_id 即 openid，status 取值 pending / approved / rejected
const cloud = require("wx-server-sdk");

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;
const COLLECTION = "schedules";
const MEMBERS = "members";
// 改造前数据只按月份存放（_id 即 "2026-12"），读默认科室时兜底兼容，写回时仍落在原文档上
const LEGACY_DEPT = "digest";
const MAX_VALUE_LEN = 16;
const MAX_NAME_LEN = 12;
const MAX_NOTE_LEN = 30;
const MAX_REASON_LEN = 50;

// 用户状态：none 表示还没申请过（库里没有记录）
const STATUS = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
};

const DENY_TEXT = {
  none: "还没有排班权限，请先提交申请",
  pending: "申请正在审核中，请耐心等待",
  rejected: "申请已被驳回，可重新提交申请",
};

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

async function ensureCollection(name) {
  try {
    await db.createCollection(name);
  } catch (e) {
    // 已存在时忽略
  }
}

/* ------------------------------ 成员权限 ------------------------------ */

// 读取成员记录：优先按 _id（= openid）取，取不到再按 openid 字段兜底
async function getMember(openid) {
  if (!openid) return null;
  try {
    const res = await db.collection(MEMBERS).doc(openid).get();
    if (res && res.data) return res.data;
  } catch (e) {
    // 集合 / 文档不存在，继续兜底查询
  }
  try {
    const res = await db.collection(MEMBERS).where({ openid }).limit(1).get();
    return (res.data && res.data[0]) || null;
  } catch (e) {
    return null;
  }
}

function memberStatus(member) {
  if (!member || !member.status) return "none";
  const status = member.status;
  if (status !== STATUS.PENDING && status !== STATUS.APPROVED && status !== STATUS.REJECTED) return "none";
  return status;
}

function memberView(openid, member) {
  const m = member || {};
  return {
    openid,
    status: memberStatus(m),
    name: m.name || "",
    // 认领的科室医生姓名，只用于首页「我的班」卡片，与权限无关
    doctorName: m.doctorName || "",
    note: m.note || "",
    appliedAt: m.appliedAt || null,
    reviewedAt: m.reviewedAt || null,
    rejectReason: m.rejectReason || "",
    applyCount: m.applyCount || 0,
  };
}

// 非 approved 抛错，前端凭 code=FORBIDDEN 跳回申请页
function deny(status) {
  const err = new Error(DENY_TEXT[status] || "暂无排班权限");
  err.code = "FORBIDDEN";
  err.status = status;
  return err;
}

async function requireApproved(openid) {
  const member = await getMember(openid);
  if (memberStatus(member) !== STATUS.APPROVED) throw deny(memberStatus(member));
  return member;
}

async function auth(openid) {
  const member = await getMember(openid);
  return ok(memberView(openid, member));
}

// 提交申请：无记录或被驳回时写入 pending；已被驳回可重复提交，次数不限制
async function apply(event, openid) {
  const name = String(event.name || "").trim();
  const note = String(event.note || "").trim();

  if (!name) return fail("请填写姓名");
  if (name.length > MAX_NAME_LEN) return fail(`姓名不能超过 ${MAX_NAME_LEN} 个字`);
  if (note.length > MAX_NOTE_LEN) return fail(`备注不能超过 ${MAX_NOTE_LEN} 个字`);

  const member = await getMember(openid);
  const status = memberStatus(member);
  if (status === STATUS.APPROVED) return fail("已通过审核，无需重复申请");
  if (status === STATUS.PENDING) return fail("申请已提交，请等待审核");

  const applyCount = ((member && member.applyCount) || 0) + 1;
  const base = {
    openid,
    name,
    note,
    status: STATUS.PENDING,
    appliedAt: db.serverDate(),
    updatedAt: db.serverDate(),
    applyCount,
  };

  await ensureCollection(MEMBERS);

  if (member && member._id) {
    // 重新申请：清掉上一次的审核结论
    await db
      .collection(MEMBERS)
      .doc(member._id)
      .update({
        data: Object.assign({}, base, {
          rejectReason: _.remove(),
          reviewedAt: _.remove(),
          reviewedBy: _.remove(),
          reviewerName: _.remove(),
        }),
      });
  } else {
    await db
      .collection(MEMBERS)
      .add({ data: Object.assign({ _id: openid }, base) });
  }

  return ok(
    memberView(openid, {
      _id: (member && member._id) || openid,
      status: STATUS.PENDING,
      name,
      note,
      appliedAt: new Date(),
      applyCount,
    })
  );
}

// 待审核列表：只返回 pending（排序在内存里做，避免依赖数据库索引）
async function listPending() {
  let docs = [];
  try {
    const res = await db.collection(MEMBERS).where({ status: STATUS.PENDING }).limit(100).get();
    docs = res.data || [];
  } catch (e) {
    // 某些环境（如 PG 文档模式）条件查询受限时，退化为全量扫描再过滤
    try {
      const res = await db.collection(MEMBERS).limit(1000).get();
      docs = (res.data || []).filter((doc) => memberStatus(doc) === STATUS.PENDING);
    } catch (err) {
      docs = [];
    }
  }

  const timeOf = (v) => {
    const t = v ? new Date(v).getTime() : 0;
    return isNaN(t) ? 0 : t;
  };

  const list = docs
    .map((doc) => ({
      id: doc._id,
      name: doc.name || "",
      note: doc.note || "",
      openidTail: String(doc.openid || doc._id || "").slice(-6),
      appliedAt: doc.appliedAt || null,
      applyCount: doc.applyCount || 1,
    }))
    .sort((a, b) => timeOf(a.appliedAt) - timeOf(b.appliedAt));

  return ok({ list, total: list.length });
}

// 审核：只能处理仍为 pending 的记录，所有 approved 成员都可以审核
async function review(event, openid, reviewer) {
  const id = String(event.id || "");
  const status = event.status;
  const reason = String(event.reason || "").trim().slice(0, MAX_REASON_LEN);

  if (!id) return fail("缺少申请记录 id");
  if (status !== STATUS.APPROVED && status !== STATUS.REJECTED) return fail("status 参数错误");

  let doc = null;
  try {
    const res = await db.collection(MEMBERS).doc(id).get();
    doc = res.data;
  } catch (e) {
    doc = null;
  }
  if (!doc) return fail("记录不存在或已被删除");
  if (memberStatus(doc) !== STATUS.PENDING) return fail("该申请已被处理，请刷新列表");

  const data = {
    status,
    reviewedAt: db.serverDate(),
    reviewedBy: openid,
    reviewerName: (reviewer && reviewer.name) || "",
  };
  if (status === STATUS.REJECTED) {
    data.rejectReason = reason || "未填写原因";
  } else {
    data.rejectReason = _.remove();
  }

  await db.collection(MEMBERS).doc(id).update({ data });
  return ok({ id, status });
}

// 已被其他人认领的医生姓名（不含自己），用于前端标记不可选
async function listBound(openid) {
  let docs = [];
  try {
    const res = await db.collection(MEMBERS).where({ status: STATUS.APPROVED }).limit(200).get();
    docs = res.data || [];
  } catch (e) {
    try {
      const res = await db.collection(MEMBERS).limit(1000).get();
      docs = (res.data || []).filter((doc) => memberStatus(doc) === STATUS.APPROVED);
    } catch (err) {
      docs = [];
    }
  }

  const names = [];
  docs.forEach((doc) => {
    if (doc._id === openid || doc.openid === openid) return;
    const name = String(doc.doctorName || "").trim();
    if (name && names.indexOf(name) < 0) names.push(name);
  });
  return ok({ names });
}

// 认领本人对应的科室医生姓名（只影响「我的班」卡片展示，不涉及权限）
async function bindDoctor(event, openid, member) {
  const doctorName = String(event.doctorName || "").trim();
  if (doctorName.length > MAX_NAME_LEN) return fail(`姓名不能超过 ${MAX_NAME_LEN} 个字`);

  // 一个姓名只能被一个成员认领，避免两个人都看到同一份「我的班」
  if (doctorName) {
    let docs = [];
    try {
      const res = await db.collection(MEMBERS).where({ doctorName }).limit(20).get();
      docs = res.data || [];
    } catch (e) {
      try {
        const res = await db.collection(MEMBERS).limit(1000).get();
        docs = (res.data || []).filter((doc) => String(doc.doctorName || "").trim() === doctorName);
      } catch (err) {
        docs = [];
      }
    }
    const taken = docs.some((doc) => doc._id !== openid && doc.openid !== openid);
    if (taken) return fail(`「${doctorName}」已被其他成员认领`);
  }

  const data = { updatedAt: db.serverDate() };
  data.doctorName = doctorName || _.remove();
  await db.collection(MEMBERS).doc(member._id).update({ data });
  return ok({ doctorName });
}

/* ------------------------------ 排班数据 ------------------------------ */

// 确保科室月份文档存在：文档不存在时用 add 初始化，若并发重复（duplicate key）则视为已存在
async function ensureDoc(docId, dept, month) {
  const existing = await getDoc(docId);
  if (existing) return true;
  try {
    await db.collection(COLLECTION).add({
      data: { _id: docId, dept, month, days: {}, updatedBy: "", updatedAt: db.serverDate() },
    });
    return true;
  } catch (e) {
    // 并发下另一个请求可能已创建，重新确认一次
    return !!(await getDoc(docId));
  }
}

// 批量写入：摇一摇一次落库多格。先建文档再逐格字段级更新，避免首次 add 的重复 key 竞态
async function setCells(event, openid) {
  const dept = event.dept;
  const cells = event.cells;
  if (!isDept(dept)) return fail("dept 参数错误");
  if (!Array.isArray(cells) || !cells.length) return fail("cells 参数为空");
  if (cells.length > 400) return fail("一次最多写入 400 格");

  const checked = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] || {};
    const month = cell.month;
    const date = cell.date;
    const doctor = cell.doctor;
    const value = typeof cell.value === "string" ? cell.value.trim() : "";
    if (!isMonthKey(month) || !isDateKey(date) || date.slice(0, 7) !== month || !doctor || doctor.length > 12 || value.length > MAX_VALUE_LEN) {
      return fail(`第 ${i + 1} 格参数错误`);
    }
    checked.push({ month, date, doctor, value });
  }

  // 按月份去重建文档
  const months = [];
  checked.forEach((c) => {
    if (months.indexOf(c.month) < 0) months.push(c.month);
  });
  await ensureCollection(COLLECTION);
  for (let i = 0; i < months.length; i++) {
    const okDoc = await ensureDoc(docIdOf(dept, months[i]), dept, months[i]);
    if (!okDoc) return fail("文档创建失败，请重试");
  }

  // 同一个月的格子都在一条文档里，合并成一次 update，避免上百次往返
  const byMonth = {};
  checked.forEach((c) => {
    if (!byMonth[c.month]) byMonth[c.month] = {};
    byMonth[c.month][`days.${c.date}.${c.doctor}`] = c.value ? c.value : _.remove();
  });
  let written = 0;
  for (let i = 0; i < months.length; i++) {
    const month = months[i];
    const data = Object.assign({}, byMonth[month], { updatedBy: openid, updatedAt: db.serverDate() });
    await db.collection(COLLECTION).doc(docIdOf(dept, month)).update({ data });
    written += Object.keys(byMonth[month]).length;
  }
  return ok({ written });
}

// 批量读取若干科室月份的最新排班（跨月的周需要读取相邻月份）
async function getMonths(dept, months) {
  if (!isDept(dept)) return fail("dept 参数错误");
  if (!Array.isArray(months) || !months.length) return fail("months 参数为空");
  const keys = months.filter(isMonthKey);
  // 并行读取各月份，跨月周不再逐月串行等待
  const docs = await Promise.all(keys.map((month) => readMonth(dept, month)));
  const result = {};
  keys.forEach((month, i) => {
    const doc = docs[i] && docs[i].doc;
    result[month] = doc
      ? {
          days: doc.days || {},
          updatedAt: doc.updatedAt || null,
          updatedBy: doc.updatedBy || "",
        }
      : null;
  });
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
    await ensureCollection(COLLECTION);
    // 先建空文档（并发重复视为已存在），再走统一的字段级更新，避免 add 撞主键
    const ready = await ensureDoc(docId, dept, month);
    if (!ready) return fail("文档创建失败，请重试");
    await db
      .collection(COLLECTION)
      .doc(docId)
      .update({
        data: {
          [`days.${date}.${doctor}`]: value,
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
  // openid 由微信侧注入，无法伪造；前端传的 code 只作为登录凭据留痕
  const openid = wxContext.OPENID || "";
  if (!openid) return fail("无法获取用户身份，请在小程序内使用");

  try {
    switch (event.action) {
      case "auth":
        return await auth(openid);
      case "apply":
        return await apply(event, openid);
      case "listPending": {
        await requireApproved(openid);
        return await listPending();
      }
      case "review": {
        const reviewer = await requireApproved(openid);
        return await review(event, openid, reviewer);
      }
      case "bindDoctor": {
        const member = await requireApproved(openid);
        return await bindDoctor(event, openid, member);
      }
      case "listBound": {
        await requireApproved(openid);
        return await listBound(openid);
      }
      case "getMonths": {
        await requireApproved(openid);
        return await getMonths(event.dept, event.months);
      }
      case "setCell": {
        await requireApproved(openid);
        return await setCell(event, openid);
      }
      case "setCells": {
        await requireApproved(openid);
        return await setCells(event, openid);
      }
      default:
        return fail(`未知 action: ${event.action}`);
    }
  } catch (e) {
    if (e && e.code === "FORBIDDEN") {
      return { ok: false, code: "FORBIDDEN", status: e.status, errMsg: e.message };
    }
    return fail((e && e.message) || String(e));
  }
};
