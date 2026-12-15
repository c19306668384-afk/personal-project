// tools/plan/role-stats.js —— 统计食谱库的「菜品角色」分布，用于校准 dishRole 判定阈值
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../lightdine-miniprogram');
const planner = require(path.join(ROOT, 'cloudfunctions/plan/menu-planner.js'));

const rs = fs
  .readFileSync(path.join(ROOT, 'cloudfunctions/seed/recipes.json'), 'utf-8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

const cnt = {};
rs.forEach((r) => {
  const role = planner.dishRole(r);
  cnt[role] = (cnt[role] || 0) + 1;
});
console.log('角色分布：', JSON.stringify(cnt), '\n');

rs.forEach((r) => {
  const n = r.nutrition || {};
  console.log(
    planner.dishRole(r).padEnd(8),
    String(n.energy).padStart(4) + 'kcal',
    'P' + String(n.protein).padStart(3),
    'C' + String(n.carb).padStart(3),
    'F' + String(n.fat).padStart(3),
    ' ' + r.name
  );
});
