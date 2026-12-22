// pages/mine/mine.js
// 个人中心：我的班、本月个人数据、身份认领与常用入口
const {
  DEPARTMENTS,
  DEFAULT_DEPT,
  SYMBOLS,
  currentMonthKey,
  monthTitle,
  todayKey,
  shiftDate,
  matchDoctor,
  buildMyCard,
  buildBoard,
  displayName: toNickname,
} = require("../../utils/schedule");
const { call, currentAuth, guardApproved, redirectToApply, friendlyError: cloudErrorText } = require("../../utils/auth");

const VERSION = "1.1.0";

Page({
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    deptOptions: DEPARTMENTS.map((d) => d.name),
    deptIndex: 0,
    deptId: DEFAULT_DEPT,
    doctorName: "",
    nickname: "",
    avatarText: "",
    statusText: "",
    myCard: null,
    unbound: false,
    monthTitle: "",
    monthStat: null,
    loading: false,
    errorMsg: "",
    bindShow: false,
    bindDoctors: [],
    binding: false,
    legendShow: false,
    legend: SYMBOLS.map((s) => ({ code: s.code, display: s.display, label: s.label, cls: s.cls })),
    version: VERSION,
  },

  onLoad() {
    this.initNavBar();
  },

  onShow() {
    // 每次回到本页都复查权限并刷新数据（排班页改完班后这里要跟着变）
    if (!guardApproved()) return;
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 2 });
    this.load();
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

  deptName() {
    return (DEPARTMENTS[this.data.deptIndex] || DEPARTMENTS[0]).name;
  },

  currentDoctors() {
    return (DEPARTMENTS[this.data.deptIndex] || DEPARTMENTS[0]).doctors;
  },

  /** 当前用户对应的医生姓名：优先用已认领的，其次用申请姓名自动匹配 */
  resolveName() {
    const auth = currentAuth() || {};
    const doctors = this.currentDoctors();
    if (auth.doctorName && doctors.indexOf(auth.doctorName) >= 0) return auth.doctorName;
    return matchDoctor(auth.name, doctors);
  },

  friendlyError(err) {
    if (err && err.code === "FORBIDDEN") {
      redirectToApply();
      return "";
    }
    return cloudErrorText(err);
  },

  /** 身份区：姓名、头像首字、审核状态 */
  applyProfile(doctorName) {
    const auth = currentAuth() || {};
    // 医生代号（昵称）同时用于内部匹配与显示；未认领时用申请姓名
    const nickname = doctorName ? toNickname(doctorName) : auth.name || "未认领";
    this.setData({
      nickname,
      avatarText: nickname.slice(0, 1),
      statusText: auth.status === "approved" ? "已通过审核" : "",
    });
  },

  load() {
    const doctors = this.currentDoctors();
    const doctorName = this.resolveName();

    if (!doctors.length) {
      this.applyProfile("");
      this.setData({ myCard: null, unbound: false, monthStat: null, errorMsg: "" });
      return;
    }
    if (!doctorName) {
      this.applyProfile("");
      this.setData({ myCard: null, unbound: true, monthStat: null, doctorName: "", errorMsg: "" });
      return;
    }

    const today = todayKey();
    const dates = [];
    const addDate = (date) => {
      if (dates.indexOf(date) < 0) dates.push(date);
    };
    const weekStart = shiftDate(today, -((new Date().getDay() + 6) % 7));
    for (let i = 0; i < 7; i++) addDate(shiftDate(weekStart, i));
    // 往后看两周，用于算出下一次值班
    for (let i = 0; i < 14; i++) addDate(shiftDate(today, i));

    const month = currentMonthKey();
    const months = [month];
    dates.forEach((date) => {
      const key = date.slice(0, 7);
      if (months.indexOf(key) < 0) months.push(key);
    });

    this.setData({ errorMsg: "" });

    return call({ action: "getMonths", dept: this.data.deptId, months })
      .then((data) => {
        const daysMap = data || {};
        const card = buildMyCard(doctorName, daysMap);
        const board = buildBoard(month, daysMap, doctors);
        const mine = board.people.filter((p) => p.name === doctorName)[0];

        this.setData({
          doctorName,
          unbound: false,
          myCard: Object.assign({}, card, { deptName: this.deptName() }),
          monthTitle: monthTitle(month),
          monthStat: mine
            ? {
                dutyText: mine.dutyText,
                workText: mine.workText,
                weekendText: mine.weekendText,
                totalText: mine.totalText,
              }
            : null,
        });
        this.applyProfile(doctorName);
      })
      .catch((err) => {
        this.setData({ errorMsg: this.friendlyError(err) });
      });
  },

  onPickDept(e) {
    const idx = Number(e.detail.value) || 0;
    if (idx === this.data.deptIndex) return;
    const dept = DEPARTMENTS[idx];
    this.setData({
      deptIndex: idx,
      deptId: dept.id,
      myCard: null,
      monthStat: null,
      doctorName: "",
    });
    this.load();
  },

  openBind() {
    const doctors = this.currentDoctors();
    if (!doctors.length) {
      wx.showToast({ title: "该科室还没有配置医生名单", icon: "none" });
      return;
    }
    this.setData({
      bindShow: true,
      bindDoctors: doctors.map((name) => ({ name, nickname: toNickname(name), taken: false })),
    });
    // 标记已被其他人认领的姓名，避免两个人抢同一个
    call({ action: "listBound" })
      .then((data) => {
        const names = (data && data.names) || [];
        this.setData({
          bindDoctors: doctors.map((name) => ({ name, nickname: toNickname(name), taken: names.indexOf(name) >= 0 })),
        });
      })
      .catch(() => {});
  },

  closeBind() {
    this.setData({ bindShow: false });
  },

  onPickBind(e) {
    if (this.data.binding) return;
    const doctorName = e.currentTarget.dataset.name;
    if (!doctorName) return;

    const target = this.data.bindDoctors.filter((item) => item.name === doctorName)[0];
    if (target && target.taken) {
      wx.showToast({ title: `「${toNickname(doctorName)}」已被其他成员认领`, icon: "none" });
      return;
    }

    this.setData({ binding: true });
    call({ action: "bindDoctor", doctorName })
      .then(() => {
        const auth = currentAuth();
        if (auth) auth.doctorName = doctorName;
        this.setData({ bindShow: false, binding: false });
        this.load();
        wx.showToast({ title: "已认领", icon: "success" });
      })
      .catch((err) => {
        this.setData({ binding: false });
        wx.showToast({ title: (err && err.message) || "认领失败", icon: "none" });
      });
  },

  openLegend() {
    this.setData({ legendShow: true });
  },

  closeLegend() {
    this.setData({ legendShow: false });
  },

  onOpenReview() {
    wx.navigateTo({ url: "/pages/review/review" });
  },

  onGoSchedule() {
    wx.switchTab({ url: "/pages/index/index" });
  },

  noop() {},
});
