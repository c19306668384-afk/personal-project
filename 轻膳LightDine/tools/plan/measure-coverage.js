// tools/plan/measure-coverage.js —— 统计「每道菜被选中的频率」，看题库有没有偏科
//
// 用法：node tools/plan/measure-coverage.js [采样次数]
//
// 为什么要有这个脚本：
//   偏差均值只看得到「总分」，看不出题库里哪些菜从没被用过。
//   补完主食菜之后，必须确认新菜真的进了搭配，而不是躺在库里当摆设。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../lightdine-miniprogram');
const planner = require(path.join(ROOT, 'cloudfunctions/plan/menu-planner.js'));
const { calcNutrition, pickMealCombo } = planner;

const RATIO = { breakfast: 0.3, lunch: 0.4, dinner: 0.3 };
const FOOD_PREF = ['鸡胸肉', '鸡蛋'];
const DIET_PREF = ['高蛋白'];

const recipes = fs
  .readFileSync(path.join(ROOT, 'cloudfunctions/seed/recipes.json'), 'utf-8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

function calcTarget(gender, weight, height, age, activityIdx, goalIdx) {
  const ACT = [1.2, 1.375, 1.55, 1.725];
  const GOAL = [0.8, 1.0, 1.15];
  const bmr = gender === 'male' ? 10 * weight + 6.25 * height - 5 * age + 5 : 10 * weight + 6.25 * height - 5 * age - 161;
  return Math.round(bmr * ACT[activityIdx] * GOAL[goalIdx]);
}

const cases = [
  { gender: 'female', weight: 55, height: 160, age: 28, act: 0, g: 0, goal: '减脂' },
  { gender: 'female', weight: 55, height: 160, age: 28, act: 1, g: 1, goal: '维持' },
  { gender: 'male', weight: 80, height: 175, age: 30, act: 2, g: 0, goal: '减脂' },
  { gender: 'male', weight: 70, height: 178, age: 24, act: 2, g: 2, goal: '增肌' },
  { gender: 'female', weight: 45, height: 155, age: 25, act: 0, g: 0, goal: '减脂' }
].map((c) => ({ ...c, target: calcTarget(c.gender, c.weight, c.height, c.age, c.act, c.g) }));

const SAMPLES = Number(process.argv[2]) || 250;
const hit = {};
const roleHit = {};
recipes.forEach((r) => (hit[r._id] = 0));

for (const c of cases) {
  const nutri = calcNutrition(c, c.target);
  for (let s = 0; s < SAMPLES; s++) {
    const excludeIds = [];
    ['breakfast', 'lunch', 'dinner'].forEach((type) => {
      const r = RATIO[type];
      const picks = pickMealCombo(
        recipes,
        Math.round(nutri.target * r),
        { protein: nutri.protein * r, carb: nutri.carb * r, fat: nutri.fat * r },
        type, FOOD_PREF, DIET_PREF, excludeIds, nutri.target
      );
      picks.forEach((p) => {
        excludeIds.push(p._id);
        hit[p._id] = (hit[p._id] || 0) + 1;
        roleHit[planner.dishRole(p)] = (roleHit[planner.dishRole(p)] || 0) + 1;
      });
    });
  }
}

const totalPicks = Object.values(hit).reduce((a, b) => a + b, 0);
console.log(`题库 ${recipes.length} 道 ｜ ${cases.length} 画像 × ${SAMPLES} 次 = ${cases.length * SAMPLES} 天，共选中 ${totalPicks} 道次\n`);
console.log('角色选中占比：' + JSON.stringify(roleHit));

const never = recipes.filter((r) => !hit[r._id]);
console.log(`\n从没被选中：${never.length} 道`);
if (never.length) {
  never.forEach((r) => console.log('  ' + r._id + ' ' + planner.dishRole(r) + ' ' + r.name + ' E' + r.nutrition.energy));
}

// 新增的 20 道主食菜命中情况
const newIds = recipes.filter((r) => Number(r._id.slice(1)) >= 101).map((r) => r._id);
console.log('\n=== 新补的 20 道主食菜命中次数（每天约 8 道）===');
newIds.forEach((id) => {
  const r = recipes.find((x) => x._id === id);
  console.log('  ' + id + ' ' + r.name.padEnd(12) + ' 命中 ' + String(hit[id]).padStart(5) + ' 次');
});
const newTotal = newIds.reduce((s, id) => s + hit[id], 0);
console.log(`\n新菜合计命中 ${newTotal} 道次，占全部选中 ${(newTotal / totalPicks * 100).toFixed(1)}%`);

const sorted = recipes.slice().sort((a, b) => hit[b._id] - hit[a._id]);
console.log('\n=== 最常被选中的 10 道 ===');
sorted.slice(0, 10).forEach((r) => console.log('  ' + r._id + ' ' + planner.dishRole(r).padEnd(8) + r.name.padEnd(16) + ' ' + hit[r._id] + ' 次'));
