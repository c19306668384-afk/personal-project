// tools/plan/measure-deviation.js
// 用「当前定稿权重」跑大样本采样，输出四类偏差均值 —— 判断算法好坏只看这个，不看单次抽样
//
// 用法：node tools/plan/measure-deviation.js [采样次数]
//   例：node tools/plan/measure-deviation.js 250
//
// 为什么单独有这个脚本：sweep-weights.js 是网格扫描（48 套权重），只为挑权重；
// 权重定稿后要评估「现在这套到底有多准」，不该再跑一遍全网格，直接调真实 pickMealCombo 即可。
//
// 口径：偏差 = |实际 − 目标| / 目标，5 个代表性画像各采样 N 次后取均值

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../lightdine-miniprogram');
const planner = require(path.join(ROOT, 'cloudfunctions/plan/menu-planner.js'));
const { calcNutrition, sumNutrition, pickMealCombo } = planner;

const RATIO = { breakfast: 0.3, lunch: 0.4, dinner: 0.3 };

function loadRecipes() {
  const p = path.join(ROOT, 'cloudfunctions/seed/recipes.json');
  return fs.readFileSync(p, 'utf-8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

const FOOD_PREF = ['鸡胸肉', '鸡蛋'];
const DIET_PREF = ['高蛋白'];

function generate(profile, recipes) {
  const nutri = calcNutrition(profile, profile.target);
  const excludeIds = [];
  let allDishes = [];
  let badMeal = 0;
  ['breakfast', 'lunch', 'dinner'].forEach((type) => {
    const r = RATIO[type];
    const picks = pickMealCombo(
      recipes,
      Math.round(nutri.target * r),
      { protein: nutri.protein * r, carb: nutri.carb * r, fat: nutri.fat * r },
      type, FOOD_PREF, DIET_PREF, excludeIds, nutri.target
    );
    picks.forEach((p) => excludeIds.push(p._id));
    allDishes = allDishes.concat(picks);
    const roles = picks.map(planner.dishRole);
    const bad = type === 'breakfast' ? !roles.includes('staple') : !roles.includes('protein');
    if (bad) badMeal++;
  });
  const total = sumNutrition(allDishes);
  // 偏好命中：一天里「含用户偏好食材 或 带用户偏好标签」的菜有几道。
  // 这个指标和偏差是一对矛盾 —— 候选池越大、随机性越强，搭配越贴合，
  // 但用户偏好的菜被挤掉的概率也越高，所以每次改候选池都要一起看。
  const prefHit = allDishes.filter((d) => {
    const names = (d.ingredients || []).map((i) => i.name).join(',');
    const tags = d.tags || [];
    return FOOD_PREF.some((f) => names.indexOf(f) >= 0) || DIET_PREF.some((t) => tags.indexOf(t) >= 0);
  }).length;
  // 主食覆盖：一天里有几道主食（主食是「一餐像不像饭」的骨架）
  const stapleHit = allDishes.filter((d) => planner.dishRole(d) === 'staple').length;
  return { nutri, total, badMeal, dishCount: allDishes.length, uniqueDish: new Set(allDishes.map((d) => d._id)).size, prefHit, stapleHit };
}

function calcTarget(gender, weight, height, age, activityIdx, goalIdx) {
  const ACT = [1.2, 1.375, 1.55, 1.725];
  const GOAL = [0.8, 1.0, 1.15];
  const bmr = gender === 'male' ? 10 * weight + 6.25 * height - 5 * age + 5 : 10 * weight + 6.25 * height - 5 * age - 161;
  return Math.round(bmr * ACT[activityIdx] * GOAL[goalIdx]);
}

const recipes = loadRecipes();
const cases = [
  { name: '女·减脂 55kg', p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 0, g: 0, goal: '减脂' },
  { name: '女·维持 55kg', p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 1, g: 1, goal: '维持' },
  { name: '男·减脂 80kg', p: { gender: 'male', weight: 80, height: 175, age: 30 }, act: 2, g: 0, goal: '减脂' },
  { name: '男·增肌 70kg', p: { gender: 'male', weight: 70, height: 178, age: 24 }, act: 2, g: 2, goal: '增肌' },
  { name: '女·边界 45kg', p: { gender: 'female', weight: 45, height: 155, age: 25 }, act: 0, g: 0, goal: '减脂' }
].map((c) => ({ ...c, target: calcTarget(c.p.gender, c.p.weight, c.p.height, c.p.age, c.act, c.g) }))
  .map((c) => ({ name: c.name, profile: { ...c.p, goal: c.goal, target: c.target } }));

const SAMPLES = Number(process.argv[2]) || 250;

console.log(`食谱库 ${recipes.length} 道 ｜ ${cases.length} 个画像 × ${SAMPLES} 次采样 = ${cases.length * SAMPLES} 组\n`);

let E = 0, P = 0, C = 0, F = 0, bad = 0, dishes = 0, uni = 0, cnt = 0, pref = 0, staple = 0;
const perCase = [];

for (const c of cases) {
  let ce = 0, cp = 0, cc = 0, cf = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const r = generate(c.profile, recipes);
    const e = Math.abs(r.total.energy - r.nutri.target) / r.nutri.target;
    const p = Math.abs(r.total.protein - r.nutri.protein) / r.nutri.protein;
    const ca = Math.abs(r.total.carb - r.nutri.carb) / r.nutri.carb;
    const f = Math.abs(r.total.fat - r.nutri.fat) / r.nutri.fat;
    ce += e; cp += p; cc += ca; cf += f;
    E += e; P += p; C += ca; F += f;
    bad += r.badMeal; dishes += r.dishCount; uni += r.uniqueDish;
    pref += r.prefHit; staple += r.stapleHit; cnt++;
  }
  perCase.push({ name: c.name, e: ce / SAMPLES, p: cp / SAMPLES, c: cc / SAMPLES, f: cf / SAMPLES });
}

console.log('各画像偏差均值：');
perCase.forEach((x) => {
  console.log(`  ${x.name.padEnd(12)} 热量 ${(x.e * 100).toFixed(1)}% ｜ 蛋白 ${(x.p * 100).toFixed(1)}% ｜ 碳水 ${(x.c * 100).toFixed(1)}% ｜ 脂肪 ${(x.f * 100).toFixed(1)}%`);
});

console.log('\n=== 总均值（写文档用这个） ===');
console.log(`热量 ${(E / cnt * 100).toFixed(1)}% ｜ 蛋白 ${(P / cnt * 100).toFixed(1)}% ｜ 碳水 ${(C / cnt * 100).toFixed(1)}% ｜ 脂肪 ${(F / cnt * 100).toFixed(1)}%`);
console.log(`结构不合格餐次 ${(bad / cnt).toFixed(2)} 次/天 ｜ 平均 ${(dishes / cnt).toFixed(2)} 道菜/天（重复菜 ${(uni / cnt).toFixed(2)} 道）`);
console.log(`偏好命中 ${(pref / cnt).toFixed(2)} 道/天 ｜ 其中主食 ${(staple / cnt).toFixed(2)} 道/天`);
