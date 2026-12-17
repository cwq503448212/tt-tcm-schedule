// pages/stats/stats.js
// 科室排班数据看板：出勤构成、值班均衡度、周末班分布
const {
  DEPARTMENTS,
  DEFAULT_DEPT,
  currentMonthKey,
  monthTitle,
  shiftMonth,
  buildBoard,
  checkSchedule,
  matchDoctor,
} = require("../../utils/schedule");
const { call, currentAuth, guardApproved, redirectToApply, friendlyError: cloudErrorText } = require("../../utils/auth");

Page({
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    month: "",
    monthTitle: "",
    deptOptions: DEPARTMENTS.map((d) => d.name),
    deptIndex: 0,
    deptId: DEFAULT_DEPT,
    loading: true,
    errorMsg: "",
    board: null,
    check: null,
    myName: "",
  },

  onLoad() {
    this.initNavBar();
    // 前端路由拦截：非 approved 直接回申请页（后端接口同样会校验）
    if (!guardApproved()) return;
    const month = currentMonthKey();
    this.setData({ month, monthTitle: monthTitle(month) });
    this.load();
  },

  onShow() {
    if (this.loaded) this.load();
    // 自定义 tabBar 选中态
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 1 });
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

  currentDoctors() {
    const dept = DEPARTMENTS[this.data.deptIndex] || DEPARTMENTS[0];
    return dept.doctors;
  },

  /** 当前用户对应的医生姓名 */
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

  /** 拉取当月排班并重新计算看板 */
  load() {
    const month = this.data.month;
    this.setData({ loading: !this.loaded, errorMsg: "" });

    return call({ action: "getMonths", dept: this.data.deptId, months: [month] })
      .then((data) => {
        this.loaded = true;
        const doctors = this.currentDoctors();
        this.setData({
          loading: false,
          board: buildBoard(month, data || {}, doctors),
          check: checkSchedule(month, data || {}, doctors),
          myName: this.resolveName(),
        });
      })
      .catch((err) => {
        this.setData({ loading: false, errorMsg: this.friendlyError(err) });
      });
  },

  setMonth(month) {
    this.setData({ month, monthTitle: monthTitle(month) });
    this.load();
  },

  onPrevMonth() {
    this.setMonth(shiftMonth(this.data.month, -1));
  },

  onNextMonth() {
    this.setMonth(shiftMonth(this.data.month, 1));
  },

  onPickMonth(e) {
    if (e.detail.value && e.detail.value !== this.data.month) {
      this.setMonth(e.detail.value);
    }
  },

  onToday() {
    this.setMonth(currentMonthKey());
  },

  onPickDept(e) {
    const idx = Number(e.detail.value) || 0;
    if (idx === this.data.deptIndex) return;
    const dept = DEPARTMENTS[idx];
    this.setData({
      deptIndex: idx,
      deptId: dept.id,
      board: null,
      myName: "",
    });
    this.load();
  },

  onReload() {
    this.load();
  },
});
