// pages/apply/apply.js
// 权限申请页：none / pending / rejected 三种状态，approved 直接进排班页
const { call, fetchAuth, isApproved, friendlyError, formatTime } = require("../../utils/auth");

const STATUS_TITLE = {
  none: "尚未开通权限",
  pending: "申请已提交，等待审核",
  rejected: "申请未通过",
};

const STATUS_DESC = {
  none: "本排班表仅限科室内部使用，提交申请后由管理员审核，通过后即可查看与填写排班。",
  pending: "管理员审核通过后会自动进入排班表，审核期间无需重复提交。",
  rejected: "申请被驳回后可以修改信息重新提交，提交次数不限。",
};

Page({
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    loading: true,
    status: "none",
    statusTitle: STATUS_TITLE.none,
    statusDesc: STATUS_DESC.none,
    auth: null,
    name: "",
    note: "",
    appliedText: "",
    submitting: false,
    errorMsg: "",
  },

  onLoad() {
    this.initNavBar();
    this.refresh();
  },

  onShow() {
    // 从后台切回来时自动同步一次状态（首次进入由 onLoad 负责）
    if (this.shown) this.refresh();
    this.shown = true;
  },

  /** 自定义标题栏：状态栏高度 + 与右上角胶囊对齐的导航栏高度 */
  initNavBar() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const statusBarHeight = info.statusBarHeight || 20;
    let navBarHeight = 44;
    if (wx.getMenuButtonBoundingClientRect) {
      const menu = wx.getMenuButtonBoundingClientRect();
      if (menu && menu.height) {
        navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height;
      }
    }
    this.setData({ statusBarHeight, navBarHeight });
  },

  /** 拉取权限状态；approved 直接进排班页 */
  refresh() {
    this.setData({ loading: true, errorMsg: "" });
    return fetchAuth()
      .then((auth) => {
        if (isApproved(auth)) {
          wx.reLaunch({ url: "/pages/index/index" });
          return;
        }
        const status = auth.status || "none";
        this.setData({
          loading: false,
          status,
          statusTitle: STATUS_TITLE[status] || STATUS_TITLE.none,
          statusDesc: STATUS_DESC[status] || STATUS_DESC.none,
          auth,
          name: auth.name || this.data.name,
          note: auth.note || this.data.note,
          appliedText: formatTime(auth.appliedAt),
        });
      })
      .catch((err) => {
        this.setData({ loading: false, errorMsg: friendlyError(err) });
      });
  },

  onRefresh() {
    if (this.data.loading) return;
    this.refresh();
  },

  onInputName(e) {
    this.setData({ name: e.detail.value });
  },

  onInputNote(e) {
    this.setData({ note: e.detail.value });
  },

  /** 提交 / 重新提交申请 */
  onSubmit() {
    if (this.data.submitting) return;
    const name = String(this.data.name || "").trim();
    const note = String(this.data.note || "").trim();
    if (!name) {
      wx.showToast({ title: "请填写姓名", icon: "none" });
      return;
    }

    this.setData({ submitting: true, errorMsg: "" });
    call({ action: "apply", name, note })
      .then((data) => {
        const status = (data && data.status) || "pending";
        this.setData({
          submitting: false,
          status,
          statusTitle: STATUS_TITLE[status] || STATUS_TITLE.none,
          statusDesc: STATUS_DESC[status] || STATUS_DESC.none,
          auth: data,
          name: (data && data.name) || name,
          note: (data && data.note) || note,
          appliedText: formatTime(data && data.appliedAt),
        });
        wx.showToast({ title: "已提交", icon: "success" });
      })
      .catch((err) => {
        this.setData({ submitting: false });
        wx.showToast({ title: (err && err.message) || "提交失败", icon: "none" });
        // 状态可能已变化（例如已被审核），重新同步一次
        this.refresh();
      });
  },

  onCopyOpenid() {
    const openid = (this.data.auth && this.data.auth.openid) || "";
    if (!openid) return;
    wx.setClipboardData({ data: openid });
  },
});
