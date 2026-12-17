# 科室医生排班表（微信小程序 + 云开发）

按「科室 + 月」展示医生排班，一个科室一个月一条数据库记录；按自然周（周一~周日）拆成多张表格，表头吸顶、姓名列吸附左侧、可横向滑动。

## 目录结构

```
miniprogram/
  app.js                    云开发初始化（指定环境）
  pages/apply/              权限申请页（入口页：无记录 / pending / rejected 三态）
  pages/index/              排班表页面（筛选行右侧「摇一摇」入口）
  pages/stats/              数据看板
  pages/mine/               我的
  pages/review/             申请审核页（仅 approved 可进）
  pages/shake/              摇一摇随机排班（炫技页）
  utils/schedule.js         科室与医生名单、符号字典、周切分、输入解析、统计、随机排班算法
  utils/auth.js             wx.login、云函数调用、权限状态与路由拦截
  utils/export-image.js     Canvas 2D 重绘排班表长图
cloudfunctions/
  schedule/                 排班读写 + 成员权限云函数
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

用微信开发者工具：右键 `cloudfunctions/schedule` **这个子文件夹**（不是 `cloudfunctions` 根目录）→ **上传并部署：云端安装依赖**。注意要选带"部署"字样的那一项，只点「上传」不会更新云端代码（会报"未知 action"）。

或用 CloudBase CLI（本机临时装在 `%TEMP%\tcbcli`）：

```bash
tcb login
tcb fn deploy schedule -e long-cow-d4gxpxb2ae6d182ed --dir cloudfunctions/schedule --force --install-dependency true
```

数据库集合 `schedules` 会在第一次保存排班时自动创建（云函数里会兜底建集合），正常不需要手工建。


## 修改科室与医生名单

编辑 `miniprogram/utils/schedule.js` 顶部的 `DEPARTMENTS` 数组：每个科室有自己的 `id`、名称和医生名单，`doctors` 为空表示该科室还没配置医生（表格只显示日期，没有医生行）。医生顺序即表格行顺序。

```js
const DEPARTMENTS = [
  { id: "digest", name: "消化内科", doctors: ["杨铭", "王一博", "许鑫", "王琼琼", "金钦毅", "郑普宇", "袁菁"] },
  { id: "cardio", name: "心血管内科", doctors: [] },
  // ...
];
```

科室 `id` 同时是数据库文档前缀（`digest_2026-12`），改名可以，改 `id` 会让旧排班对不上。

### 医生昵称（显示层）

界面上看到的医生名是**昵称**，名单里配置的仍是**真名**。映射表在 `schedule.js` 顶部的 `ALIAS`：

| 真名 | 昵称 | 真名 | 昵称 |
| --- | --- | --- | --- |
| 杨铭 | 铭铭 | 王琼琼 | 琼琼 |
| 王一博 | 博博 | 金钦毅 | 毅毅 |
| 许鑫 | 鑫鑫 | 郑普宇 | 宇宇 |
| 袁菁 | 菁菁 | | |

**关键约定：真名是数据库主键和存储值，绝不改动**。`ALIAS` 只在显示层用 `displayName(name)` 翻译。已排的班、认领、写入、多人协作全部走真名——改昵称零风险，想恢复真名删掉映射即可。新增医生若不在表里，会原样显示真名。

改昵称只改 `ALIAS` 一张表，重新编译即可，不用动数据库、不用重新部署云函数。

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

集合 `schedules`，**一个科室一个月一条记录**，`_id` 是「科室 id_月份」：

```json
{
  "_id": "digest_2026-12",
  "dept": "digest",
  "month": "2026-12",
  "days": {
    "2026-12-21": { "杨铭": "门/门", "王一博": "休/休" },
    "2026-12-22": { "杨铭": "门/门" }
  },
  "updatedBy": "openid",
  "updatedAt": "服务器时间"
}
```

- 不同科室各存各的记录，互不影响。
- 改造前的旧记录 `_id` 是纯月份（`2026-12`），读取默认科室（`digest`）时会自动命中旧记录，保存时也写回原文档，不需要手工迁移。
- 按「日期 + 医生」存单格，保存时只更新这一格，多人同时编辑不同格子不会互相覆盖。
- 周按自然周切分，首尾会显示相邻月份的日期（灰色）；在跨月格子上保存会写入该日期所属月份的记录。

## 云函数接口

`cloudfunctions/schedule`（openid 由 `cloud.getWXContext()` 提供，不能伪造）：

成员权限：

- `{ action: "auth" }` → 返回 `{ openid, status, name, note, appliedAt, rejectReason, applyCount }`，`status` 为 `none / pending / approved / rejected`。
- `{ action: "apply", name, note }` → 提交申请，状态变 `pending`；被驳回后可重复提交（不限次数）。
- `{ action: "listPending" }` → 仅 approved 可调用，返回所有待审核申请。
- `{ action: "review", id, status, reason }` → 仅 approved 可调用，`status` 为 `approved / rejected`，只能处理仍为 `pending` 的记录。

排班数据（`getMonths` / `setCell` / `setCells` 同样要求 openid 为 approved，否则返回 `code: "FORBIDDEN"`，前端据此跳回申请页）：

- `{ action: "getMonths", dept: "digest", months: ["2026-11", "2026-12"] }` → 返回该科室这些月份的排班数据（并行读取）。
- `{ action: "setCell", dept, month, date, doctor, value }` → 单格写入，`value` 为空表示清空。
- `{ action: "setCells", dept, cells: [{ month, date, doctor, value }] }` → 批量写入（摇一摇用），同一月份合并成一次更新。

## 成员权限与初始管理员

集合 `members`，**一条记录一个成员**，`_id` 就是 openid：

```json
{ "_id": "oXXXX...", "status": "approved", "name": "管理员" }
```

- `status`：`pending` 待审核 / `approved` 通过 / `rejected` 驳回，库里没有记录表示还没申请过。
- 首次使用时，未通过的用户在申请页能看到并复制自己的 openid，发给管理员后由管理员在数据库里手动插入一条 `status: "approved"` 的记录（`_id` 填该 openid），这个人就成了初始会员，可以进入审核页给其他人审批。
- 审核页对所有 approved 成员开放，列表只展示 `pending` 记录，支持同意 / 拒绝（可填驳回原因）。

## 摇一摇随机排班

排班表筛选行右侧的「摇一摇」进入独立页面：摇动手机（加速度传感器）或点按钮，老虎机动画后生成整月方案，预览确认后一键写入。

- 可配置：月份、科室、要随机的班次（门/值/日/胃/老年/进修，各设每天几人）、范围（整月/工作日/周末）、是否只填空白格（默认开）。
- 公平算法在 `utils/schedule.js` 的 `makeShakePlan`：按天展开班次槽位，全局计数"谁排得少谁优先"+ 同层洗牌，每人次数差 ≤ 1~2，同一天同一人不会占两格；用可复现种子便于复盘。
- 写入走新接口 `setCells`。**若云端还是旧版（报"未知 action: setCells"）**，前端会自动降级成逐格调用 `setCell`，功能可用但较慢——重新部署云函数即恢复批量写入。
