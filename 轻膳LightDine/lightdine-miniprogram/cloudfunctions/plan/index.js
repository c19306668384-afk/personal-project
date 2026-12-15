// 云函数入口：plan（用户每日三餐计划）
// 集合：plans（主键 = openid + date，date 形如 "2026-08-13"）
//
// action：
//   get        获取当天（或指定 date）的三餐计划
//   save       保存三餐计划（openid + date）
//   add        一道食谱加入当日某餐（追加，带 ingredients 快照）
//   generate   一键生成三餐（按目标算营养 → 每餐 1~3 道菜组合搭配）
//   weekStats  返回近7天每天的 eaten/target/checkedIn + 连续打卡天数 + 本周打卡天数
//   checkin    今日打卡（upsert plans 当天记录 checkedIn + checkinAt）
//
// 生成算法（详见 menu-planner.js）：
//   1. 拉用户 profiles：allergies / foodPreference / dietPreference / goal / weight / gender
//   2. 拉全量 recipes
//   3. 硬过滤：含过敏原食材剔除；素食偏好时剔除含肉/鱼/虾/蛋/奶的食谱
//   4. 按目标算当天热量与三大营养素目标（蛋白按体重兜底，减脂期给足）
//   5. 热量按 30/40/30 分配到早/午/晚，每餐枚举 1~3 道菜的组合，
//      选「总热量最接近该餐目标 + 三大营养素最贴合」的一组
//   6. 全天不重复：某一餐选过的菜，其他餐不再选
//
// 数据结构：meals[].recipes 是数组（一餐多道菜）；旧数据 meals[].recipe 单对象会自动兼容

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

// 纯算法（营养目标 + 组合选菜）抽到 menu-planner.js，这里只管数据库读写
const planner = require('./menu-planner');
const { calcNutrition, sumNutrition, pickMealCombo, recipeHasAllergy, recipeViolatesVegan } = planner;

const RATIO = planner.MEAL_RATIO; // 三餐热量分配比例（经典 3:4:3），定义在 menu-planner.js

// 三餐显示标签（加入计划时回填）
const MEAL_LABEL = {
  breakfast: '早餐 ☀️',
  lunch: '午餐 🌤️',
  dinner: '晚餐 🌙'
};

// 工具：当天日期字符串（YYYY-MM-DD），东八区
function todayStr(offsetDays) {
  const d = new Date();
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  // 用东八区时间，避免 UTC 偏差导致跨日
  const tzOffset = 8 * 60; // 分钟
  const local = new Date(d.getTime() + (d.getTimezoneOffset() + tzOffset) * 60000);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, '0');
  const day = String(local.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ===== 新旧数据结构兼容 =====
// 早期每餐只存「一道菜」(meal.recipe)，改成合理搭配后是「多道菜」(meal.recipes)。
// 云端还留着旧计划数据，所以读出来一律过一遍这里，保证前端拿到的永远是 recipes 数组。
function normalizeMeals(meals) {
  return (meals || []).map((m) => {
    const list = Array.isArray(m.recipes) ? m.recipes : m.recipe ? [m.recipe] : [];
    const recipes = list.filter(Boolean).map((r) => ({
      ...r,
      nutrition: r.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
      eaten: !!r.eaten
    }));
    const sum = sumNutrition(recipes);
    return {
      ...m,
      recipes,
      sumCal: Math.round(sum.energy),
      sumProtein: Math.round(sum.protein),
      // 整餐已吃 = 有菜且每道都吃完（只要有一道没吃就算没吃完）
      eaten: recipes.length > 0 && recipes.every((r) => r.eaten)
    };
  });
}

// 统计已吃热量：逐餐逐菜累加（兼容旧的单菜结构）
function sumEaten(meals) {
  return (meals || []).reduce((s, m) => {
    const list = Array.isArray(m.recipes) ? m.recipes : m.recipe ? [m.recipe] : [];
    return (
      s +
      list
        .filter((r) => r && r.eaten)
        .reduce((t, r) => t + ((r.nutrition && r.nutrition.energy) || 0), 0)
    );
  }, 0);
}

// 主入口
exports.main = async (event, context) => {
  const { action } = event;
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;

  if (!openid) return { code: -1, msg: '缺少 openid' };

  const date = event.date || todayStr();

  try {
    // —— 获取当天计划 ——
    if (action === 'get') {
      const res = await db.collection('plans').where({ _openid: openid, date }).get();
      const doc = res.data && res.data[0];
      if (!doc) return { code: 0, data: null };
      // 出参统一成 recipes 数组结构（旧数据只有 recipe，这里自动补成数组）
      return { code: 0, data: { ...doc, meals: normalizeMeals(doc.meals) } };
    }

    // —— 保存当天计划 ——
    if (action === 'save') {
      const plan = event.plan || {};
      // 每餐只存必要字段：recipes 数组 + 小计（不存整个前端 meal 对象）
      const meals = (plan.meals || []).map((m) => {
        const list = Array.isArray(m.recipes) ? m.recipes : m.recipe ? [m.recipe] : [];
        const recipes = list.filter(Boolean).map((r) => ({
          _id: r._id,
          name: r.name,
          tool: r.tool || '',
          time: r.time || 0,
          tags: r.tags || [],
          img: r.img || '',
          nutrition: r.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
          ingredients: r.ingredients || [],
          eaten: !!r.eaten
        }));
        const sum = sumNutrition(recipes);
        return {
          type: m.type,
          label: m.label || MEAL_LABEL[m.type] || m.type,
          recipes,
          targetCal: m.targetCal || 0,
          sumCal: Math.round(sum.energy),
          sumProtein: Math.round(sum.protein),
          eaten: recipes.length > 0 && recipes.every((r) => r.eaten)
        };
      });
      // 字段白名单
      const clean = {
        _openid: openid,
        date,
        meals,                            // [{ type, label, recipes:[...], targetCal, sumCal, eaten }]
        eaten: sumEaten(plan.meals),      // 已吃总热量（按每道菜的 eaten 累加，比前端传值更准）
        target: plan.target || 0,         // 当天热量目标
        nutrition: plan.nutrition || null, // 当天三大营养素目标（克）
        planCal: plan.planCal || 0,       // 搭配出来的实际总热量
        updatedAt: Date.now()
      };
      // upsert：用 openid + date 作为复合唯一键
      // 先查是否存在
      const exist = await db.collection('plans').where({ _openid: openid, date }).get();
      if (exist.data && exist.data.length) {
        const docId = exist.data[0]._id;
        await db.collection('plans').doc(docId).update({ data: clean });
        return { code: 0, msg: 'updated', _id: docId };
      } else {
        const addRes = await db.collection('plans').add({ data: clean });
        return { code: 0, msg: 'created', _id: addRes._id };
      }
    }

    // —— 单道食谱加入当日某餐 ——
    // event: { action:'add', recipeId, mealType }  mealType: breakfast/lunch/dinner
    if (action === 'add') {
      const recipeId = event.recipeId;
      const mealType = event.mealType;
      const validMeals = ['breakfast', 'lunch', 'dinner'];
      if (!recipeId) return { code: -4, msg: '缺少 recipeId' };
      if (validMeals.indexOf(mealType) < 0) return { code: -4, msg: '非法餐次' };

      // 1. 拉取食谱
      let recipe = null;
      try {
        const rRes = await db.collection('recipes').doc(recipeId).get();
        recipe = rRes.data;
      } catch (e) {
        return { code: -5, msg: '食谱不存在或已下架' };
      }
      if (!recipe) return { code: -5, msg: '食谱不存在或已下架' };

      // 快照字段（避免把 _id/_openid 等元数据带进计划）
      // 注意：必须带上 ingredients，否则购物清单无法按食谱食材汇总
      const snapshot = {
        _id: recipe._id || recipeId,
        name: recipe.name || '未知菜名',
        tool: recipe.tool || '',
        time: recipe.time || 0,
        tags: recipe.tags || [],
        img: recipe.img || '',
        nutrition: recipe.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
        ingredients: (recipe.ingredients || []).map((ing) => ({ name: ing.name, amount: ing.amount, unit: ing.unit }))
      };

      // 2. 取当天已有计划（若无则新建空计划）
      const exist = await db.collection('plans').where({ _openid: openid, date }).get();
      let docId = (exist.data && exist.data[0] && exist.data[0]._id) || null;
      let meals = [];
      if (docId) {
        meals = (exist.data[0].meals || []).map((m) => ({ ...m }));
      }
      // 3. 追加一道菜到对应餐次（一餐可以有多道菜）；该餐已有这道菜则不重复添加
      const idx = meals.findIndex((m) => m.type === mealType);
      if (idx >= 0) {
        const list = Array.isArray(meals[idx].recipes)
          ? meals[idx].recipes
          : meals[idx].recipe
            ? [meals[idx].recipe]
            : [];
        if (list.some((r) => r && r._id === snapshot._id)) {
          return { code: 0, data: null, msg: '已在今日计划中' };
        }
        meals[idx].recipes = list.concat([{ ...snapshot, eaten: false }]);
        meals[idx].label = MEAL_LABEL[mealType] || meals[idx].label;
        delete meals[idx].recipe; // 清掉旧的单菜字段，避免新旧结构并存
      } else {
        meals.push({
          type: mealType,
          label: MEAL_LABEL[mealType] || mealType,
          recipes: [{ ...snapshot, eaten: false }],
          eaten: false
        });
      }

      const newMeals = normalizeMeals(meals);
      // target 不传时保留当天已有值，否则「加入计划」会把目标清成 0
      const oldDoc = docId ? exist.data[0] : null;
      const plan = {
        _openid: openid,
        date,
        meals: newMeals,
        eaten: sumEaten(newMeals),
        target: event.target || (oldDoc && oldDoc.target) || 0,
        nutrition: (oldDoc && oldDoc.nutrition) || null,
        planCal: (oldDoc && oldDoc.planCal) || 0,
        updatedAt: Date.now()
      };

      if (docId) {
        await db.collection('plans').doc(docId).update({ data: plan });
      } else {
        await db.collection('plans').add({ data: plan });
      }
      return { code: 0, data: plan, msg: '已加入今日计划' };
    }

    // —— 本周激励数据：近 7 天的已吃热量 + 打卡情况 ——
    // 返回 [{ date, eaten, target, checkedIn }] 共 7 条，最早在前、今天在末
    if (action === 'weekStats') {
      const days = [];
      for (let i = 6; i >= 0; i--) {
        days.push({ date: todayStr(-i), eaten: 0, target: 0, checkedIn: false });
      }
      // 一次拉取该用户全部 plans（每人每天一条，limit 1000 足够约 2.7 年）
      // 注意：刻意不用 where({date: gte}) + orderBy 组合，避免要求建复合索引；
      //       数据量可控（个人每日一条），全量拉回后内存过滤排序最稳妥
      const res = await db.collection('plans')
        .where({ _openid: openid })
        .limit(1000)
        .get();
      const map = {};
      const ckSet = {}; // 打卡日期集合（用于算连续天数）
      (res.data || []).forEach((d) => {
        map[d.date] = d;
        if (d.checkedIn) ckSet[d.date] = true;
      });
      days.forEach((d) => {
        const p = map[d.date];
        if (p) {
          d.eaten = p.eaten || 0;
          d.target = p.target || 0;
          d.checkedIn = !!p.checkedIn;
        }
      });
      // 拉取用户热量目标（用于补全无计划日期的 target）
      // 注意：profiles 集合的热量目标字段是 target（与 generate 的 profile.target 一致）
      let profileTarget = 0;
      try {
        const pRes = await db.collection('profiles').doc(openid).get();
        if (pRes.data && pRes.data.target) profileTarget = pRes.data.target;
      } catch (e) { /* 无档案，target 保持 0 */ }
      if (profileTarget) {
        days.forEach((d) => { if (!d.target) d.target = profileTarget; });
      }
      // 本周打卡天数（仅看近7天窗口）
      const weekChecked = days.filter((d) => d.checkedIn).length;
      // 真实连续打卡天数：从今天往回逐自然日，遇到缺卡即断（不受 7 天窗口限制）
      let streak = 0;
      for (let i = 0; i < 400; i++) {
        if (ckSet[todayStr(-i)]) streak++;
        else break;
      }
      return { code: 0, data: { days, streak, weekChecked, weekTotal: 7 } };
    }

    // —— 今日打卡 ——
    // event: { action:'checkin', checkedIn?: boolean }  默认 true，可传 false 取消打卡
    if (action === 'checkin') {
      const checkedIn = event.checkedIn !== false; // 默认 true
      const exist = await db.collection('plans').where({ _openid: openid, date }).get();
      const now = Date.now();
      if (exist.data && exist.data.length) {
        const docId = exist.data[0]._id;
        await db.collection('plans').doc(docId).update({
          data: { checkedIn, checkinAt: checkedIn ? now : 0 }
        });
        return { code: 0, msg: checkedIn ? '打卡成功' : '已取消打卡', checkedIn };
      } else {
        // 当天还没生成计划，也允许直接打卡（创建一条空计划记录）
        await db.collection('plans').add({
          data: {
            _openid: openid,
            date,
            meals: [],
            eaten: 0,
            target: 0,
            checkedIn,
            checkinAt: checkedIn ? now : 0,
            updatedAt: now
          }
        });
        return { code: 0, msg: checkedIn ? '打卡成功' : '已取消打卡', checkedIn };
      }
    }

    // —— 一键生成三餐 ——
    if (action === 'generate') {
      // 1. 拉用户档案
      let profile = null;
      try {
        const pRes = await db.collection('profiles').doc(openid).get();
        profile = pRes.data;
      } catch (e) {
        // 无档案 → 走默认偏好
      }
      const allergies = (profile && profile.allergies) || [];
      const foodPreference = (profile && profile.foodPreference) || [];
      const dietPreference = (profile && profile.dietPreference) || [];
      const isVegan = dietPreference.indexOf('素食') >= 0;
      const target = (profile && profile.target) || event.target || 1500;

      // 2. 拉全量食谱
      const recipesRes = await db.collection('recipes').limit(100).get();
      let recipes = recipesRes.data || [];
      // 若超过 100 条，继续拉（当前 120 道，第二页取 20 条，此处就是那条兜底路径）
      if (recipes.length === 100) {
        const more = await db.collection('recipes').skip(100).limit(100).get();
        recipes = recipes.concat(more.data || []);
      }

      // 3. 硬过滤：过敏原 + 素食
      const filtered = recipes.filter((r) => {
        if (recipeHasAllergy(r, allergies)) return false;
        if (isVegan && recipeViolatesVegan(r)) return false;
        return true;
      });

      // 过滤后若不足 3 道，放宽素食约束（仍保留过敏原过滤）
      let pool = filtered;
      if (pool.length < 3 && isVegan) {
        const relaxed = recipes.filter((r) => !recipeHasAllergy(r, allergies));
        pool = relaxed.length >= 3 ? relaxed : recipes;
      }
      if (!pool.length) {
        return { code: -2, msg: '没有可用食谱，请先导入食谱数据' };
      }

      // 4. 按用户目标算出当天热量 + 三大营养素目标（克）
      const nutri = calcNutrition(profile, target);
      const dailyTarget = nutri.target;

      // 5. 按餐次「组合选菜」：每餐 1~N 道，全天不重复
      const excludeIds = [];
      const meals = [];
      ['breakfast', 'lunch', 'dinner'].forEach((type) => {
        const r = RATIO[type];
        const picks = pickMealCombo(
          pool,
          Math.round(dailyTarget * r),
          { protein: nutri.protein * r, carb: nutri.carb * r, fat: nutri.fat * r },
          type,
          foodPreference,
          dietPreference,
          excludeIds,
          dailyTarget // 目标偏高时放开每餐道数上限，否则凑不出热量
        );
        if (!picks.length) return;
        picks.forEach((p) => excludeIds.push(p._id)); // 选过的菜当天不再出现
        const sum = sumNutrition(picks);
        meals.push({
          type,
          label: MEAL_LABEL[type],
          // 每道菜单独带 eaten 标记，可以「只吃了其中一道」
          recipes: picks.map((p) => ({ ...p, eaten: false })),
          targetCal: Math.round(dailyTarget * r),
          sumCal: Math.round(sum.energy),
          sumProtein: Math.round(sum.protein),
          eaten: false
        });
      });

      // 汇总实际搭配出来的热量，方便前端提示「实际 X / 目标 Y」
      const total = sumNutrition(meals.reduce((acc, m) => acc.concat(m.recipes), []));

      const plan = {
        _openid: openid,
        date,
        meals,
        eaten: 0,
        target: dailyTarget,
        nutrition: { protein: nutri.protein, carb: nutri.carb, fat: nutri.fat },
        planCal: Math.round(total.energy),
        updatedAt: Date.now()
      };

      // 保存到 plans 集合（覆盖当天已有）
      const exist = await db.collection('plans').where({ _openid: openid, date }).get();
      if (exist.data && exist.data.length) {
        const docId = exist.data[0]._id;
        await db.collection('plans').doc(docId).update({ data: plan });
      } else {
        await db.collection('plans').add({ data: plan });
      }

      return { code: 0, data: plan, msg: '生成成功' };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    console.error('plan 云函数错误：', err);
    // get 时记录不存在视为无计划
    if (action === 'get' && err && /not exist|document.get:fail/i.test(err.errMsg || '')) {
      return { code: 0, data: null };
    }
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};
