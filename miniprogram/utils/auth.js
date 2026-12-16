/**
 * 登录与权限公共逻辑
 * - 每次进入都会 wx.login 取 code 一起带给云函数（openid 由云函数上下文提供，前端无法伪造）
 * - 云函数统一返回 { ok, data } / { ok:false, code, status, errMsg }
 */

const CLOUD_FN = "schedule";
const APPLY_PAGE = "/pages/apply/apply";

/** 调云函数，失败时抛出带 code/status 的 Error */
function call(data) {
  return wx.cloud.callFunction({ name: CLOUD_FN, data }).then((res) => {
    const result = res.result || {};
    if (!result.ok) {
      const err = new Error(result.errMsg || "云函数返回失败");
      err.code = result.code || "";
      err.status = result.status || "";
      throw err;
    }
    return result.data;
  });
}

/** wx.login 取 code（失败不阻塞流程，openid 仍由云函数上下文提供） */
function login() {
  return new Promise((resolve) => {
    wx.login({
      success: (res) => resolve((res && res.code) || ""),
      fail: () => resolve(""),
    });
  });
}

/** 拉取当前用户权限状态，并写入全局缓存 */
function fetchAuth() {
  return login()
    .then((code) => call({ action: "auth", code }))
    .then((auth) => {
      const app = getApp();
      if (app.globalData) {
        app.globalData.auth = auth;
        app.globalData.authAt = Date.now();
      }
      return auth;
    });
}

function currentAuth() {
  const app = getApp();
  return (app.globalData && app.globalData.auth) || null;
}

function isApproved(auth) {
  return !!auth && auth.status === "approved";
}

/** 前端路由拦截：非 approved 一律回申请页 */
function redirectToApply() {
  wx.reLaunch({ url: APPLY_PAGE });
}

function guardApproved() {
  if (isApproved(currentAuth())) return true;
  redirectToApply();
  return false;
}

/** 云函数报错文案：未部署 / 环境不存在等常见问题翻译成人话 */
function friendlyError(err) {
  const msg = (err && (err.errMsg || err.message)) || String(err || "");
  if (msg.indexOf("FunctionName") >= 0 || msg.indexOf("function not found") >= 0 || msg.indexOf("-501000") >= 0) {
    return "云函数 schedule 还没部署：在开发者工具里右键 cloudfunctions/schedule → 上传并部署（云端安装依赖）";
  }
  if (msg.indexOf("Environment not found") >= 0) {
    return "云开发环境不存在，请先在开发者工具开通云开发";
  }
  return `加载失败：${msg}`;
}

/** ISO / 时间戳 → "MM-DD HH:mm" */
function formatTime(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return "";
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

module.exports = {
  CLOUD_FN,
  APPLY_PAGE,
  call,
  login,
  fetchAuth,
  currentAuth,
  isApproved,
  redirectToApply,
  guardApproved,
  friendlyError,
  formatTime,
};
