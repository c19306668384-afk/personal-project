// 核对：菜品声明的 nutrition 与「食材克数 × 食材库每100g成分」反算值差多少
// 用法：node tools/plan/audit-recipe-nutrition.js
const path = require('path');
const fs = require('fs');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    .map((l) => JSON.parse(l.replace(/,\s*$/, '')));
}

const base = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed');
const recipes = readJsonLines(path.join(base, 'recipes.json'));
const ings = readJsonLines(path.join(base, 'ingredients.json'));

const byName = {};
ings.forEach((i) => { byName[i.name] = i; (i.aliases || []).forEach((a) => { byName[a] = i; }); });

// 单位换算成克（ml 按密度近似，个按常见单重）
const DENSITY = { '橄榄油': 0.92, '香油': 0.92, '生抽': 1.2, '蒸鱼豉油': 1.2, '蚝油': 1.3, '料酒': 1.0, '牛奶': 1.03 };
const PIECE_G = { '鸡蛋': 50, '全麦饼': 40, '柠檬': 80 };

function toGram(ing) {
  const u = (ing.unit || 'g').trim();
  if (u === 'g') return ing.amount;
  if (u === 'ml') return ing.amount * (DENSITY[ing.name] || 1.0);
  if (u === '个' || u === '张') return ing.amount * (PIECE_G[ing.name] || 0);
  return ing.amount;
}

const rows = [];
recipes.forEach((r) => {
  const calc = { energy: 0, protein: 0, carb: 0, fat: 0 };
  let matched = 0, total = 0, unknown = [];
  (r.ingredients || []).forEach((ing) => {
    total++;
    const ref = byName[ing.name];
    if (!ref) { unknown.push(ing.name); return; }
    matched++;
    const g = toGram(ing) / 100;
    calc.energy += (ref.nutrition.energy || 0) * g;
    calc.protein += (ref.nutrition.protein || 0) * g;
    calc.carb += (ref.nutrition.carb || 0) * g;
    calc.fat += (ref.nutrition.fat || 0) * g;
  });
  const d = r.nutrition || {};
  rows.push({
    id: r._id, name: r.name,
    declaredCal: d.energy, calcCal: Math.round(calc.energy),
    diffCal: Math.round(calc.energy) - (d.energy || 0),
    declaredP: d.protein, calcP: Math.round(calc.protein),
    matchRate: `${matched}/${total}`,
    unknown: unknown.join('、')
  });
});

const pct = (a, b) => (b ? ((a - b) / b * 100) : 0);
const withCalc = rows.filter((r) => r.calcCal > 0);
const avgDiff = withCalc.reduce((s, r) => s + Math.abs(pct(r.calcCal, r.declaredCal)), 0) / withCalc.length;

console.log(`共 ${rows.length} 道菜，${withCalc.length} 道能用食材库完整反算`);
console.log(`热量「反算 vs 声明」平均绝对偏差：${avgDiff.toFixed(1)}%\n`);

console.log('偏差最大的 10 道：');
console.log('id    菜名                  声明  反算  偏差    蛋白(声明/反算)  食材匹配');
rows.slice()
  .sort((a, b) => Math.abs(pct(b.calcCal, b.declaredCal)) - Math.abs(pct(a.calcCal, a.declaredCal)))
  .slice(0, 10)
  .forEach((r) => {
    const p = pct(r.calcCal, r.declaredCal);
    console.log(
      `${r.id.padEnd(4)} ${r.name.padEnd(16, '　')} ${String(r.declaredCal).padStart(4)} ${String(r.calcCal).padStart(5)} ` +
      `${(p > 0 ? '+' : '') + p.toFixed(0) + '%'}   ${String(r.declaredP).padStart(3)} / ${String(r.calcP).padStart(3)}      ${r.matchRate}`
    );
  });

const noMatch = rows.filter((r) => r.unknown);
console.log('\n食材库查不到的名字（未计入反算）：');
console.log([...new Set(noMatch.flatMap((r) => r.unknown.split('、').filter(Boolean)))].join(' / ') || '无');
