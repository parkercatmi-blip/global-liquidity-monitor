# 全球跨资产资金流动性深度研究（云端自动维护与 Remote Agents 套件）

本仓库托管单文件交互式宏观与跨资产资金流动性研报 `index.html`，配套 **GitHub Actions 双轨定时维护 + GitHub Pages 自动发布 + Antigravity Remote Agents 协作规范**，实现本机关机后的 7×24 云端运行与手机/网页随时查阅。

---

## 一、快速部署到 GitHub（4 条命令）

在本目录（`global-liquidity-monitor`）打开终端：

```bash
git init -b main
git add .
git commit -m "feat: initial global cross-asset liquidity monitor"
git remote add origin https://github.com/<你的用户名>/<你的仓库名>.git
git push -u origin main
```

---

## 二、开启云端在线浏览（GitHub Pages）

1. 打开你的 GitHub 仓库 → **Settings → Pages**。
2. 在 **Build and deployment → Source** 中选择 **`GitHub Actions`**。
3. 推送到 `main` 分支后，`.github/workflows/deploy-pages.yml` 会自动发布，访问地址为：
   `https://<你的用户名>.github.io/<你的仓库名>/`

---

## 三、配置定时自动维护（GitHub Actions Secrets）

仓库已预置两套定时工作流（均支持在 **Actions** 页面点击 **Run workflow** 手动触发）：

| 工作流文件 | 执行时间（北京时间） | 维护内容 |
| :--- | :--- | :--- |
| `daily-liquidity-sync.yml` | 周一至周五 **12:17**（`17 4 * * 1-5` UTC，错峰避开整点排队） | 日频抓取 10Y 美债/DXY/USD·JPY/金银油铜/BTC/VIX/SOX 并刷新日频指标与 Checklist |
| `weekly-liquidity-deep.yml` | 每周六 **12:17**（`17 4 * * 6` UTC，错峰避开整点排队） | 拉取 Fed H.4.1（总资产/TGA/RRP/准备金）、IG/HY 利差与月度宏观/大企业发债数据，全量深度刷新五篇研报 |

前往仓库 **Settings → Secrets and variables → Actions → New repository secret**，按需添加：

1. **`GEMINI_API_KEY`**（推荐，解锁 AI 联网检索 + 研报文本/桑基图/情景全自动维护）：填写你的 Gemini API Key（可在 Variables 中可选设置 `GEMINI_MODEL`，默认 `gemini-2.5-pro`）。
2. **`FRED_API_KEY`**（可选，免费申请于 [fred.stlouisfed.org](https://fred.stlouisfed.org/docs/api/api_key.html)）：用于周六精准拉取美联储资产负债表（WALCL）、TGA、ON RRP、银行准备金与 IG/HY OAS 官方一手数据。
   * *说明*：即便暂不配置以上两个 Key，定时任务仍会正常运行并自动保存 `data/latest-snapshot.json` 最新行情快照且通过完整性校验，不会报错中断。

---

## 四、配合 Antigravity Remote Agents 使用

当你需要深度改版（新增资产类别、重构图表或临时加做重大议息专题）时：

1. 在 Antigravity 中新建 **Remote Agents** 项目，挂载本 GitHub 仓库。
2. 首次进入可运行 `/env-setup` 初始化环境；Remote Agent 会自动读取根目录 `AGENTS.md`，严格遵守纯黑字体、纯白三线表、桑基图守恒与 `node scripts/verify_liquidity.js` 校验红线。
3. 改完直接发起 PR 并合并至 `main`，GitHub Pages 会自动重新发布最新在线版。
