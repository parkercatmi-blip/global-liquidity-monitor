#!/usr/bin/env node
/**
 * AI-powered maintenance runner for GitHub Actions.
 * Uses the official Gemini REST API (with Google Search grounding) to update
 * index.html using data/latest-snapshot.json, then runs scripts/verify_liquidity.js.
 * Automatically rolls back index.html if verification fails.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');
const SNAPSHOT_PATH = path.join(ROOT, 'data', 'latest-snapshot.json');
const VERIFY_SCRIPT = path.join(ROOT, 'scripts', 'verify_liquidity.js');

const args = process.argv.slice(2);
const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : 'daily';
const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || 'gemini-2.5-pro';

if (!apiKey) {
  console.log('[ai_maintain] GEMINI_API_KEY is not configured. Skipping AI narrative update (deterministic snapshot remains saved).');
  process.exit(0);
}

const currentHtml = fs.readFileSync(HTML_PATH, 'utf8');
const snapshot = fs.existsSync(SNAPSHOT_PATH)
  ? fs.readFileSync(SNAPSHOT_PATH, 'utf8')
  : '{}';

const scopeInstructions = mode === 'weekly'
  ? `本次为【周频 + 月频全量深度维护】：
1. 结合提供的 latest-snapshot.json 与 Google Search 实时检索，全面更新：
   - 第一篇：宏观 KPI、Fed 净流动性瀑布图(Fed总资产/TGA/ON RRP/银行准备金)、G4 央行利率与通胀/GDP 分化图、核心悖论框与四大矛盾；
   - 第二篇：大企业发债(SIFMA YTD/AI占比)与固收票息阶梯(IG/HY收益率与OAS)、跨资产桑基图(必须严格保持每个中间枢纽流入===流出且各列总流守恒)、ASSETS 11大资产的短期与YTD动能及实测资金流、逐季演进(quarters)；
   - 第三篇：缩圈雷达默认收紧度与节点说明、四象限散点坐标、10x10 相关性矩阵(必须严格对称)；
   - 第四篇：期权微观基准、三大宏观情景推演(SCENARIOS须覆盖全部11个资产ID)、哑铃配置框架、五大承压资产右侧反转确认三线表及每日Checklist；
   - 第五篇：11份分赛道深度研报与数据口径声明日期。`
  : `本次为【工作日日频快速维护】：
1. 结合提供的 latest-snapshot.json 与 Google Search 实时检索，精准更新日频字段：
   - 顶部数据基准时间与 KPI 栏日频锚点(10Y美债/DXY/USD·JPY/BTC ETF日流)；
   - ASSETS 中黄金、白银、原油、铜、比特币、半导体等最新价格与日频资金流注记；
   - OPT_PRESETS 基准情景与期权滑块默认值(VIX现货、期限斜率)；
   - CHECKLIST_ITEMS 中当日触发状态。
2. 保持其余周/月频深度结构稳定，不做无谓改动。`;

const prompt = `你是负责维护《全球跨资产资金流动性深度研究》单文件 HTML 研报（index.html）的首席宏观量化工程师。

${scopeInstructions}

硬性工程与排版规范（违反会导致校验回滚）：
- 必须保留纯黑字体（--ink: #000000）与纯白表格单元格底色（table.data-table tbody td { background: #FFFFFF; }）；
- 严禁引入任何外部 JS/CSS CDN 依赖，保持 100% 离线单文件可用；
- 严禁删除任何现有 DOM id 或导航锚点；
- 桑基图每个中间枢纽流入之和必须严格等于流出之和；
- CORR_STRESS 与 CORR_NORMAL 两个 10x10 矩阵必须严格对称；
- SCENARIOS 的每个情景必须包含 ASSETS 中全部 11 个资产 ID。

请仅返回更新后的完整 JSON 数组，格式为严格的替换补丁数组（避免整文件截断）：
[
  { "target": "原文件中唯一存在的精确字符串", "replacement": "替换后的新字符串" }
]
不要输出 Markdown 代码围栏以外的多余文字。

=== 最新抓取数据快照 (data/latest-snapshot.json) ===
${snapshot}

=== 当前 index.html 原文 ===
${currentHtml}`;

async function run() {
  console.log(`[ai_maintain] Calling Gemini (${model}) with Google Search grounding for "${mode}" maintenance...`);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.2 }
    })
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${body.slice(0, 400)}`);
  }

  const data = await res.json();
  const rawText = (data?.candidates?.[0]?.content?.parts || [])
    .map(p => p.text || '')
    .join('\n')
    .trim();

  const jsonMatch = rawText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error('Model response did not contain a valid JSON patch array.');
  }

  const patches = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(patches) || patches.length === 0) {
    console.log('[ai_maintain] No patches returned; index.html left unchanged.');
    return;
  }

  let nextHtml = currentHtml;
  let applied = 0;
  for (const p of patches) {
    if (!p?.target || typeof p.replacement !== 'string') continue;
    if (nextHtml.includes(p.target)) {
      nextHtml = nextHtml.replace(p.target, p.replacement);
      applied++;
    } else {
      console.warn('[ai_maintain] Skipped unmatched patch target:', p.target.slice(0, 80));
    }
  }

  if (applied === 0) {
    console.log('[ai_maintain] 0 patches matched; keeping existing index.html.');
    return;
  }

  fs.writeFileSync(HTML_PATH, nextHtml, 'utf8');
  console.log(`[ai_maintain] Applied ${applied}/${patches.length} patches. Running verifier...`);

  try {
    const out = execFileSync(process.execPath, [VERIFY_SCRIPT], { encoding: 'utf8' });
    console.log('[ai_maintain]', out.trim());
  } catch (verifyErr) {
    console.error('[ai_maintain] Verification FAILED! Rolling back index.html...', verifyErr.message);
    fs.writeFileSync(HTML_PATH, currentHtml, 'utf8');
    process.exit(1);
  }
}

run().catch(err => {
  console.error('[ai_maintain] Error:', err);
  process.exit(1);
});
