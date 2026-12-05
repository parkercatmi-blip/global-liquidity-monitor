# Global Liquidity Monitor — Agent Operating Guide (`AGENTS.md`)

本文件为 **Antigravity Remote Agents** 及云端自动化维护流程的操作规范。当你挂载本仓库执行数据更新、图表新增或逻辑改版时，必须严格遵守以下规则。

## 1. 仓库结构

- `index.html`：单文件离线可运行的《全球跨资产资金流动性深度研究》交互式研报（含全部内联 CSS、SVG 图表引擎与原生 JS，**禁止引入外部 CDN 依赖**）。
- `data/latest-snapshot.json`：由 `scripts/sync_market_data.mjs` 抓取保存的最新行情与 FRED 宏观快照。
- `scripts/verify_liquidity.js`：强制校验脚本（校验 JS 语法、58+ DOM ID、导航锚点、视觉约束、11 类资产、3 套情景映射、桑基图流量守恒及 10×10 相关性矩阵对称性）。
- `scripts/sync_market_data.mjs`：零依赖市场与 FRED 抓取脚本。
- `scripts/ai_maintain.mjs`：GitHub Actions 使用的 AI 增量维护脚本（含失败自动回滚）。

## 2. 五篇核心架构（禁止破坏递进逻辑）

1. **第一篇 (`#part-1`)**：宏观总闸门（核心悖论框 + Fed 净流动性瀑布图 + G4 央行分化 + 四大宏观矛盾）
2. **第二篇 (`#part-2`)**：供给与资金流（大企业发债与票息阶梯 → 跨资产桑基图 → 短期 vs. YTD 净流向对比 → 逐季演进）
3. **第三篇 (`#part-3`)**：缩圈与共振（吃鸡缩圈同心圆雷达 + 水温/水量/水压 → 变现深度四象限 + 资产详情卡 → 10×10 流动性挤兑相关性热力图）
4. **第四篇 (`#part-4`)**：交易台与策略（期权微观踩踏仪表盘 → 宏观情景推演与跨模块联动 → 哑铃配置框架 + 五大资产右侧反转确认三线表 → 每日复盘 Checklist）
5. **第五篇 (`#part-5`)**：全资产底稿（十一大资产排序三线表 + 11 份分赛道深度研报 + 实测与建模口径分级声明）

## 3. 强制硬性规范

1. **视觉与排版红线**：
   - 全文文字及表格字体颜色必须保持纯黑色（`--ink: #000000`）；
   - 所有表格单元格背景底色必须保持纯白色（`table.data-table tbody td { background: #FFFFFF; }`），严禁给表头、隔行或单元格加彩色/灰色底纹；
   - 色彩仅限用于 SVG 图表数据编码与小圆点状态标识。
2. **数学与数据一致性红线**：
   - `SANKEY_NODES` 与 `SANKEY_LINKS`：每个中间传导枢纽（`col === 1`）的流入总和必须严格等于流出总和，且第 0 列与第 1 列发出总流量严格相等；
   - `CORR_STRESS` 与 `CORR_NORMAL`：必须与 `CORR_LABELS` 维度一致且严格对称（`mat[i][j] === mat[j][i]`）；
   - `SCENARIOS`：每个情景的 `impacts` 必须覆盖 `ASSETS` 中全部资产 `id`。
3. **强制提交前校验**：
   - 任何对 `index.html` 的修改完成后，**必须运行**：
     ```bash
     node scripts/verify_liquidity.js
     ```
   - 只有控制台输出 `VERIFICATION PASSED` 后，才允许提交更改或发起 PR。
