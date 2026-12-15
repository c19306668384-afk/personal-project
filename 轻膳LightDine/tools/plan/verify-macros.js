// 验证计划页「实际摄入」四个数字是怎么来的：反推是哪几道菜相加
// 用法：node tools/plan/verify-macros.js 1570 99 189 45
const path = require('path');
const fs = require('fs');

const SEED = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed/recipes.json');
const raw = fs.readFileSync(SEED, 'utf8').trim().split(/\r?\n/).filter(Boolean);
const recipes = raw.map((line) => JSON.parse(line.replace(/,\s*$/, '')));

const TARGET = {
  energy: Number(process.argv[2] || 1570),
  protein: Number(process.argv[3] || 99),
  carb: Number(process.argv[4] || 189),
  fat: Number(process.argv[5] || 45)
};

// 单份菜只取一次（生成器当天不重复上菜）
const n = recipes.length;
const picked = [];
const results = [];

function ok(acc) {
  return acc.energy === TARGET.energy && acc.protein === TARGET.protein &&
         acc.carb === TARGET.carb && acc.fat === TARGET.fat;
}

function dfs(start, acc) {
  if (results.length >= 3) return;
  if (ok(acc)) {
    results.push(picked.slice());
    return;
  }
  // 剪枝：任何一项已超标就回头
  for (const k of ['energy', 'protein', 'carb', 'fat']) {
    if (acc[k] > TARGET[k]) return;
  }
  if (picked.length >= 9) return;
  for (let i = start; i < n; i++) {
    const r = recipes[i];
    const nt = r.nutrition || {};
    picked.push(r);
    dfs(i + 1, {
      energy: acc.energy + (nt.energy || 0),
      protein: acc.protein + (nt.protein || 0),
      carb: acc.carb + (nt.carb || 0),
      fat: acc.fat + (nt.fat || 0)
    });
    picked.pop();
    if (results.length >= 3) return;
  }
}

dfs(0, { energy: 0, protein: 0, carb: 0, fat: 0 });

console.log('目标：', TARGET);
console.log('按 4/4/9 折算热量 =', TARGET.protein * 4 + TARGET.carb * 4 + TARGET.fat * 9, '千卡（与热量项的差 = 各道菜单项取整的累积误差）');
console.log('');

if (!results.length) {
  console.log('没找到完全相等的组合（正常：菜单里若有「加一道」的自选菜，或该计划是旧快照，组合可能不在 30 道菜内）');
  process.exit(0);
}

results.forEach((combo, idx) => {
  console.log(`--- 第 ${idx + 1} 组（${combo.length} 道菜）---`);
  let s = { energy: 0, protein: 0, carb: 0, fat: 0 };
  combo.forEach((r) => {
    const nt = r.nutrition;
    s.energy += nt.energy; s.protein += nt.protein; s.carb += nt.carb; s.fat += nt.fat;
    console.log(
      `  ${r._id.padEnd(4)} ${r.name.padEnd(12, '　')} ${String(nt.energy).padStart(4)} 千卡  ` +
      `蛋白${String(nt.protein).padStart(3)}g  碳水${String(nt.carb).padStart(3)}g  脂肪${String(nt.fat).padStart(3)}g`
    );
  });
  console.log(`  合计       ${s.energy} 千卡 / 蛋白 ${s.protein}g / 碳水 ${s.carb}g / 脂肪 ${s.fat}g`);
  console.log('');
});
