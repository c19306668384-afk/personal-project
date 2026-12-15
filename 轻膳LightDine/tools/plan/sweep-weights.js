// tools/plan/sweep-weights.js
// 客观挑选「结构分 / 营养素分 / 用户偏好分」的权重：网格扫描 + 多次采样取平均偏差
//
// 用法：node tools/plan/sweep-weights.js [采样次数]
//   例：node tools/plan/sweep-weights.js 150
//
// 为什么需要它：靠肉眼看单次生成结果调权重，会陷入「这边好了那边又坏」的循环。
// 这里对每套权重跑 N 次随机生成，统计各类偏差的平均值，找出综合最优。

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../lightdine-miniprogram');
const planner = require(path.join(ROOT, 'cloudfunctions/plan/menu-planner.js'));
const { calcNutrition, sumNutrition } = planner;

const RATIO = { breakfast: 0.3, lunch: 0.4, dinner: 0.3 };

function loadRecipes() {
  const p = path.join(ROOT, 'cloudfunctions/seed/recipes.json');
  return fs
    .readFileSync(p, 'utf-8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

// 复刻 pickMealCombo，但三个权重可传入（用于网格扫描）
function pickWithWeights(candidates, mealCal, mealMacro, mealType, foodPref, dietPref, excludeIds, dailyTarget, wStruct, wMacro, wPref) {
  const pool = candidates.filter((r) => excludeIds.indexOf(r._id) < 0);
  if (!pool.length) return [];
  const ranked = pool
    .map((r) => ({ r, base: planner.scoreRecipe(r, foodPref, dietPref, mealType) }))
    .sort((a, b) => b.base - a.base)
    .slice(0, 15);

  const maxDishes = planner.maxDishesFor(mealType, dailyTarget);
  const combos = [];
  const n = ranked.length;
  for (let i = 0; i < n; i++) combos.push([ranked[i]]);
  if (maxDishes >= 2) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) combos.push([ranked[i], ranked[j]]);
  if (maxDishes >= 3) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) combos.push([ranked[i], ranked[j], ranked[k]]);
  if (maxDishes >= 4) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) for (let l = k + 1; l < n; l++) combos.push([ranked[i], ranked[j], ranked[k], ranked[l]]);

  const evaluated = combos.map((picks) => {
    const dishes = picks.map((x) => x.r);
    const sum = sumNutrition(dishes);
    return {
      items: dishes,
      sum,
      calDev: Math.abs(sum.energy - mealCal) / Math.max(mealCal, 1),
      quality:
        planner.comboStructure(dishes, mealType) * wStruct +
        planner.macroScore(sum, mealMacro) * wMacro +
        picks.reduce((s, x) => s + x.base, 0) * wPref
    };
  });

  const windows = [{ lo: 0.1, hi: 0.18 }, { lo: 0.2, hi: 0.28 }, { lo: 0.3, hi: 0.4 }];
  let qualified = [];
  for (const w of windows) {
    qualified = evaluated.filter((c) => c.sum.energy >= mealCal * (1 - w.lo) && c.sum.energy <= mealCal * (1 + w.hi));
    if (qualified.length) break;
  }
  if (!qualified.length) {
    const penalty = (c) => (c.sum.energy < mealCal ? c.calDev * 1.5 : c.calDev);
    evaluated.sort((a, b) => penalty(a) - penalty(b));
    qualified = evaluated.slice(0, Math.max(1, Math.ceil(evaluated.length * 0.1)));
  }
  qualified.sort((a, b) => b.quality - a.quality);
  const topN = Math.min(5, qualified.length);
  return qualified[Math.floor(Math.random() * topN)].items;
}

// 用户偏好：模拟真实档案里会勾的食材偏好与饮食偏好
const FOOD_PREF = ['鸡胸肉', '鸡蛋'];
const DIET_PREF = ['高蛋白'];

function generate(profile, recipes, wStruct, wMacro, wPref) {
  const nutri = calcNutrition(profile, profile.target);
  const excludeIds = [];
  let allDishes = [];
  let badMeal = 0; // 结构不合格的餐次数（早餐缺主食 / 正餐缺蛋白）
  let allVeg = 0; // 全是蔬菜的餐次（「三碗汤」类）
  let prefHit = 0; // 命中的偏好食材份数（衡量个性化有没有被稀释掉）
  ['breakfast', 'lunch', 'dinner'].forEach((type) => {
    const r = RATIO[type];
    const picks = pickWithWeights(
      recipes, Math.round(nutri.target * r),
      { protein: nutri.protein * r, carb: nutri.carb * r, fat: nutri.fat * r },
      type, FOOD_PREF, DIET_PREF, excludeIds, nutri.target, wStruct, wMacro, wPref
    );
    picks.forEach((p) => excludeIds.push(p._id));
    allDishes = allDishes.concat(picks);
    const roles = picks.map(planner.dishRole);
    // 按餐次分别定义「不合理」：早餐必须有主食；午/晚餐必须有蛋白主菜。
    // 不能一刀切要求「主食+蛋白」都在 —— 早餐 2 道菜塞不下，且不符合国人早餐习惯。
    const bad =
      type === 'breakfast' ? !roles.includes('staple') : !roles.includes('protein');
    if (bad) badMeal++;
    if (roles.length && roles.every((x) => x === 'veg')) allVeg++;
    picks.forEach((p) => {
      const names = (p.ingredients || []).map((it) => it.name);
      FOOD_PREF.forEach((fp) => {
        if (names.indexOf(fp) >= 0) prefHit++;
      });
    });
  });
  const total = sumNutrition(allDishes);
  return { nutri, total, badMeal, allVeg, prefHit };
}

function calcTarget(gender, weight, height, age, activityIdx, goalIdx) {
  const ACT = [1.2, 1.375, 1.55, 1.725];
  const GOAL = [0.8, 1.0, 1.15];
  const bmr = gender === 'male' ? 10 * weight + 6.25 * height - 5 * age + 5 : 10 * weight + 6.25 * height - 5 * age - 161;
  return Math.round(bmr * ACT[activityIdx] * GOAL[goalIdx]);
}

const recipes = loadRecipes();
const cases = [
  { p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 0, g: 0, goal: '减脂' },
  { p: { gender: 'female', weight: 55, height: 160, age: 28 }, act: 1, g: 1, goal: '维持' },
  { p: { gender: 'male', weight: 80, height: 175, age: 30 }, act: 2, g: 0, goal: '减脂' },
  { p: { gender: 'male', weight: 70, height: 178, age: 24 }, act: 2, g: 2, goal: '增肌' },
  { p: { gender: 'female', weight: 45, height: 155, age: 25 }, act: 0, g: 0, goal: '减脂' }
].map((c) => {
  const t = calcTarget(c.p.gender, c.p.weight, c.p.height, c.p.age, c.act, c.g);
  return { ...c.p, goal: c.goal, target: t };
});

// 采样次数可命令行传入：node tools/plan/sweep-weights.js 150
// 40 次时相邻权重组合的差距会和噪声同量级，判断最优前建议先跑 120+ 次复验。
const SAMPLES = Number(process.argv[2]) || 40;
// 网格要覆盖到「最优不在边界上」为止：早期只扫 1.2~2.8 / 0.8~2.0，
// 两边都撞在边界上，说明真正的最优在网格外，于是把范围向两侧扩开。
const STRUCTS = [0.4, 0.8, 1.2, 1.6];
const MACROS = [2.4, 3.2, 4.0, 5.0];
// 第三维：用户偏好（食材/饮食偏好）的权重。
// 必须一起扫 —— 营养权重拉到 4~5 时，若偏好还停在 0.4，个性化就彻底失效了
// （用户勾了「喜欢鸡胸肉」却完全感受不到差别）。所以营养给多高，偏好就得跟到多高。
const PREFS = [0.4, 1.2, 2.0];

console.log(`食谱库 ${recipes.length} 道，每种权重组合采样 ${SAMPLES} 次 × ${cases.length} 个用户画像\n`);
console.log('结构 营养 偏好 | 热量偏差 蛋白偏差 碳水偏差 脂肪偏差 | 不合格 全蔬菜 偏好命中 | 综合分');

const results = [];
for (const ws of STRUCTS) {
  for (const wm of MACROS) {
    for (const wp of PREFS) {
      let e = 0, p = 0, c = 0, f = 0, bad = 0, veg = 0, hit = 0, cnt = 0;
      for (let s = 0; s < SAMPLES; s++) {
        for (const profile of cases) {
          const r = generate(profile, recipes, ws, wm, wp);
          e += Math.abs(r.total.energy - r.nutri.target) / r.nutri.target;
          p += Math.abs(r.total.protein - r.nutri.protein) / r.nutri.protein;
          c += Math.abs(r.total.carb - r.nutri.carb) / r.nutri.carb;
          f += Math.abs(r.total.fat - r.nutri.fat) / r.nutri.fat;
          bad += r.badMeal;
          veg += r.allVeg;
          hit += r.prefHit;
          cnt++;
        }
      }
      const ea = e / cnt, pa = p / cnt, ca = c / cnt, fa = f / cnt;
      const ba = bad / cnt, va = veg / cnt, ha = hit / cnt;
      // 综合分（越大越好，故取负）：
      //   热量最重(3)，蛋白次之(2)，碳水/脂肪各 1
      //   结构不合格每次扣 0.5 —— 一顿饭没有主食/主菜是用户一眼能看出的硬伤，
      //     比 1% 的营养偏差重要得多（早期只扣 0.15，导致扫描选出结构不合格 0.5 次/天的参数）
      //   偏好命中按每次 0.08 加分，防止营养权重过高把个性化稀释掉
      const score = -(ea * 3 + pa * 2 + ca + fa + ba * 0.5 + va * 0.3) + ha * 0.08;
      results.push({ ws, wm, wp, ea, pa, ca, fa, ba, va, ha, score });
      console.log(
        ` ${ws.toFixed(1)}  ${wm.toFixed(1)}  ${wp.toFixed(1)} |  ${(ea * 100).toFixed(1)}%   ${(pa * 100).toFixed(1)}%   ${(ca * 100).toFixed(1)}%   ${(fa * 100).toFixed(1)}%  | ${ba.toFixed(2)}   ${va.toFixed(2)}   ${ha.toFixed(2)}  | ${score.toFixed(3)}`
      );
    }
  }
}

results.sort((a, b) => b.score - a.score);
const best = results[0];
console.log(`\n最优：结构 ${best.ws} / 营养 ${best.wm} / 偏好 ${best.wp}`);
console.log(`      热量偏差 ${(best.ea * 100).toFixed(1)}%｜蛋白 ${(best.pa * 100).toFixed(1)}%｜碳水 ${(best.ca * 100).toFixed(1)}%｜脂肪 ${(best.fa * 100).toFixed(1)}%`);
console.log(`      结构不合格 ${best.ba.toFixed(2)} 次/天｜全蔬菜餐 ${best.va.toFixed(2)} 次/天｜偏好命中 ${best.ha.toFixed(2)} 份/天`);
