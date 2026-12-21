const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const html = readFileSync(require("node:path").join(__dirname, "..", "hypothesis.html"), "utf8");
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.textContent = ""; this.value = ""; }
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  addEventListener(event, fn) { this.events[event] = fn; }
  get text() { return this.textContent + this.children.map(c => c.text).join(" "); }
}
const ids = Object.fromEntries([...html.matchAll(/id="([\w-]+)"/g)].map(([,id])=>[id,new Element(id)]));
const ctx = vm.createContext({ URL, document:{getElementById:id=>ids[id],createElement:tag=>new Element(tag)} });
vm.runInContext(js,ctx);
const clone = () => structuredClone(vm.runInContext("sample",ctx));
const evaluate = (modify, now = "2026-01-11T00:00:00Z") => {
  const sample = clone(); modify(sample); return ctx.getResult(sample, now).state;
};
const cases = [
  ["人民币对美元升值但 CFETS 下跌", () => {}, "counter"],
  ["同向支持", x => x.observations.CFETS.end.value = 102, "support"],
  ["CFETS 持平不算支持", x => x.observations.CFETS.end.value = 101, "counter"],
  ["人民币兑美元未升值", x => { x.observations.USDCNY.end.value = 7.3; x.observations.CFETS.end.value = 102; }, "counter"],
  ["DXY 没下跌", x => x.observations.DXY.end.value = 100, "inactive"],
  ["CFETS 缺失", x => delete x.observations.CFETS, "missing"],
  ["CFETS 错期", x => x.observations.CFETS.end.date = "2026-01-08", "missing"],
  ["CFETS 尚未发布", x => x.observations.CFETS.end.availableAt = "2026-01-12T00:00:00Z", "missing"],
  ["来源无效", x => x.observations.CFETS.end.source = "javascript:alert(1)", "missing"],
  ["事后登记", x => x.registeredAt = "2026-01-09T12:00:00Z", "invalid"],
  ["非法日期", x => x.end = "2026-02-30", "invalid"]
];
for (const [label, modify, expected] of cases) assert.equal(evaluate(modify), expected, label);
assert.equal(evaluate(() => {}, "2026-01-09T23:59:59Z"), "pending");
ids["load-example"].events.click();
assert.match(ids.results.text, /合成样例 · 反例/);
assert.doesNotMatch(ids.results.text, /报价来源/);
ids.records.value = "{no";
ids.records.events.input();
ids["review-form"].events.submit({ preventDefault(){} });
assert.match(ids.message.textContent, /无法读取 JSON/);
assert.equal(ids.results.children.length,0);
const real = clone(); delete real.observations.CFETS;
for (const series of Object.values(real.observations)) for (const quote of Object.values(series)) quote.source = "https://example.com/quotes";
ids.records.value = JSON.stringify(real);
ids.records.events.input();
ids["review-form"].events.submit({ preventDefault(){} });
assert.match(ids.results.text, /数据不足/);
assert.match(ids.results.text, /报价来源/);
const market = JSON.parse(readFileSync(require("node:path").join(__dirname, "..", "data", "hypothesis-market.json"), "utf8"));
assert.equal(ctx.getResult(market.records[0], market.updatedAt).state, "inactive");
assert.equal(ctx.getResult(market.records[0], "2026-12-21T16:00:00Z").state, "invalid");
for (const r of market.records) {
  assert.equal(ctx.getResult(r,market.updatedAt).historical,true);
  for (const obs of Object.values(r.observations)) {
    for (const p of Object.values(obs)) {
      assert.equal(new URL(p.source).protocol,"https:");
      assert.ok(p.timeBasis);
    }
  }
}
const historicNoFlag = {...market.records[0]};
delete historicNoFlag.kind;
assert.equal(ctx.getResult(historicNoFlag,market.updatedAt).state,"invalid");
vm.runInContext("readMarketPayload",ctx)(market);
assert.match(ids.results.text,/历史回放 · 条件未触发/);
assert.match(ids.results.text,/6\.70269/);
assert.match(ids.results.text,/106\.19/);
assert.throws(()=>vm.runInContext("readMarketPayload",ctx)({...market,records:[historicNoFlag]}));
console.log("PASS: 12 rule cases, 3 form flows and historical source/import checks");
