# 科室医生排班表（微信小程序 + 云开发）

按「月」展示医生排班，一个月一条数据库记录；按自然周（周一~周日）拆成多张表格，表头吸顶、姓名列吸附左侧、可横向滑动。

## 目录结构

```
miniprogram/
  app.js                    云开发初始化（自动使用当前环境）
  pages/index/              排班表页面（唯一的业务页面）
  utils/schedule.js         医生名单、符号字典、周切分、输入解析、统计
cloudfunctions/
  schedule/                 排班读写云函数（getMonths / setCell）
```

## 环境与部署现状

- 云环境：`long-cow-d4gxpxb2ae6d182ed`（微信体验版），已写入 `miniprogram/app.js`。
- 该环境是 **PG 模式**（2026-10-30 之后新建的微信云开发环境只有 PostgreSQL，没有文档型数据库）。
  为继续用文档型数据库的接口，已通过云 API `EnablePGDocumentExt` 启用 **pgdoc 文档插件**，数据落在 PG 的 `pgdoc_data` schema。
- 云函数 `schedule` 已部署，运行时 `Nodejs20.19`，依赖 `wx-server-sdk@5.0.1-beta.2`
  （PG 环境的云函数要求 5.0.1-beta.1 及以上，**不要把版本降到 2.x**，否则会报 `-501001 RESOURCE_NOT_FOUND`）。
- PG 环境在微信开发者工具的云开发面板里看不到，资源管理走腾讯云侧控制台：
  https://tcb.cloud.tencent.com/dev?envId=long-cow-d4gxpxb2ae6d182ed

## 以后改完代码怎么重新部署

用微信开发者工具：右键 `cloudfunctions/schedule` → **上传并部署：云端安装依赖**。

或用 CloudBase CLI（本机临时装在 `%TEMP%\tcbcli`）：

```bash
tcb login
tcb fn deploy schedule -e long-cow-d4gxpxb2ae6d182ed --dir cloudfunctions/schedule --force --install-dependency true
```

数据库集合 `schedules` 会在第一次保存排班时自动创建（云函数里会兜底建集合），正常不需要手工建。


## 修改医生名单

编辑 `miniprogram/utils/schedule.js` 顶部的 `DOCTORS` 数组，保存后重新编译即可，顺序即表格行顺序。

```js
const DOCTORS = ["杨铭", "王一博", "许鑫", "王琼琼", "金钦毅", "郑普宇", "袁菁"];
```

## 符号字典

| 存储值 | 展示 | 含义 |
| --- | --- | --- |
| `门` | 门 | 门诊 |
| `值` | 值 | 24 小时值班 |
| `日` | 日 | 住院部日班 |
| `胃` | 胃 | 胃镜 |
| `老年` | 老年 | 老年大学义诊 |
| `进修` | 进修 | 外出进修（不在本院） |
| `休` | 休 | 休息 |
| `补休` | / | 值班后补休 |

- 一格对应「上午 / 下午」两段，用 `/` 分隔存储：`门/休`、`门/门`、`补休/休`。
- 两段相同时只显示单字（`门/门` 显示为「门」，表示全天）。
- 补休存储为 `补休`（避免和分隔符 `/` 冲突），单独出现时展示为 `/`。
- 录入时可以直接输入 `门/休`、`门值`（自动拆成 `门/值`）、`/`（整天补休）、`老年休`。

## 数据模型

集合 `schedules`，**一个月一条记录**，`_id` 就是月份 `2026-12`：

```json
{
  "_id": "2026-12",
  "month": "2026-12",
  "days": {
    "2026-12-21": { "杨铭": "门/门", "王一博": "休/休" },
    "2026-12-22": { "杨铭": "门/门" }
  },
  "updatedBy": "openid",
  "updatedAt": "服务器时间"
}
```

- 按「日期 + 医生」存单格，保存时只更新这一格，多人同时编辑不同格子不会互相覆盖。
- 周按自然周切分，首尾会显示相邻月份的日期（灰色）；在跨月格子上保存会写入该日期所属月份的记录。

## 云函数接口

`cloudfunctions/schedule`：

- `{ action: "getMonths", months: ["2026-11", "2026-12"] }` → 返回这些月份的排班数据。
- `{ action: "setCell", month, date, doctor, value }` → 单格写入，`value` 为空表示清空。
