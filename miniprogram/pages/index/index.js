const {
  DOCTORS,
  SYMBOLS,
  buildWeeks,
  buildRows,
  parseCell,
  formatCell,
  describeValue,
  currentMonthKey,
  monthTitle,
  shiftMonth,
  todayKey,
  computeStats,
} = require("../../utils/schedule");

const CLOUD_FN = "schedule";

function callSchedule(data) {
  return wx.cloud.callFunction({ name: CLOUD_FN, data }).then((res) => {
    const result = res.result || {};
    if (!result.ok) {
      throw new Error(result.errMsg || "云函数返回失败");
    }
    return result.data;
  });
}

function formatTime(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return "";
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

Page({
  data: {
    month: "",
    monthTitle: "",
    weeks: [],
    loading: false,
    errorMsg: "",
    emptyHint: false,
    emptyText: "",
    lastUpdateText: "",
    doctorOptions: ["全部医生"].concat(DOCTORS),
    doctorIndex: 0,
    legend: SYMBOLS.map((s) => ({ code: s.code, display: s.display, label: s.label, cls: s.cls })),
    legendShow: false,
    chips: SYMBOLS.map((s) => ({ code: s.code, display: s.display, cls: s.cls })),
    panel: {
      show: false,
      title: "",
      input: "",
      desc: "",
      descError: false,
      note: "",
      saving: false,
      weekIdx: -1,
      rowIdx: -1,
      colIdx: -1,
      date: "",
      doctor: "",
      focus: false,
    },
    statsShow: false,
    statsTitle: "",
    statsRows: [],
  },

  onLoad() {
    this.daysMap = {};
    this.monthMeta = {};
    this.setMonth(currentMonthKey());
  },

  setMonth(month) {
    this.setData({ month, monthTitle: monthTitle(month), panel: Object.assign({}, this.data.panel, { show: false }) });
    this.loadMonth(month);
  },

  loadMonth(month) {
    const weeks = buildWeeks(month, todayKey());
    this.baseWeeks = weeks;
    const months = [];
    weeks.forEach((w) => {
      w.days.forEach((d) => {
        if (months.indexOf(d.month) < 0) months.push(d.month);
      });
    });

    this.setData({ loading: true, errorMsg: "" });

    return callSchedule({ action: "getMonths", months })
      .then((data) => {
        this.daysMap = data || {};
        this.monthMeta = {};
        Object.keys(this.daysMap).forEach((key) => {
          this.monthMeta[key] = this.daysMap[key] || {};
        });
        this.render();
        this.setData({ loading: false });
      })
      .catch((err) => {
        this.daysMap = {};
        this.render();
        this.setData({ loading: false, errorMsg: this.friendlyError(err) });
      });
  },

  friendlyError(err) {
    const msg = (err && (err.errMsg || err.message)) || String(err || "");
    if (msg.indexOf("FunctionName") >= 0 || msg.indexOf("function not found") >= 0 || msg.indexOf("-501000") >= 0) {
      return "云函数 schedule 还没部署：在开发者工具里右键 cloudfunctions/schedule → 上传并部署（云端安装依赖）";
    }
    if (msg.indexOf("Environment not found") >= 0) {
      return "云开发环境不存在，请先在开发者工具开通云开发";
    }
    return `加载失败：${msg}`;
  },

  render() {
    const weeks_ = buildRows(this.baseWeeks || [], this.daysMap, this.visibleDoctors());
    let hasAny = false;
    weeks_.forEach((w) => {
      w.rows.forEach((row) => {
        row.cells.forEach((cell) => {
          if (cell.value) hasAny = true;
        });
      });
    });

    const meta = this.monthMeta[this.data.month];
    const time = meta ? formatTime(meta.updatedAt) : "";

    this.setData({
      weeks: weeks_,
      emptyHint: !hasAny,
      emptyText: this.data.doctorIndex > 0 ? `${DOCTORS[this.data.doctorIndex - 1]}本月还没有排班` : "本月还没有排班，点击任意单元格开始录入",
      lastUpdateText: time ? `本月最后修改 ${time}` : "",
    });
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

  /** 当前筛选下要展示的医生名单 */
  visibleDoctors() {
    const idx = this.data.doctorIndex;
    return idx > 0 ? [DOCTORS[idx - 1]] : DOCTORS;
  },

  onPickDoctor(e) {
    const idx = Number(e.detail.value) || 0;
    if (idx === this.data.doctorIndex) return;
    this.setData({ doctorIndex: idx });
    this.render();
  },

  onClearDoctor() {
    if (this.data.doctorIndex === 0) return;
    this.setData({ doctorIndex: 0 });
    this.render();
  },

  onReload() {
    this.loadMonth(this.data.month);
  },

  onTapCell(e) {
    const ds = e.currentTarget.dataset;
    const weekIdx = Number(ds.week);
    const rowIdx = Number(ds.row);
    const colIdx = Number(ds.col);
    const week = this.data.weeks[weekIdx];
    if (!week) return;
    const row = week.rows[rowIdx];
    const cell = row.cells[colIdx];
    const day = week.days[colIdx];

    this.setData({
      panel: {
        show: true,
        title: `${cell.date.slice(5)} 周${day.weekday} · ${row.name}`,
        input: cell.value,
        desc: describeValue(cell.value),
        descError: false,
        note: day.inMonth ? "" : `该日期属于 ${cell.month} 月排班，保存后写入该月`,
        saving: false,
        weekIdx,
        rowIdx,
        colIdx,
        date: cell.date,
        doctor: row.name,
        focus: false,
      },
    });
  },

  closePanel() {
    this.setData({ "panel.show": false, "panel.focus": false });
  },

  onInput(e) {
    const input = e.detail.value;
    const parsed = parseCell(input);
    this.setData({
      "panel.input": input,
      "panel.desc": parsed.ok ? describeValue(parsed.value) : "输入有误",
      "panel.descError": !parsed.ok,
    });
  },

  onPickSymbol(e) {
    const code = e.currentTarget.dataset.code;
    const current = String(this.data.panel.input || "").trim();
    let next;

    if (!current) {
      next = code;
    } else if (current.indexOf("/") < 0 && current.indexOf("／") < 0) {
      // 已经有单段（整天），再点一次作为下午
      next = `${current}/${code}`;
    } else {
      const segments = current.replace(/／/g, "/").split("/");
      segments[1] = code;
      next = segments.slice(0, 2).join("/");
    }

    const parsed = parseCell(next);
    this.setData({
      "panel.input": parsed.ok ? parsed.value : next,
      "panel.desc": parsed.ok ? describeValue(parsed.value) : "输入有误",
      "panel.descError": !parsed.ok,
    });
  },

  onClear() {
    this.saveCell("");
  },

  onSave() {
    this.saveCell(null);
  },

  saveCell(forceValue) {
    const panel = this.data.panel;
    if (panel.saving || !panel.date) return;

    let value;
    if (forceValue === null) {
      const parsed = parseCell(panel.input);
      if (!parsed.ok) {
        wx.showToast({ title: parsed.error, icon: "none" });
        return;
      }
      value = parsed.value;
    } else {
      value = forceValue;
    }

    this.setData({ "panel.saving": true });

    callSchedule({
      action: "setCell",
      month: panel.date.slice(0, 7),
      date: panel.date,
      doctor: panel.doctor,
      value,
    })
      .then((data) => {
        this.applyCell(panel.weekIdx, panel.rowIdx, panel.colIdx, data.value || "", panel.date, panel.doctor);
        this.setData({ "panel.show": false, "panel.saving": false, "panel.focus": false });
        wx.showToast({ title: value ? "已保存" : "已清空", icon: "success" });
      })
      .catch((err) => {
        this.setData({ "panel.saving": false });
        const msg = (err && (err.errMsg || err.message)) || "保存失败";
        wx.showToast({ title: msg, icon: "none" });
      });
  },

  applyCell(weekIdx, rowIdx, colIdx, value, date, doctor) {
    const formatted = formatCell(value);
    const path = `weeks[${weekIdx}].rows[${rowIdx}].cells[${colIdx}]`;
    this.setData({
      [`${path}.value`]: value,
      [`${path}.text`]: formatted.text,
      [`${path}.cls`]: formatted.cls,
      [`${path}.size`]: formatted.size,
      emptyHint: false,
    });

    const month = date.slice(0, 7);
    if (!this.daysMap[month]) this.daysMap[month] = { days: {} };
    if (!this.daysMap[month].days) this.daysMap[month].days = {};
    const dayData = this.daysMap[month].days[date] || (this.daysMap[month].days[date] = {});
    if (value) {
      dayData[doctor] = value;
    } else {
      delete dayData[doctor];
    }
  },

  openLegend() {
    this.setData({ legendShow: true });
  },

  closeLegend() {
    this.setData({ legendShow: false });
  },

  openStats() {
    const month = this.data.month;
    this.setData({
      statsShow: true,
      statsTitle: `${monthTitle(month)} 统计`,
      statsRows: computeStats(month, this.daysMap, DOCTORS),
    });
  },

  closeStats() {
    this.setData({ statsShow: false });
  },

  noop() {},
});
