// menu-planner.js —— 三餐搭配的「纯算法」模块（不依赖云开发 SDK，可本地单独跑测试）
//
// 为什么单独拆一个文件：
//   1) 云函数 index.js 只管数据库读写，算法放这里可以脱离云环境做验证
//   2) 营养参数集中一处，改比例/改规则不用在业务逻辑里翻
//
// 核心思路：
//   单道菜撑不起一餐（本食谱库单道 87~600 千卡，平均 293），
//   所以「每餐一道菜」必然导致全天总热量远低于目标。
//   改为按「组合」凑：每餐选 1~N 道，使总热量最接近该餐目标，同时三大营养素尽量贴合。

// ===== 营养学参数（按用户目标区分） =====

// 三大营养素占总热量比例。
//
// 定标依据：《中国居民膳食指南(2022)》给出的宏量营养素可接受范围（AMDR）
//   蛋白质 10%~15%（减重期可提高至 15%~20%）
//   脂肪   20%~30%
//   碳水   50%~65%
// 三个目标档都严格落在脂肪 20~30%、碳水 ≥50% 之内；蛋白质按目标上调，
// 因为减脂要保肌肉、增肌要供合成，但上调幅度控制在有循证支持的区间，不盲目追高。
//
//   减脂 P25 / F25 / C50 —— 蛋白取到指南减重建议上限再略高（循证：高蛋白减脂保瘦体重、
//                             增强饱腹感、食物热效应更高）；碳水守住 50% 下限，不做极端低碳。
//   维持 P18 / F27 / C55 —— 贴近指南一般成人区间的中位，最"像正常吃饭"的一档。
//                             2026-10 由 P15/F28/C57 上调：食材营养按「克数×成分表」重算后，
//                             菜品真实蛋白显形（一餐两道菜轻松 80g+），维持档 15% 只有 ~64g，
//                             统计上表现为「系统性超标」（采样均值偏差 34.6%）。上调到 18%
//                             仍在 AMDR 10~20% 区间内，且更贴近真实饮食结构。
//   增肌 P20 / F25 / C55 —— 蛋白够合成（实际约 2.2 g/kg，正好是 ISSN 建议上限），
//                             碳水给足 55% 供训练糖原。
//
// 注意：蛋白还会被「体重法」兜底抬高（见 PROTEIN_PER_KG），抬高所需的热量从碳水里扣，
// 所以实际碳水供能比会略低于这里的名义值 —— 这是刻意取舍：宁可碳水少一点，蛋白不能不够。
const MACRO_RATIO = {
  '减脂': { p: 0.25, f: 0.25, c: 0.50 },
  '维持': { p: 0.18, f: 0.27, c: 0.55 },
  '增肌': { p: 0.20, f: 0.25, c: 0.55 }
};

// 蛋白质下限（g / kg 体重）：减脂期有热量亏空，蛋白必须给够才不掉肌肉。
// 取值说明：
//   减脂/增肌 1.6 —— 中国 DRIs(2023) 对「减重且力量训练」给 1.2~1.6，
//                     国际运动营养学会(ISSN)对规律运动人群给 1.6~2.2，
//                     取两者交集 1.6，既够保肌肉又不至于给肾脏添负担。
//   维持 1.2     —— 中国 DRIs 成人基础推荐 1.0，日常有活动量略上调。
//   上限兜底     —— 比例法算出的蛋白若更高就取更高值（见 calcNutrition）。
const PROTEIN_PER_KG = { '减脂': 1.6, '维持': 1.2, '增肌': 1.6 };

// 蛋白质上限（g / kg 体重）：2.2，取自 ISSN 对规律运动人群的建议区间上界。
// 兜底用 —— 高热量目标的用户若纯按供能比算，蛋白可能推到 2.5~3 g/kg，
// 超出循证区间且挤占碳水，所以这里封顶。
const PROTEIN_MAX_PER_KG = 2.2;

// 安全下限：摄入热量不该低于此值（长期过低会掉代谢），男性 1500 / 女性 1200
const CAL_FLOOR = { male: 1500, female: 1200 };

// 三餐热量分配比例（经典 3:4:3）
const MEAL_RATIO = { breakfast: 0.3, lunch: 0.4, dinner: 0.3 };

// 每餐最多几道菜：早餐从简，午/晚餐可以丰盛些
const MEAL_MAX_DISHES = { breakfast: 2, lunch: 3, dinner: 3 };

// 三餐标签映射（食谱 tags 命中时优先归该餐，属软加分）
const MEAL_TAGS = {
  breakfast: ['早餐', '快捷', '快手'],
  lunch: ['下饭', '一锅出', '健身餐'],
  dinner: ['暖胃', '清淡', '低卡']
};

// 素食硬排除：含这些食材的食谱不推荐给素食用户
// 注意匹配方式是「食材名里包含关键词」，所以鱼虾要写全称或足够短的词根：
//   漏网案例 2026-10：库里有「金枪鱼(罐头)」，块里只写了三文鱼/鳕鱼/虾/龙利鱼，
//   结果素食用户会被推荐金枪鱼罐头。扩库后每加一类荤食都要回头核这条名单。
const VEGAN_BLOCK = [
  '鸡胸肉', '鸡腿', '鸡翅', '牛肉', '牛腩', '猪肉', '排骨', '培根', '火腿', '腊肠', '香肠',
  '三文鱼', '鳕鱼', '虾仁', '虾', '蟹', '龙利鱼', '鲈鱼', '金枪鱼',
  '鸡蛋', '蛋液', '咸蛋', '皮蛋',
  '牛奶', '酸奶', '奶酪', '奶油',
  '紫菜', '虾皮' // 虾皮/紫菜属海鲜副产品，素食严格排除
];

// ===== 营养目标计算 =====

// 按用户目标算「当天的热量 + 三大营养素目标（克）」
// 蛋白取「比例法 vs 体重法」的较大值：减脂期有热量亏空，按体重给才够
function calcNutrition(profile, rawTarget) {
  const p = profile || {};
  const goal = p.goal || '维持';
  const ratio = MACRO_RATIO[goal] || MACRO_RATIO['维持'];
  const gender = p.gender || 'male';
  const weight = Number(p.weight) || 60;

  // 安全下限：摄入不该低于性别对应的基础线
  const floor = CAL_FLOOR[gender] || CAL_FLOOR.male;
  const target = Math.max(Math.round(rawTarget) || 0, floor);

  // 蛋白取「供能比法 vs 体重法」的较大值，再封顶到 2.2 g/kg
  let protein = Math.max((target * ratio.p) / 4, weight * (PROTEIN_PER_KG[goal] || 1.2));
  protein = Math.min(protein, weight * PROTEIN_MAX_PER_KG);
  const fat = (target * ratio.f) / 9;
  let carb = (target - protein * 4 - fat * 9) / 4;
  // 蛋白给太多会把碳水挤成负数 → 蛋白退回供能比法，碳水兜底不为负
  if (carb < 0) {
    protein = Math.min((target * ratio.p) / 4, weight * PROTEIN_MAX_PER_KG);
    carb = Math.max(0, (target - protein * 4 - fat * 9) / 4);
  }
  return {
    target,
    protein: Math.round(protein),
    fat: Math.round(fat),
    carb: Math.round(carb)
  };
}

// 汇总一组食谱的营养
function sumNutrition(list) {
  return list.reduce(
    (acc, r) => {
      const n = (r && r.nutrition) || {};
      acc.energy += n.energy || 0;
      acc.protein += n.protein || 0;
      acc.carb += n.carb || 0;
      acc.fat += n.fat || 0;
      return acc;
    },
    { energy: 0, protein: 0, carb: 0, fat: 0 }
  );
}

// ===== 硬过滤 =====

// 是否含过敏原（食材名包含过敏原词即命中）
function recipeHasAllergy(recipe, allergies) {
  if (!allergies || !allergies.length || !recipe.ingredients) return false;
  // 用户选「无」时直接放行
  if (allergies.indexOf('无') >= 0 && allergies.length === 1) return false;
  const ingNames = recipe.ingredients.map((it) => it.name).join(',');
  for (const a of allergies) {
    if (a === '无') continue;
    if (ingNames.indexOf(a) >= 0) return true;
  }
  return false;
}

// 是否违反素食
function recipeViolatesVegan(recipe) {
  if (!recipe.ingredients) return false;
  const ingNames = recipe.ingredients.map((it) => it.name).join(',');
  for (const v of VEGAN_BLOCK) {
    if (ingNames.indexOf(v) >= 0) return true;
  }
  return false;
}

// ===== 菜品角色 + 结构分 =====

// 菜品角色：主食 / 蛋白主菜 / 蔬菜轻食 / 其他
// 只按营养特征判定（不依赖 tags 是否标得准）：
//   蛋白菜 —— 蛋白 ≥ 20g（明确的高蛋白主菜）
//   主食   —— 碳水 ≥ 30g 且比蛋白多（米饭/面/薯类/燕麦）
//   蔬菜   —— 热量 ≤ 220 且蛋白 < 15g（清汤、蒸蛋、烤菜）
function dishRole(r) {
  const n = (r && r.nutrition) || {};
  const p = n.protein || 0;
  const c = n.carb || 0;
  const cal = n.energy || 0;
  if (p >= 20) return 'protein';
  if (c >= 30 && c > p) return 'staple';
  if (cal <= 220 && p < 15) return 'veg';
  return 'other';
}

// 结构分：让搭配「像一顿饭」，而不只是数字凑得对。
// 没有这一项时，算法会给出「蔬菜汤 + 烤花菜 + 冬瓜虾仁汤」这种三碗汤的晚餐 ——
// 热量和营养素都达标，但没人会这么吃。
function comboStructure(picks, mealType) {
  const roles = picks.map(dishRole);
  const count = (x) => roles.filter((r) => r === x).length;
  const staple = count('staple');
  const protein = count('protein');
  const veg = count('veg');

  let s = 0;
  // 该有的角色：早餐尤其要有主食，正餐尤其要有蛋白菜
  if (staple >= 1) s += mealType === 'breakfast' ? 2.0 : 1.2;
  if (protein >= 1) s += mealType === 'breakfast' ? 1.0 : 1.5;
  if (veg >= 1) s += 0.8;
  // 不该出现的重复
  if (staple >= 2) s -= 2.0; // 两碗饭 / 两份薯类
  if (veg >= 2) s -= 1.5; // 两道汤、两份青菜，等于没主菜
  // 全是蔬菜、既没主食也没蛋白 → 最不像一顿饭（「三碗汤」就是这么来的），罚最重
  if (veg >= 1 && staple === 0 && protein === 0) s -= 4;
  // 一道菜凑一餐且不是正经主菜 → 也偏单薄
  if (picks.length === 1 && staple === 0 && protein === 0) s -= 1.5;
  return s;
}

// ===== 打分 + 组合选菜 =====

// 单道菜的「软加分」：食材偏好 / 饮食偏好 / 餐次标签 / 热门
function scoreRecipe(recipe, foodPreference, dietPreference, mealType) {
  let score = 0;
  const ingNames = recipe.ingredients ? recipe.ingredients.map((it) => it.name) : [];
  const tags = recipe.tags || [];

  if (foodPreference && foodPreference.length) {
    for (const fp of foodPreference) {
      if (ingNames.indexOf(fp) >= 0) score += 1;
    }
  }
  if (dietPreference && dietPreference.length) {
    for (const dp of dietPreference) {
      if (tags.indexOf(dp) >= 0) score += 1;
    }
  }
  const mealTags = MEAL_TAGS[mealType] || [];
  for (const mt of mealTags) {
    if (tags.indexOf(mt) >= 0) score += 0.5;
  }
  if (recipe.hot) score += 0.2;
  return score;
}

// 组合打分：热量贴合权重最高（3），蛋白次之（2），碳水/脂肪各 1。
// 注意不把偏差分截断到 0 —— 允许负分，才能区分「超支」和「不足」，两者都要惩罚。
function comboScore(sum, mealCal, mealMacro) {
  const calFit = 1 - Math.abs(sum.energy - mealCal) / Math.max(mealCal, 1);
  return calFit * 3 + macroScore(sum, mealMacro);
}

// 只看三大营养素的贴合度（不含热量）：蛋白权重 2，碳水/脂肪各 1
//
// 注意：这里刻意保持「对称」。2026-10 试过给蛋白超标加 1.3 倍非对称惩罚，
// 采样均值几乎没动（蛋白偏差 51.6% → 52.0%），已回退。
// 教训：偏差大 ≠ 打分函数不够狠。扩库到 100 道后蛋白偏差升高，根因是**候选池里
// 没有「高热量 + 低蛋白」的主食**，算法在热量窗口内只能用蛋白菜凑热量。
// 这种结构性缺口只能靠补菜品解决，改惩罚系数治不了。
function macroScore(sum, mealMacro) {
  const pFit = 1 - Math.abs(sum.protein - mealMacro.protein) / Math.max(mealMacro.protein, 1);
  const cFit = 1 - Math.abs(sum.carb - mealMacro.carb) / Math.max(mealMacro.carb, 1);
  const fFit = 1 - Math.abs(sum.fat - mealMacro.fat) / Math.max(mealMacro.fat, 1);
  return pFit * 2 + cFit + fFit;
}

// 总热量是否落在 [target*(1-lo), target*(1+hi)] 窗口内（下限比上限更严格，见下方 pickMealCombo）
function sumWithin(energy, target, lo, hi) {
  return energy >= target * (1 - lo) && energy <= target * (1 + hi);
}

// 每餐道数上限：目标热量偏高时放宽一格（3 道封顶凑不出 3000+ 千卡的一天）
function maxDishesFor(mealType, dailyTarget) {
  const base = MEAL_MAX_DISHES[mealType] || 3;
  return dailyTarget >= 2600 ? Math.min(4, base + 1) : base;
}

// ===== 候选池：按菜品角色分层配额 =====
//
// 为什么不直接「按 base 分排序取前 15」：
//   实测（2026-10-20，100 道库）候选池被这么截出来的结果极不均衡 ——
//     午餐 15 道**全是蛋白菜**（主食 0 道、蔬菜 0 道）
//     晚餐 10 道是蔬菜汤
//   原因：base 分被「偏好命中 + 餐次标签」主导，午餐标签是「下饭/一锅出/健身餐」，
//   恰好全落在含肉的菜上，于是主食一道都挤不进来，算法只能在 15 道蛋白菜里凑热量。
//   **蛋白偏差 53% 的直接原因就是这个，不是打分函数不够狠。**
//   分层配额后主食/蛋白/蔬菜各有固定名额，组合枚举才真正有得选。
const POOL_SIZE = 24;

// 每餐候选池里各角色的名额（合计 = POOL_SIZE）。
// 主食和蛋白给足：一餐的骨架就是「主食 + 蛋白菜 + 蔬菜」，缺哪一类都凑不出正经搭配。
const ROLE_QUOTA = { staple: 8, protein: 8, veg: 7, other: 1 };

// 按角色分层抽取候选池，返回 [{ r, base }]
function buildCandidatePool(scored, quota, size) {
  const roles = Object.keys(quota);

  // 先按角色分桶。桶内排序 = 偏好分 + 随机扰动：
  // 偏好分保证「用户爱吃的、对餐次的」仍在桶内靠前；随机扰动保证「重新生成」能换菜，
  // 而不是每次都甩出同一批（扰动 0.8 小于一次偏好命中的 1 分，不会盖过用户偏好）。
  const buckets = {};
  roles.forEach((r) => (buckets[r] = []));
  scored.forEach((s) => {
    const role = dishRole(s.r);
    (buckets[role] || buckets.other).push(s);
  });
  roles.forEach((r) => {
    buckets[r] = buckets[r]
      .map((x) => ({ x, key: x.base + Math.random() * 0.8 }))
      .sort((a, b) => b.key - a.key)
      .map((o) => o.x);
  });

  const picked = [];
  const idx = {};
  roles.forEach((r) => (idx[r] = 0));

  // 第一轮：各角色按配额取
  roles.forEach((r) => {
    const take = Math.min(quota[r], buckets[r].length);
    for (let i = 0; i < take; i++) picked.push(buckets[r][idx[r]++]);
  });
  // 第二轮：某角色不够时（库小 / 被素食或过敏过滤掉），
  // 在还有存货的角色之间轮询补齐，尽量维持角色均衡，别让空缺被蛋白菜独吞
  while (picked.length < size) {
    let moved = false;
    for (const r of roles) {
      if (picked.length >= size) break;
      if (idx[r] < buckets[r].length) {
        picked.push(buckets[r][idx[r]++]);
        moved = true;
      }
    }
    if (!moved) break; // 全库都取完了
  }
  return picked;
}

// 枚举某一餐所有可能的 1~N 道菜组合（N 由 maxDishesFor 决定）
function enumerateCombos(ranked, maxDishes) {
  const out = [];
  const n = ranked.length;
  for (let i = 0; i < n; i++) out.push([ranked[i]]);
  if (maxDishes >= 2) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) out.push([ranked[i], ranked[j]]);
    }
  }
  if (maxDishes >= 3) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let k = j + 1; k < n; k++) out.push([ranked[i], ranked[j], ranked[k]]);
      }
    }
  }
  if (maxDishes >= 4) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let k = j + 1; k < n; k++) {
          for (let l = k + 1; l < n; l++) out.push([ranked[i], ranked[j], ranked[k], ranked[l]]);
        }
      }
    }
  }
  return out;
}

// 为某一餐选「1~N 道菜的组合」
//
// 两级筛选（这是关键，别合并成一步打分）：
//   第一级 —— 硬性卡热量窗口：只保留总热量落在 [85%, 115%] 该餐目标的组合
//   第二级 —— 在达标组合里，按「结构像不像一顿饭 + 营养素贴合 + 用户偏好」挑最好的
//
// 为什么必须分两级：早期版本把它们加成一个总分，结果结构分（权重 1.5）直接压过热量分，
// 出现过全天只有目标 84% 和 114% 的搭配 —— 数字好看，但热量根本没吃够。
// 热量是硬指标，必须当门槛；结构和营养是在达标前提下的优化项。
function pickMealCombo(candidates, mealCal, mealMacro, mealType, foodPreference, dietPreference, excludeIds, dailyTarget) {
  const excl = excludeIds || [];
  const pool = candidates.filter((r) => excl.indexOf(r._id) < 0); // 全天不重复
  if (!pool.length) return [];

  // 先取 15 道候选再枚举：C(15,3)=455 / C(15,4)=1365，够快且不会漏掉好菜。
  // 注意不是简单取分数前 15 —— 那会让池子被单一角色占满（详见 buildCandidatePool 注释），
  // 这里按「主食 / 蛋白 / 蔬菜」分层配额抽取。
  const scored = pool.map((r) => ({ r, base: scoreRecipe(r, foodPreference, dietPreference, mealType) }));
  const ranked = buildCandidatePool(scored, ROLE_QUOTA, POOL_SIZE);

  // 没传 dailyTarget 时按餐次比例反推（保证调用方漏传也能正常工作）
  const dayCal = dailyTarget || mealCal / (MEAL_RATIO[mealType] || 0.33);
  const maxDishes = maxDishesFor(mealType, dayCal);
  const combos = enumerateCombos(ranked, maxDishes);
  if (!combos.length) return [];

  const evaluated = combos.map((picks) => {
    const dishes = picks.map((x) => x.r);
    const sum = sumNutrition(dishes);
    return {
      items: dishes,
      sum,
      // 相对该餐目标的热量偏差（0.1 = 差 10%），用于第一级门槛
      calDev: Math.abs(sum.energy - mealCal) / Math.max(mealCal, 1),
      // 第二级打分：结构 + 营养贴合 + 偏好（不含热量，热量已由门槛保证）
      // 权重由 tools/plan/sweep-weights.js 三维网格扫描得出（250 次采样 × 5 个用户画像）。
      // 定稿 结构 1.2 / 营养 5.0 / 偏好 0.4，扫描结论如下：
      //   营养 5.0 —— 2.4→5.0 蛋白偏差 19%~22% 降到 17%、脂肪 17.4% 降到 16%；再往上收益已平，
      //                且营养权重越高越会稀释偏好命中（4.87→4.79 份/天），故停在这里不再追高。
      //   结构 1.2 —— 0.8~1.6 区间对「结构不合格率」几乎不敏感（都是 0.38 次/天），
      //                说明真正起作用的是 comboStructure 内部的惩罚幅度而非权重，取中间值对未见过的食谱库更鲁棒。
      //   偏好 0.4 —— 不能跟着营养一起加！提到 1.2 会把蛋白偏差推到 19%~22%，
      //                而偏好命中只从 5.0 涨到 5.4 份/天，得不偿失。
      // 热量不在这里参与打分：它已由上面第一级门槛保证，重复计入反而会互相打架。
      quality:
        comboStructure(dishes, mealType) * 1.2 +
        macroScore(sum, mealMacro) * 5.0 +
        picks.reduce((s, x) => s + x.base, 0) * 0.4
    };
  });

  // 第一级：热量窗口由紧到松逐级放宽，宁可放宽也不要选出差很远的组合。
  // 窗口刻意做成不对称（上限比下限宽）：吃不够比吃多一点更糟 ——
  // 长期低于目标会掉代谢，而本 App 的目标本身已含减脂亏空系数，略超一点不影响减脂效果。
  const windows = [
    { lo: 0.1, hi: 0.18 },
    { lo: 0.2, hi: 0.28 },
    { lo: 0.3, hi: 0.4 }
  ];
  let qualified = [];
  for (const w of windows) {
    qualified = evaluated.filter((c) => sumWithin(c.sum.energy, mealCal, w.lo, w.hi));
    if (qualified.length) break;
  }
  // 极端情况（食谱库被过敏/素食过滤得只剩几道，一个达标组合都没有）→ 退回最接近的组合。
  // 同样按「不足更糟」加权：低于目标按 1.5 倍偏差计惩罚
  if (!qualified.length) {
    const penalty = (c) => (c.sum.energy < mealCal ? c.calDev * 1.5 : c.calDev);
    evaluated.sort((a, b) => penalty(a) - penalty(b));
    qualified = evaluated.slice(0, Math.max(1, Math.ceil(evaluated.length * 0.1)));
  }

  // 第二级：在达标组合里按质量分排序，从前 5 名随机挑 —— 保证「重新生成」每次不同
  qualified.sort((a, b) => b.quality - a.quality);
  const topN = Math.min(5, qualified.length);
  return qualified[Math.floor(Math.random() * topN)].items;
}

module.exports = {
  MACRO_RATIO,
  PROTEIN_PER_KG,
  PROTEIN_MAX_PER_KG,
  CAL_FLOOR,
  MEAL_RATIO,
  MEAL_MAX_DISHES,
  MEAL_TAGS,
  calcNutrition,
  sumNutrition,
  recipeHasAllergy,
  recipeViolatesVegan,
  scoreRecipe,
  comboScore,
  macroScore,
  maxDishesFor,
  dishRole,
  comboStructure,
  pickMealCombo
};
