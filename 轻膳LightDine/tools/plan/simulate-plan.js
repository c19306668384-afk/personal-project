// tools/plan/simulate-plan.js
// 用真实食谱库数据离线验证「三餐搭配算法」的效果（不连云开发、不花钱）
//
// 用法：node tools/plan/simulate-plan.js
//
// 验证点：
//   1. 每餐几道菜（是否还是孤零零一道）
//   2. 全天总热量 vs 目标（是否还差一大截）
//   3. 三大营养素是否贴合目标
//   4. 三种目标（减脂/维持/增肌）下表现是否都合理

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../lightdine-miniprogram');
const planner = require(path.join(ROOT, 'cloudfunctions/plan/menu-planner.js'));
const { calcNutrition, sumNutrition, pickMealCombo, recipeHasAllergy, recipeViolatesVegan } = planner;

const RATIO = { breakfast: 0.3, lunch: 0.4, dinner: 0.3 };

// 读种子食谱（recipes.json 是逐行 JSON）
function loadRecipes() {
  const p = path.join(ROOT, 'cloudfunctions/seed/recipes.json');
  return fs
    .readFileSync(p, 'utf-8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

// 复刻云函数 generate 的选菜流程
function generate(profile, recipes, opts) {
  const o = opts || {};
  const allergies = o.allergies || [];
  const foodPreference = o.foodPreference || [];
  const dietPreference = o.dietPreference || [];
  const isVegan = dietPreference.indexOf('素食') >= 0;

  const pool = recipes.filter((r) => {
    if (recipeHasAllergy(r, allergies)) return false;
    if (isVegan && recipeViolatesVegan(r)) return false;
    return true;
  });

  const nutri = calcNutrition(profile, profile.target);
  const meals = [];
  const excludeIds = [];

  ['breakfast', 'lunch', 'dinner'].forEach((type) => {
    const r = RATIO[type];
    const picks = pickMealCombo(
      pool,
      Math.round(nutri.target * r),
      { protein: nutri.protein * r, carb: nutri.carb * r, fat: nutri.fat * r },
      type,
      foodPreference,
      dietPreference,
      excludeIds,
      nutri.target
    );
    picks.forEach((p) => excludeIds.push(p._id));
    if (!picks.length) return;
    meals.push({ type, picks, sum: sumNutrition(picks) });
  });

  const total = sumNutrition(meals.reduce((acc, m) => acc.concat(m.picks), []));
  return { nutri, meals, total, poolSize: pool.length };
}

// 按 BMR(Mifflin-St Jeor) × 活动系数 × 目标系数 算每日目标，和前端 profile-setup 一致
function calcTarget(gender, weight, height, age, activityIdx, goalIdx) {
  const ACT = [1.2, 1.375, 1.55, 1.725];
  const GOAL = [0.8, 1.0, 1.15];
  const bmr =
    gender === 'male'
      ? 10 * weight + 6.25 * height - 5 * age + 5
      : 10 * weight + 6.25 * height - 5 * age - 161;
  return Math.round(bmr * ACT[activityIdx] * GOAL[goalIdx]);
}

function fmtRow(label, got, want, unit) {
  const diff = got - want;
  const pct = want ? Math.round((got / want) * 100) : 0;
  const flag = Math.abs(diff) / Math.max(want, 1) <= 0.15 ? '✅' : '⚠️';
  return `   ${flag} ${label}：${got}${unit} / 目标 ${want}${unit}（${pct}%，差 ${diff > 0 ? '+' : ''}${diff}）`;
}

const recipes = loadRecipes();

const cases = [
  { name: '女生减脂（55kg/160cm/28岁/久坐）', p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 0, goalIdx: 0, goal: '减脂' },
  { name: '女生维持（55kg/160cm/28岁/轻量）', p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 1, goalIdx: 1, goal: '维持' },
  { name: '男生减脂（80kg/175cm/30岁/中量）', p: { gender: 'male', weight: 80, height: 175, age: 30 }, act: 2, goalIdx: 0, goal: '减脂' },
  { name: '男生增肌（70kg/178cm/24岁/中量）', p: { gender: 'male', weight: 70, height: 178, age: 24 }, act: 2, goalIdx: 2, goal: '增肌' },
  { name: '女生低目标边界（45kg/155cm/25岁/久坐减脂）', p: { gender: 'female', weight: 45, height: 155, age: 25 }, act: 0, goalIdx: 0, goal: '减脂' }
];

console.log(`食谱库：${recipes.length} 道，热量范围 ${Math.min(...recipes.map((r) => r.nutrition.energy))}~${Math.max(...recipes.map((r) => r.nutrition.energy))} 千卡\n`);

for (const c of cases) {
  const target = calcTarget(c.p.gender, c.p.weight, c.p.height, c.p.age, c.act, c.goalIdx);
  const profile = { ...c.p, goal: c.goal, target };
  const res = generate(profile, recipes, { dietPreference: [] });

  console.log(`━━━ ${c.name}`);
  console.log(`   档案目标 ${target} 千卡 → 算法采用 ${res.nutri.target} 千卡（安全下限兜底）`);
  res.meals.forEach((m) => {
    const names = m.picks.map((p) => `${p.name}(${p.nutrition.energy})`).join(' + ');
    console.log(`   ${m.type.padEnd(9)} ${m.picks.length} 道：${names} = ${m.sum.energy} 千卡`);
  });
  console.log(fmtRow('总热量', res.total.energy, res.nutri.target, ' 千卡'));
  console.log(fmtRow('蛋白质', Math.round(res.total.protein), res.nutri.protein, 'g'));
  console.log(fmtRow('碳水  ', Math.round(res.total.carb), res.nutri.carb, 'g'));
  console.log(fmtRow('脂肪  ', Math.round(res.total.fat), res.nutri.fat, 'g'));
  console.log('');
}

// 额外：同一用户连点 3 次「重新生成」，看搭配是否会有变化（随机扰动是否生效）
console.log('━━━ 重复生成是否变化（女生维持）');
const base = { gender: 'female', weight: 55, height: 160, age: 28, goal: '维持' };
const t = calcTarget('female', 55, 160, 28, 1, 1);
for (let i = 0; i < 3; i++) {
  const res = generate({ ...base, target: t }, recipes, {});
  const all = res.meals.map((m) => m.picks.map((p) => p.name).join('+')).join(' | ');
  console.log(`   第 ${i + 1} 次：${res.total.energy} 千卡 — ${all}`);
}
