const fs = require('fs');
const path = require('path');

const targetFile = path.resolve(__dirname, '..', 'index.html');
const html = fs.readFileSync(targetFile, 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) throw new Error('No <script> tag found in index.html');

// 1. Verify inline JS syntax
new Function(m[1]);

// 2. Verify all getElementById references exist in HTML
const ids = [...m[1].matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(x => x[1]);
const missingIds = ids.filter(id => !html.includes('id="' + id + '"'));
if (missingIds.length) throw new Error('Missing DOM IDs: ' + missingIds.join(', '));

// 3. Verify all internal href="#..." anchors exist
const hrefs = [...html.matchAll(/href="#([^"]+)"/g)].map(x => x[1]);
const badHrefs = hrefs.filter(id => !html.includes('id="' + id + '"'));
if (badHrefs.length) throw new Error('Broken anchors: ' + badHrefs.join(', '));

// 4. Verify visual typography & three-line table constraints (#000000 ink & #FFFFFF table cells)
if (!html.includes('--ink: #000000')) {
  throw new Error('Visual constraint violation: --ink must remain #000000');
}
if (!html.includes('table.data-table tbody td') || !html.includes('background: #FFFFFF;')) {
  throw new Error('Visual constraint violation: data-table cells must keep #FFFFFF background');
}

// 5. Extract and verify structured datasets (ASSETS, SCENARIOS, SANKEY, CORR)
const dataPart =
  m[1].slice(m[1].indexOf('const ASSETS'), m[1].indexOf('/* ====', m[1].indexOf('const ASSETS'))) + '\n' +
  m[1].slice(m[1].indexOf('const SCENARIOS'), m[1].indexOf('let activeScenario')) + '\n' +
  m[1].slice(m[1].indexOf('const SANKEY_NODES'), m[1].indexOf('let activeSankeyFilter')) + '\n' +
  m[1].slice(m[1].indexOf('const CORR_LABELS'), m[1].indexOf('let corrMode'));

const res = new Function(dataPart + '\nreturn { ASSETS, SCENARIOS, SANKEY_NODES, SANKEY_LINKS, CORR_LABELS, CORR_STRESS, CORR_NORMAL };')();

// 6. Verify Scenarios cover all ASSETS
const assetIds = res.ASSETS.map(a => a.id);
Object.entries(res.SCENARIOS).forEach(([k, sc]) => {
  assetIds.forEach(aid => {
    if (typeof sc.impacts[aid] !== 'number') throw new Error(`Scenario ${k} missing asset ${aid}`);
  });
});

// 7. Verify Sankey flow conservation
const nodeIds = new Set(res.SANKEY_NODES.map(n => n.id));
res.SANKEY_LINKS.forEach(l => {
  if (!nodeIds.has(l.source) || !nodeIds.has(l.target)) throw new Error('Bad Sankey link: ' + JSON.stringify(l));
});
res.SANKEY_NODES.filter(n => n.col === 1).forEach(n => {
  const ins = res.SANKEY_LINKS.filter(l => l.target === n.id).reduce((a, b) => a + b.value, 0);
  const outs = res.SANKEY_LINKS.filter(l => l.source === n.id).reduce((a, b) => a + b.value, 0);
  if (ins !== outs) throw new Error('Unbalanced Sankey gate ' + n.id + ': in=' + ins + ' out=' + outs);
});
const c0 = res.SANKEY_LINKS.filter(l => res.SANKEY_NODES.find(n => n.id === l.source).col === 0).reduce((a, b) => a + b.value, 0);
const c1 = res.SANKEY_LINKS.filter(l => res.SANKEY_NODES.find(n => n.id === l.source).col === 1).reduce((a, b) => a + b.value, 0);
if (c0 !== c1) throw new Error('Sankey col mismatch: ' + c0 + ' vs ' + c1);

// 8. Verify correlation matrices are symmetric
['CORR_STRESS', 'CORR_NORMAL'].forEach(name => {
  const mat = res[name];
  if (mat.length !== res.CORR_LABELS.length) throw new Error(name + ' row count mismatch');
  for (let i = 0; i < mat.length; i++) {
    if (mat[i].length !== res.CORR_LABELS.length) throw new Error(name + ' col count mismatch at row ' + i);
    for (let j = 0; j < mat.length; j++) {
      if (mat[i][j] !== mat[j][i]) throw new Error(name + ' asymmetric at ' + i + ',' + j);
    }
  }
});

console.log(
  'VERIFICATION PASSED | Assets:', res.ASSETS.length,
  '| Scenarios:', Object.keys(res.SCENARIOS).length,
  '| Sankey Flow:', c0,
  '| Matrix:', res.CORR_LABELS.length + 'x' + res.CORR_LABELS.length,
  '| DOM IDs:', ids.length,
  '| Anchors:', hrefs.length
);

const assert = require('node:assert/strict');
const fx = html.match(/<script id="snapshot-fx-script">([\s\S]*?)<\/script>/);
assert.ok(fx, 'Missing snapshot-driven FX script');
assert.match(html, /id="snapshot-fx-value">— \/ —<\/span>/, 'FX must not ship hard-coded quotes');
assert.match(html, /行情快照抓取：/);
assert.match(html, /研报正文基准：/);
const runFx = new Function('document', 'fetch', 'return ' + fx[1].trim());

async function verifyFx() {
  const nodes = { 'snapshot-fx-value': {}, 'snapshot-fx-detail': {} };
  const doc = { getElementById: id => nodes[id] };
  const snapshot = { market: {
    dxy: { price: 106.12, changePct: 0.07, asOf: '2026-12-18T10:21:54Z' },
    usdjpy: { price: 161.9, asOf: '2026-12-18T10:30:00Z' }
  } };
  await runFx(doc, async (url) => {
    assert.equal(url, './data/latest-snapshot.json');
    return { ok: true, json: async () => snapshot };
  });
  assert.equal(nodes['snapshot-fx-value'].textContent, '106.12 / 161.90');
  assert.match(nodes['snapshot-fx-detail'].textContent, /\+0\.07%.*18:21/);
  await runFx(doc, async () => ({ ok: true, json: async () => ({ market: { usdjpy: snapshot.market.usdjpy } }) }));
  assert.equal(nodes['snapshot-fx-value'].textContent, '— / 161.90');
  await runFx(doc, async () => ({ ok: false }));
  assert.equal(nodes['snapshot-fx-value'].textContent, '— / —');
  assert.match(nodes['snapshot-fx-detail'].textContent, /暂不可用/);
  console.log('VERIFICATION PASSED | Snapshot FX values, timestamps, partial and unavailable states');
}
verifyFx().catch(error => { console.error(error); process.exitCode = 1; });
