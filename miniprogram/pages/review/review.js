// pages/review/review.js
// 申请审核页：仅 approved 可进入，列表只展示 pending 记录
const { call, guardApproved, redirectToApply, friendlyError, formatTime } = require("../../utils/auth");

Page({
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    loading: false,
    list: [],
    total: 0,
    processing: "",
    errorMsg: "",
  },

  onLoad() {
    this.initNavBar();
    if (!guardApproved()) return;
    this.loadList();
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

  loadList() {
    this.setData({ loading: true, errorMsg: "" });
    return call({ action: "listPending" })
      .then((data) => {
        const list = ((data && data.list) || []).map((item) =>
          Object.assign({}, item, { appliedText: formatTime(item.appliedAt) })
        );
        this.setData({ loading: false, list, total: list.length });
      })
      .catch((err) => {
        if (err && err.code === "FORBIDDEN") {
          redirectToApply();
          return;
        }
        this.setData({ loading: false, errorMsg: friendlyError(err) });
      });
  },

  onRefresh() {
    if (this.data.loading) return;
    this.loadList();
  },

  onBack() {
    wx.navigateBack({
      fail: () => wx.reLaunch({ url: "/pages/index/index" }),
    });
  },

  onApprove(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.showModal({
      title: "通过申请",
      content: `确认通过「${name}」的申请？通过后该用户可直接进入排班表。`,
      confirmText: "通过",
      success: (res) => {
        if (res.confirm) this.review(id, "approved");
      },
    });
  },

  onReject(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.showModal({
      title: `驳回「${name}」`,
      content: "驳回后该用户可修改信息重新提交。",
      editable: true,
      placeholderText: "可填写驳回原因（选填）",
      confirmText: "驳回",
      confirmColor: "#dc2626",
      success: (res) => {
        if (res.confirm) this.review(id, "rejected", res.content || "");
      },
    });
  },

  /** 提交审核结果，成功后从列表移除 */
  review(id, status, reason) {
    if (this.data.processing) return;
    this.setData({ processing: id });
    call({ action: "review", id, status, reason: reason || "" })
      .then(() => {
        const list = this.data.list.filter((item) => item.id !== id);
        this.setData({ processing: "", list, total: list.length });
        wx.showToast({ title: status === "approved" ? "已通过" : "已驳回", icon: "success" });
      })
      .catch((err) => {
        this.setData({ processing: "" });
        if (err && err.code === "FORBIDDEN") {
          redirectToApply();
          return;
        }
        wx.showToast({ title: (err && err.message) || "操作失败", icon: "none" });
        // 记录可能已被别人处理，刷新列表
        this.loadList();
      });
  },
});
