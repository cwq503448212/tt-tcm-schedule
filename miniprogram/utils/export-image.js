/**
 * 排班表导出图片：用 Canvas 2D 按数据重绘一张带设计样式的长图（不是截图）
 * 坐标统一用“设计像素”，输出时整体按 scale 放大，避免长图超出画布上限
 */

const PAD = 28;
const NAME_W = 132;
const DAY_W = 88;
const DESIGN_W = PAD * 2 + NAME_W + DAY_W * 7;

const HEADER_H = 186;
const WEEK_LABEL_H = 44;
const WEEK_GAP = 12;
const DATE_HEAD_H = 72;
const ROW_H = 56;
const SECTION_GAP = 30;
const SECTION_TITLE_H = 38;
const STAT_ROW_H = 46;
const LEGEND_ROW_H = 42;
const LEGEND_COLS = 2;
const FOOTER_H = 74;
const MAX_SIDE = 4096;

// 各符号配色（浅底 + 深字）
const TINT = {
  "c-out": { color: "#1d4ed8", bg: "#eaf1ff" },
  "c-duty": { color: "#dc2626", bg: "#feecec" },
  "c-inp": { color: "#0f766e", bg: "#e7f8f2" },
  "c-gast": { color: "#7c3aed", bg: "#f1ecfe" },
  "c-eld": { color: "#b45309", bg: "#fff5dd" },
  "c-study": { color: "#be185d", bg: "#fdeef5" },
  "c-rest": { color: "#6b7280", bg: "#f2f3f5" },
  "c-comp": { color: "#64748b", bg: "#eef2f6" },
};
const TINT_DEFAULT = { color: "#374151", bg: "#f2f4f8" };
const TINT_MUTED = { color: "#c3c9d2", bg: "#f7f8fa" };

const FONT = (size, weight) =>
  `${weight || 500} ${size}px -apple-system, "PingFang SC", "Helvetica Neue", Helvetica, sans-serif`;

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function text(ctx, str, x, y, opt) {
  const o = opt || {};
  ctx.font = FONT(o.size || 20, o.weight);
  ctx.fillStyle = o.color || "#374151";
  ctx.textAlign = o.align || "left";
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

function textWidth(ctx, str, size, weight) {
  ctx.font = FONT(size, weight);
  return ctx.measureText(str).width;
}

function cellFontSize(value) {
  const n = String(value || "").length;
  if (n >= 5) return 14;
  if (n === 4) return 17;
  if (n === 3) return 18;
  if (n === 2) return 20;
  return 22;
}

/** 计算整张图的设计尺寸与输出像素尺寸 */
function measureExport(opt) {
  const weeks = opt.weeks || [];
  const stats = opt.showStats ? opt.stats || [] : [];
  const legend = opt.showLegend ? opt.legend || [] : [];

  let h = HEADER_H + 8;
  weeks.forEach((week) => {
    h += WEEK_LABEL_H + DATE_HEAD_H + (week.rows ? week.rows.length : 0) * ROW_H + WEEK_GAP;
  });
  if (stats.length) h += SECTION_GAP + SECTION_TITLE_H + stats.length * STAT_ROW_H;
  if (legend.length) h += SECTION_GAP + SECTION_TITLE_H + Math.ceil(legend.length / LEGEND_COLS) * LEGEND_ROW_H;
  h += FOOTER_H;
  h = Math.ceil(h);

  // 长图受画布最大边长限制，按高度反推缩放比
  const scale = Math.min(2, MAX_SIDE / h, MAX_SIDE / DESIGN_W);
  return {
    width: DESIGN_W,
    height: h,
    scale,
    pixelW: Math.max(1, Math.round(DESIGN_W * scale)),
    pixelH: Math.max(1, Math.round(h * scale)),
  };
}

function drawHeader(ctx, opt) {
  const grad = ctx.createLinearGradient(0, 0, 0, HEADER_H);
  grad.addColorStop(0, "#eef4ff");
  grad.addColorStop(1, "#ffffff");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, DESIGN_W, HEADER_H);

  ctx.fillStyle = "#2563eb";
  roundRect(ctx, PAD, 50, 10, 80, 5);
  ctx.fill();

  text(ctx, `${opt.deptName}排班表`, PAD + 26, 78, { size: 40, weight: 700, color: "#0f172a" });
  text(ctx, `${opt.monthTitle} · ${opt.scopeText}`, PAD + 26, 122, { size: 24, color: "#5b6472" });

  const tag = "内部资料";
  const tagW = textWidth(ctx, tag, 20, 600) + 26;
  const tagH = 36;
  const tagX = DESIGN_W - PAD - tagW;
  ctx.fillStyle = "#dbeafe";
  roundRect(ctx, tagX, 60, tagW, tagH, 10);
  ctx.fill();
  text(ctx, tag, tagX + tagW / 2, 60 + tagH / 2, { size: 20, weight: 600, color: "#1d4ed8", align: "center" });

  ctx.fillStyle = "#e6ebf2";
  ctx.fillRect(0, HEADER_H - 1, DESIGN_W, 1);
}

function drawWeekLabel(ctx, week, y) {
  const cross = !!week.crossMonth;
  ctx.fillStyle = cross ? "#fffbeb" : "#f7f9fc";
  ctx.fillRect(0, y, DESIGN_W, WEEK_LABEL_H);
  if (cross) {
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(0, y, 6, WEEK_LABEL_H);
  }

  const mid = y + WEEK_LABEL_H / 2;
  const titleText = `第${week.no}周 · ${week.title}`;
  text(ctx, titleText, PAD, mid, {
    size: 22,
    weight: 700,
    color: cross ? "#b45309" : "#374151",
  });
  const titleW = textWidth(ctx, titleText, 22, 700);
  text(ctx, week.weekdayRange || "", PAD + titleW + 12, mid + 1, {
    size: 20,
    color: cross ? "#c2810c" : "#9ca3af",
  });
  if (week.crossTip) {
    text(ctx, week.crossTip, DESIGN_W - PAD, mid, { size: 18, color: "#c2810c", align: "right" });
  }

  ctx.fillStyle = "#eef1f5";
  ctx.fillRect(0, y + WEEK_LABEL_H - 1, DESIGN_W, 1);
}

function drawDateHead(ctx, week, y) {
  ctx.fillStyle = "#eef2f7";
  ctx.fillRect(0, y, DESIGN_W, DATE_HEAD_H);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, y, NAME_W, DATE_HEAD_H);

  const mid = y + DATE_HEAD_H / 2;
  text(ctx, "日期", NAME_W / 2, mid - 15, { size: 19, color: "#64748b", align: "center" });
  text(ctx, "姓名", NAME_W / 2, mid + 15, { size: 19, color: "#64748b", align: "center" });

  (week.days || []).forEach((day, i) => {
    const cx = NAME_W + i * DAY_W;
    if (day.today) {
      ctx.fillStyle = "#e2edff";
      ctx.fillRect(cx, y, DAY_W, DATE_HEAD_H);
    } else if (!day.inMonth) {
      ctx.fillStyle = "#f2f5f9";
      ctx.fillRect(cx, y, DAY_W, DATE_HEAD_H);
    }
    const color = day.today ? "#1d4ed8" : day.inMonth ? "#374151" : "#b9c1cc";
    text(ctx, day.md, cx + DAY_W / 2, mid - 14, { size: 22, weight: 600, color, align: "center" });
    text(ctx, `周${day.weekday}`, cx + DAY_W / 2, mid + 16, {
      size: 19,
      color: day.today ? "#3b82f6" : day.inMonth ? "#9ca3af" : "#c3c9d2",
      align: "center",
    });
    ctx.fillStyle = "#dfe6ef";
    ctx.fillRect(cx + DAY_W - 1, y, 1, DATE_HEAD_H);
  });

  ctx.fillStyle = "#dfe6ef";
  ctx.fillRect(0, y + DATE_HEAD_H - 1, DESIGN_W, 1);
}

function drawDoctorRows(ctx, week, y) {
  (week.rows || []).forEach((row, r) => {
    const ry = y + r * ROW_H;
    const mid = ry + ROW_H / 2;

    ctx.fillStyle = "#fafcff";
    ctx.fillRect(0, ry, NAME_W, ROW_H);
    text(ctx, row.nickname || row.name, NAME_W / 2, mid, { size: 23, weight: 600, color: "#111827", align: "center" });

    (row.cells || []).forEach((cell, c) => {
      const cx = NAME_W + c * DAY_W;
      if (cell.today) {
        ctx.fillStyle = "#f2f7ff";
        ctx.fillRect(cx, ry, DAY_W, ROW_H);
        ctx.fillStyle = "#9ec5fe";
        ctx.fillRect(cx, ry, DAY_W, 1);
        ctx.fillRect(cx, ry + ROW_H - 1, DAY_W, 1);
      } else if (!cell.inMonth) {
        ctx.fillStyle = "#fbfcfd";
        ctx.fillRect(cx, ry, DAY_W, ROW_H);
      }

      if (cell.text) {
        const palette = cell.inMonth ? TINT[cell.cls] || TINT_DEFAULT : TINT_MUTED;
        const size = cellFontSize(cell.text);
        const tw = textWidth(ctx, cell.text, size, 700);
        const chipW = Math.min(DAY_W - 6, tw + 12);
        const chipH = 32;
        ctx.fillStyle = palette.bg;
        roundRect(ctx, cx + (DAY_W - chipW) / 2, mid - chipH / 2, chipW, chipH, 8);
        ctx.fill();
        text(ctx, cell.text, cx + DAY_W / 2, mid, { size, weight: 700, color: palette.color, align: "center" });
      }

      ctx.fillStyle = "#f0f3f6";
      ctx.fillRect(cx + DAY_W - 1, ry, 1, ROW_H);
    });

    ctx.fillStyle = "#e5eaf1";
    ctx.fillRect(NAME_W - 1, ry, 1, ROW_H);
    ctx.fillStyle = "#eef1f5";
    ctx.fillRect(0, ry + ROW_H - 1, DESIGN_W, 1);
  });
}

function drawSectionTitle(ctx, title, note, y) {
  ctx.fillStyle = "#eef1f5";
  ctx.fillRect(0, y, DESIGN_W, 1);
  text(ctx, title, PAD, y + 22, { size: 26, weight: 700, color: "#0f172a" });
  if (note) {
    text(ctx, note, DESIGN_W - PAD, y + 23, { size: 18, color: "#9aa2ae", align: "right" });
  }
}

function drawStats(ctx, stats, y) {
  drawSectionTitle(ctx, "本月出勤统计", "仅统计本月日期", y);
  y += SECTION_TITLE_H;

  stats.forEach((row) => {
    const mid = y + STAT_ROW_H / 2;
    text(ctx, row.nickname || row.name, PAD, mid, { size: 22, weight: 600, color: "#111827" });

    let x = PAD + 112;
    if (!row.items || !row.items.length) {
      text(ctx, "本月无排班", x, mid, { size: 20, color: "#c0c4cc" });
    } else {
      row.items.forEach((item) => {
        const palette = TINT[item.cls] || TINT_DEFAULT;
        text(ctx, item.display, x, mid, { size: 20, weight: 700, color: palette.color });
        x += textWidth(ctx, item.display, 20, 700) + 4;
        const daysText = `${item.days} 天`;
        text(ctx, daysText, x, mid, { size: 20, color: "#6b7280" });
        x += textWidth(ctx, daysText, 20, 500) + 18;
      });
      text(ctx, `共 ${row.totalText} 天`, DESIGN_W - PAD, mid, {
        size: 19,
        color: "#9aa2ae",
        align: "right",
      });
    }

    ctx.fillStyle = "#f4f6f9";
    ctx.fillRect(PAD, y + STAT_ROW_H - 1, DESIGN_W - PAD * 2, 1);
    y += STAT_ROW_H;
  });
}

function drawLegend(ctx, legend, y) {
  drawSectionTitle(ctx, "符号说明", "", y);
  y += SECTION_TITLE_H;

  const colW = (DESIGN_W - PAD * 2) / LEGEND_COLS;
  legend.forEach((item, i) => {
    const col = i % LEGEND_COLS;
    const row = Math.floor(i / LEGEND_COLS);
    const x = PAD + col * colW;
    const mid = y + row * LEGEND_ROW_H + LEGEND_ROW_H / 2;

    const palette = TINT[item.cls] || TINT_DEFAULT;
    const size = String(item.display).length >= 2 ? 17 : 19;
    const tw = textWidth(ctx, item.display, size, 700);
    const chipW = Math.max(40, tw + 14);
    const chipH = 30;
    ctx.fillStyle = palette.bg;
    roundRect(ctx, x, mid - chipH / 2, chipW, chipH, 8);
    ctx.fill();
    text(ctx, item.display, x + chipW / 2, mid, { size, weight: 700, color: palette.color, align: "center" });
    text(ctx, item.label, x + chipW + 12, mid, { size: 19, color: "#4b5563" });
  });
}

/** 按测量结果绘制整张图（ctx 需已按 scale 放大） */
function drawExport(ctx, opt, box) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, box.width, box.height);

  drawHeader(ctx, opt);

  let y = HEADER_H + 8;
  (opt.weeks || []).forEach((week) => {
    drawWeekLabel(ctx, week, y);
    drawDateHead(ctx, week, y + WEEK_LABEL_H);
    drawDoctorRows(ctx, week, y + WEEK_LABEL_H + DATE_HEAD_H);
    y += WEEK_LABEL_H + DATE_HEAD_H + (week.rows ? week.rows.length : 0) * ROW_H + WEEK_GAP;
  });

  const stats = opt.showStats ? opt.stats || [] : [];
  if (stats.length) {
    drawStats(ctx, stats, y + SECTION_GAP);
    y += SECTION_GAP + SECTION_TITLE_H + stats.length * STAT_ROW_H;
  }

  const legend = opt.showLegend ? opt.legend || [] : [];
  if (legend.length) {
    drawLegend(ctx, legend, y + SECTION_GAP);
    y += SECTION_GAP + SECTION_TITLE_H + Math.ceil(legend.length / LEGEND_COLS) * LEGEND_ROW_H;
  }

  const footY = box.height - FOOTER_H;
  ctx.fillStyle = "#eef1f5";
  ctx.fillRect(PAD, footY + 8, DESIGN_W - PAD * 2, 1);
  text(ctx, opt.footerText || "", DESIGN_W / 2, footY + 8 + (FOOTER_H - 8) / 2, {
    size: 19,
    color: "#9aa2ae",
    align: "center",
  });
}

module.exports = {
  measureExport,
  drawExport,
};
