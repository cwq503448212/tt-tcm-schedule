/**
 * 摇一摇随机排班：炫技主场
 * - 摇动手机 / 点击按钮触发，老虎机式滚动动画
 * - 公平轮值算法（轮转 + 洗牌）保证每人次数均衡
 * - 先预览再确认，一次性批量写入云端
 */
const {
  DEPARTMENTS,
  DEFAULT_DEPT,
  SYMBOLS,
  buildWeeks,
  todayKey,
  currentMonthKey,
  shiftMonth,
  monthTitle,
  makeShakePlan,
  shakeBalance,
  formatCell,
  displayName,
} = require("../../utils/schedule");
const {
  call: callSchedule,
  guardApproved,
  redirectToApply,
  friendlyError: cloudErrorText,
} = require("../../utils/auth");

// 可被随机分配的班次（补休/休不参与随机）
const ASSIGNABLE = SYMBOLS.filter((s) => ["门", "值", "日", "胃", "老年", "进修"].indexOf(s.code) >= 0);

const SCOPE_OPTIONS = [
  { key: "all", label: "整月每天" },
  { key: "weekday", label: "仅工作日" },
  { key: "weekend", label: "仅周末" },
];

function weekdayOf(date) {
  return new Date(`${date}T00:00:00`).getDay(); // 0=周日
}

Page({
  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    month: "",
    monthTitle: "",
    deptIndex: 0,
    deptName: "",
    deptNames: DEPARTMENTS.map((d) => d.name),
    doctorCount: 0,
    // 可选班次（用户勾选 + 每天人数）
    classOptions: [],
    countRange: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    countLabels: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    // 日期范围：all 全月 / weekday 工作日 / weekend 周末
    scopeOptions: SCOPE_OPTIONS,
    scopeIndex: 0,
    scopeLabels: SCOPE_OPTIONS.map((s) => s.label),
    // 是否只填充空白格
    onlyEmpty: true,
    // 老虎机动画
    rolling: false,
    reelSymbols: [],
    reelDoctors: [], // 医生代号（昵称），写入用
    reelNames: [], // 昵称，转盘动画显示用（与代号一致）
    // 结果预览
    plan: [],
    planGroups: [],
    balanceRows: [],
    reelRows: [],
    planSummary: "",
    hasPlan: false,
    saving: false,
    sensorOn: false,
  },

  onLoad() {
    if (!guardApproved()) return;
    this.initNavBar();
    const idx = 0;
    const dept = DEPARTMENTS[idx] || DEPARTMENTS[0];
    this.setData({
      month: currentMonthKey(),
      monthTitle: monthTitle(currentMonthKey()),
      deptIndex: idx,
      deptName: dept.name,
      doctorCount: dept.doctors.length,
      classOptions: ASSIGNABLE.map((s, i) => ({
        code: s.code,
        display: s.display,
        cls: s.cls,
        checked: i === 1, // 默认只选"值"
        count: 1,
      })),
    });
    this.daysMap = {};
    this.lastShakeAt = 0;
    this.reelTimer = null;
    this.loadMonth();
  },

  onShow() {
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 0 });
  },

  onUnload() {
    this.stopSensor();
    this.clearReel();
  },

  onHide() {
    this.stopSensor();
    this.clearReel();
  },

  initNavBar() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const statusBarHeight = info.statusBarHeight || 20;
    let navBarHeight = 44;
    if (wx.getMenuButtonBoundingClientRect) {
      const menu = wx.getMenuButtonBoundingClientRect();
      if (menu && menu.height) navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height;
    }
    this.setData({ statusBarHeight, navBarHeight });
  },

  /* ------------------------------ 数据加载 ------------------------------ */

  loadMonth() {
    const months = [];
    buildWeeks(this.data.month, todayKey()).forEach((w) => {
      w.days.forEach((d) => {
        if (months.indexOf(d.month) < 0) months.push(d.month);
      });
    });
    return callSchedule({ action: "getMonths", dept: this.currentDept().id, months })
      .then((data) => {
        this.daysMap = data || {};
      })
      .catch((err) => {
        if (err && err.code === "FORBIDDEN") {
          redirectToApply();
          return;
        }
        wx.showToast({ title: cloudErrorText(err), icon: "none" });
      });
  },

  currentDept() {
    return DEPARTMENTS[this.data.deptIndex] || DEPARTMENTS[0];
  },

  onPickMonth(e) {
    const val = e.detail.value;
    if (val && val !== this.data.month) {
      this.setData({ month: val, monthTitle: monthTitle(val), hasPlan: false });
      this.loadMonth();
    }
  },

  onPrevMonth() {
    const m = shiftMonth(this.data.month, -1);
    this.setData({ month: m, monthTitle: monthTitle(m), hasPlan: false });
    this.loadMonth();
  },

  onNextMonth() {
    const m = shiftMonth(this.data.month, 1);
    this.setData({ month: m, monthTitle: monthTitle(m), hasPlan: false });
    this.loadMonth();
  },

  onPickDept(e) {
    const idx = Number(e.detail.value) || 0;
    const dept = DEPARTMENTS[idx] || DEPARTMENTS[0];
    this.setData({ deptIndex: idx, deptName: dept.name, doctorCount: dept.doctors.length, hasPlan: false });
    this.loadMonth();
  },

  /* ------------------------------ 选项交互 ------------------------------ */

  onToggleClass(e) {
    const code = e.currentTarget.dataset.code;
    const list = this.data.classOptions.map((item) =>
      item.code === code ? Object.assign({}, item, { checked: !item.checked }) : item
    );
    this.setData({ classOptions: list, hasPlan: false });
  },

  onCountChange(e) {
    const code = e.currentTarget.dataset.code;
    // picker 返回的是下标（0~8），加 1 得到每天人数（1~9）
    const count = Math.max(1, Math.min(9, (Number(e.detail.value) || 0) + 1));
    const list = this.data.classOptions.map((item) =>
      item.code === code ? Object.assign({}, item, { count }) : item
    );
    this.setData({ classOptions: list, hasPlan: false });
  },

  onPickScope(e) {
    this.setData({ scopeIndex: Number(e.detail.value) || 0, hasPlan: false });
  },

  onToggleEmpty() {
    this.setData({ onlyEmpty: !this.data.onlyEmpty, hasPlan: false });
  },

  /* ------------------------------ 摇一摇 ------------------------------ */

  onReady() {
    // 进页面即尝试开启摇动感应；部分机型需在用户手势后才能启用，点按钮时会再试一次
    this.enableSensor();
  },

  enableSensor() {
    if (this.data.sensorOn) return;
    wx.startAccelerometer({ interval: "normal", success: () => this.setData({ sensorOn: true }) });
    this.accelHandler = (res) => {
      const a = res || {};
      const x = a.x || 0;
      const y = a.y || 0;
      const z = a.z || 0;
      const strength = Math.sqrt(x * x + y * y + z * z);
      const now = Date.now();
      // 重力约 9.8，摇动会明显超过 13；2 秒内只触发一次
      if (strength > 13 && now - (this.lastShakeAt || 0) > 2000 && !this.data.rolling) {
        this.lastShakeAt = now;
        this.shake();
      }
    };
    wx.onAccelerometerChange(this.accelHandler);
  },

  stopSensor() {
    if (this.accelHandler) {
      wx.offAccelerometerChange(this.accelHandler);
      this.accelHandler = null;
    }
    if (this.data.sensorOn) {
      wx.stopAccelerometer();
      this.setData({ sensorOn: false });
    }
  },

  onShakeTap() {
    this.enableSensor();
    this.shake();
  },

  shake() {
    if (this.data.rolling || this.data.saving) return;
    const dept = this.currentDept();
    const doctors = dept.doctors || [];
    if (!doctors.length) {
      wx.showToast({ title: "该科室还没配置医生", icon: "none" });
      return;
    }
    const rules = this.data.classOptions.filter((c) => c.checked).map((c) => ({ code: c.code, count: c.count }));
    if (!rules.length) {
      wx.showToast({ title: "至少勾选一个班次", icon: "none" });
      return;
    }

    const dates = this.targetDates();
    if (!dates.length) {
      wx.showToast({ title: "当前范围没有可排的日期", icon: "none" });
      return;
    }

    const seed = Date.now() + Math.floor(Math.random() * 100000);
    const raw = makeShakePlan(dates, doctors, rules, seed);
    const plan = this.data.onlyEmpty ? raw.filter((c) => this.isCellEmpty(c.date, c.doctor)) : raw;

    if (!plan.length) {
      wx.showToast({ title: "所选范围都已排满，可关闭「只填空白」", icon: "none" });
      return;
    }

    wx.vibrateShort && wx.vibrateShort({ type: "medium" });
    this.startReel(doctors, plan);
  },

  targetDates() {
    const scope = this.data.scopeOptions[this.data.scopeIndex].key;
    const days = [];
    buildWeeks(this.data.month, todayKey()).forEach((w) => {
      w.days.forEach((d) => {
        if (!d.inMonth) return;
        const wd = weekdayOf(d.date);
        if (scope === "weekday" && (wd === 0 || wd === 6)) return;
        if (scope === "weekend" && wd !== 0 && wd !== 6) return;
        days.push(d.date);
      });
    });
    return days;
  },

  isCellEmpty(date, doctor) {
    const month = date.slice(0, 7);
    const md = (this.daysMap[month] && this.daysMap[month].days) || {};
    const day = md[date] || {};
    return !day[doctor];
  },

  startReel(doctors, plan) {
    const symbols = this.data.classOptions.filter((c) => c.checked);
    this.setData({ rolling: true, hasPlan: false, reelSymbols: symbols.map((s) => s.display) });

    let tick = 0;
    const total = 18; // 约 1.1 秒
    this.reelTimer = setInterval(() => {
      tick++;
      // 滚动显示随机的 医生×班次 组合（昵称代号留底并上屏）
      const reelDoctors = symbols.map(() => doctors[Math.floor(Math.random() * doctors.length)]);
      this.setData({ reelDoctors, reelNames: reelDoctors.map(displayName) });
      if (tick >= total) {
        this.clearReel();
        this.showPlan(plan);
      }
    }, 60);
  },

  clearReel() {
    if (this.reelTimer) {
      clearInterval(this.reelTimer);
      this.reelTimer = null;
    }
  },

  /* ------------------------------ 结果预览 ------------------------------ */

  showPlan(plan) {
    // 按日期分组
    const groupMap = {};
    plan.forEach((cell) => {
      if (!groupMap[cell.date]) groupMap[cell.date] = [];
      groupMap[cell.date].push(cell);
    });
    const planGroups = Object.keys(groupMap)
      .sort()
      .map((date) => {
        const wd = weekdayOf(date);
        return {
          date,
          md: date.slice(5),
          weekday: ["日", "一", "二", "三", "四", "五", "六"][wd],
          isWeekend: wd === 0 || wd === 6,
          cells: groupMap[date].map((c) => {
            const f = formatCell(c.value);
            return { doctor: c.doctor, nickname: displayName(c.doctor), text: f.text, cls: f.cls };
          }),
        };
      });

    const balance = shakeBalance(plan);
    const doctors = this.currentDept().doctors || [];
    const balanceRows = doctors
      .map((name) => {
        const row = balance[name] || {};
        const codes = Object.keys(row);
        let total = 0;
        codes.forEach((code) => (total += row[code]));
        return { name, nickname: displayName(name), detail: codes.map((c) => `${c}×${row[c]}`).join(" "), total };
      })
      .sort((a, b) => b.total - a.total);

    const byDate = {};
    plan.forEach((c) => {
      const k = `${c.value}`;
      byDate[k] = (byDate[k] || 0) + 1;
    });
    const summary = Object.keys(byDate)
      .map((k) => `${k} ${byDate[k]} 次`)
      .join(" · ");

    this.setData({
      rolling: false,
      plan,
      planGroups,
      balanceRows,
      reelRows: balanceRows.slice(0, 5),
      planSummary: `${plan.length} 格 · ${summary}`,
      hasPlan: true,
    });
    wx.vibrateShort && wx.vibrateShort({ type: "success" });
  },

  /* ------------------------------ 批量写入 ------------------------------ */

  onConfirm() {
    if (this.data.saving || !this.data.plan.length) return;
    const cells = this.data.plan.map((c) => ({
      month: c.date.slice(0, 7),
      date: c.date,
      doctor: c.doctor,
      value: c.value,
    }));
    const dept = this.currentDept().id;
    this.setData({ saving: true });
    wx.showLoading({ title: "正在写入…", mask: true });

    // 优先走批量接口；云端若还是旧版（没有 setCells），自动降级为逐格写入
    callSchedule({ action: "setCells", dept, cells })
      .catch((err) => {
        const msg = (err && (err.errMsg || err.message)) || "";
        if (msg.indexOf("未知 action") >= 0 && msg.indexOf("setCells") >= 0) {
          return this.writeCellsFallback(dept, cells);
        }
        throw err;
      })
      .then((data) => {
        wx.hideLoading();
        this.setData({ saving: false });
        wx.showToast({ title: `已写入 ${data.written} 格`, icon: "success" });
        // 清空预览，重新加载数据
        this.setData({ hasPlan: false, plan: [], planGroups: [] });
        this.loadMonth();
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ saving: false });
        if (err && err.code === "FORBIDDEN") {
          redirectToApply();
          return;
        }
        wx.showModal({
          title: "写入失败",
          content: cloudErrorText(err),
          showCancel: false,
        });
      });
  },

  /** 兼容旧版云函数：逐个调用 setCell 串行写入，不依赖批量接口 */
  writeCellsFallback(dept, cells) {
    return cells
      .reduce((chain, c, i) => {
        return chain.then((count) => {
          wx.showLoading({ title: `写入 ${i + 1}/${cells.length}`, mask: true });
          return callSchedule({
            action: "setCell",
            dept,
            month: c.month,
            date: c.date,
            doctor: c.doctor,
            value: c.value,
          })
            .then(() => count + 1)
            .catch(() => count); // 单格失败不中断，最后统计成功数
        });
      }, Promise.resolve(0))
      .then((written) => ({ written }));
  },

  onCancelPlan() {
    this.setData({ hasPlan: false, plan: [], planGroups: [], balanceRows: [] });
  },

  onGoBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.switchTab({ url: "/pages/index/index" }),
    });
  },

  noop() {},
});
