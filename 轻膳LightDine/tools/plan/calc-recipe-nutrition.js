// 从「食材克数 × 食材库每100g成分」重算每道菜的 nutrition
//   只读报告：node tools/plan/calc-recipe-nutrition.js
//   回写种子：node tools/plan/calc-recipe-nutrition.js --write   （自动备份 recipes.json）
//
// 口径说明（很重要）：
//   - 菜谱里的克数是「下锅前的生重/可食部」，所以主食一律用生重条目（大米(生) 346 kcal），
//     不能用库里的「大米(熟) 116 kcal」，否则会系统性低估 3 倍
//   - 油按 100% 保留计入（煎/炒/烤损耗不大，蒸煮类本来用油就少）
//   - 忽略烹饪流失的水溶性维生素，只算能量与三大营养素
const path = require('path');
const fs = require('fs');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    .map((l) => JSON.parse(l.replace(/,\s*$/, '')));
}

const base = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed');
const recipeFile = path.join(base, 'recipes.json');
const recipes = readJsonLines(recipeFile);
const ings = readJsonLines(path.join(base, 'ingredients.json'));

const byName = {};
ings.forEach((i) => {
  byName[i.name] = i;
  (i.aliases || []).forEach((a) => { byName[a] = i; });
});

// 单位 → 克
const DENSITY = { // ml → g
  '橄榄油': 0.92, '香油': 0.92, '花生油': 0.92, '生抽': 1.2, '蒸鱼豉油': 1.2,
  '蚝油': 1.3, '牛奶': 1.03, '水': 1.0, '温水': 1.0, '料酒': 1.0
};
const PIECE_G = { // 个 / 张 → g 可食部
  '鸡蛋': 50, '柠檬': 60, '全麦饼': 40
};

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
  let unmatched = [];
  (r.ingredients || []).forEach((ing) => {
    const ref = byName[ing.name];
    if (!ref) { unmatched.push(ing.name); return; }
    const g = toGram(ing) / 100;
    calc.energy += (ref.nutrition.energy || 0) * g;
    calc.protein += (ref.nutrition.protein || 0) * g;
    calc.carb += (ref.nutrition.carb || 0) * g;
    calc.fat += (ref.nutrition.fat || 0) * g;
  });
  const d = r.nutrition || {};
  rows.push({
    _id: r._id, name: r.name,
    old: { energy: d.energy || 0, protein: d.protein || 0, carb: d.carb || 0, fat: d.fat || 0 },
    next: {
      energy: Math.round(calc.energy),
      protein: Math.round(calc.protein),
      carb: Math.round(calc.carb),
      fat: Math.round(calc.fat)
    },
    unmatched
  });
});

const isWrite = process.argv.includes('--write');
const ratio = (a, b) => (b ? a / b : 0);

console.log('id    菜名                  旧热量 新热量  倍数   旧蛋白 新蛋白  旧碳水 新碳水  旧脂肪 新脂肪');
rows.forEach((r) => {
  const x = ratio(r.next.energy, r.old.energy);
  console.log(
    `${r._id.padEnd(4)} ${r.name.padEnd(16, '　')} ` +
    `${String(r.old.energy).padStart(5)} ${String(r.next.energy).padStart(6)} ${x.toFixed(2).padStart(6)}  ` +
    `${String(r.old.protein).padStart(5)} ${String(r.next.protein).padStart(6)}  ` +
    `${String(r.old.carb).padStart(5)} ${String(r.next.carb).padStart(6)}  ` +
    `${String(r.old.fat).padStart(5)} ${String(r.next.fat).padStart(6)}` +
    (r.unmatched.length ? `  ⚠未匹配:${r.unmatched.join('、')}` : '')
  );
});

const oldSum = rows.reduce((s, r) => s + r.old.energy, 0);
const newSum = rows.reduce((s, r) => s + r.next.energy, 0);
const oldAvg = oldSum / rows.length;
const newAvg = newSum / rows.length;
console.log('');
console.log(`${recipes.length} 道菜平均热量：${oldAvg.toFixed(0)} → ${newAvg.toFixed(0)} 千卡（×${(newAvg / oldAvg).toFixed(2)}）`);
console.log(`热量区间：${Math.min(...rows.map(r => r.next.energy))} ~ ${Math.max(...rows.map(r => r.next.energy))} 千卡`);
console.log(`按 4/4/9 反算热量自检（新值平均误差 ${(rows.reduce((s, r) => s + Math.abs(r.next.protein * 4 + r.next.carb * 4 + r.next.fat * 9 - r.next.energy), 0) / rows.length).toFixed(0)} 千卡）`);

if (!isWrite) {
  console.log('\n（只读模式，未修改任何文件。确认无误后加 --write 回写）');
  process.exit(0);
}

// 回写：先备份，再逐行重写
const backup = recipeFile.replace(/\.json$/, '.bak.json');
fs.copyFileSync(recipeFile, backup);
const out = recipes.map((r) => {
  const row = rows.find((x) => x._id === r._id);
  return { ...r, nutrition: row.next };
}).map((r) => JSON.stringify(r)).join('\n') + '\n';
fs.writeFileSync(recipeFile, out);
console.log(`\n已回写 ${recipes.length} 道菜。原文件备份在 ${path.basename(backup)}`);
