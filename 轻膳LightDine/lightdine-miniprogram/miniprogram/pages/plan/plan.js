// pages/plan/plan.js 计划·健康管理（接入 plan 云函数，三餐生成+替换+已吃打卡）
const app = getApp();
const { fetchRecipeMap } = require('../../utils/recipe-img.js');

Page({
  data: {
    dailyCalorieTarget: 1500,
    eaten: 0,
    remain: 0,
    progressPct: 0,
    checkedIn: false,
    // 每餐改成「多道菜」：一道菜撑不起一餐（单道 87~600 千卡），按组合凑才够当天目标
    // 注：2026-10 起单菜热量是「食材克数 × 成分表」算出来的，不再是手填估算值
    // recipes 里每道菜各自带 eaten，可以只勾「吃了一半」
    meals: [
      { type: 'breakfast', label: '早餐 ☀️', recipes: [], targetCal: 0, sumCal: 0, sumProtein: 0, eaten: false },
      { type: 'lunch', label: '午餐 🌤️', recipes: [], targetCal: 0, sumCal: 0, sumProtein: 0, eaten: false },
      { type: 'dinner', label: '晚餐 🌙', recipes: [], targetCal: 0, sumCal: 0, sumProtein: 0, eaten: false }
    ],
    nutritionTarget: null,   // 当天三大营养素目标（克）：{ protein, carb, fat }
    planCal: 0,              // 搭配出来的实际总热量
    planProtein: 0,          // 搭配出来的实际总蛋白
    planCarb: 0,
    planFat: 0,
    macroOver: false,     // 已吃 > 目标（真超标，醒目橙）
    macroPlanOver: false, // 计划 > 目标（只是搭配超了，弱提示）
    loadingPlan: false,
    generating: false,
    hasPlan: false,  // 是否已有当天计划
    // —— 本周激励可视化 ——
    weekDays: [],        // [{ date, label, eaten, target, checkedIn }] 近7天，最早在前
    weekNoCal: false,    // 本周是否没有任何热量记录（空态引导用）
    weekStreak: 0,       // 连续打卡天数
    weekChecked: 0,      // 本周已打卡天数
    weekTotal: 7,        // 本周总天数
    // canvas 尺寸
    chartW: 320,
    chartH: 180,
    loadingWeek: false
  },

  onLoad() {
    this.syncTarget();
    this.loadPlan();
    this.initChartSize();
    this.loadWeekStats();
  },

  onShow() {
    this.syncTarget();
    // 处理从食谱库「选择模式」替换回来的回传数据（跨页用 storage 传递，稳定可靠）
    const pending = wx.getStorageSync('plan_pick');
    if (pending && pending.recipe && pending.mealType) {
      wx.removeStorageSync('plan_pick');
      this.applyReplace(pending);
      return;
    }
    // 其余情况刷新计划
    if (this._loaded) {
      this.loadPlan();
      this.loadWeekStats();
    }
  },

  // 适配 canvas 尺寸（按屏宽）
  initChartSize() {
    try {
      const sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const w = Math.min(Math.max((sys.windowWidth || 360) - 48, 260), 420);
      this.setData({ chartW: w, chartH: Math.round(w * 0.46) });
    } catch (e) { /* 用默认值 */ }
  },

  // 加载本周激励数据（近7天热量趋势 + 打卡天数）
  loadWeekStats() {
    if (!wx.cloud) return;
    if (this._weekLoading) return;
    this._weekLoading = true;
    this.setData({ loadingWeek: true });
    wx.cloud.callFunction({
      name: 'plan',
      data: { action: 'weekStats' }
    }).then((res) => {
      this._weekLoading = false;
      this.setData({ loadingWeek: false });
      const r = (res && res.result) || {};
      if (r.code === 0 && r.data) {
        const raw = r.data.days || [];
        // 把 date 转成「周几」标签 + 组装绘图数据
        const weekDays = raw.map((d) => ({
          ...d,
          label: this.dayLabel(d.date)
        }));
        // 本周是否一条热量记录都没有（用于图表下方空态引导文案）
        const weekNoCal = weekDays.every((d) => !(d.eaten > 0));
        this.setData({
          weekDays,
          weekNoCal,
          weekStreak: r.data.streak || 0,
          weekChecked: r.data.weekChecked || 0,
          weekTotal: r.data.weekTotal || 7
        }, () => {
          this.drawWeekChart();
          this.syncCheckedIn();
        });
      }
    }).catch((err) => {
      this._weekLoading = false;
      this.setData({ loadingWeek: false });
      console.error('拉取本周统计失败：', err);
      // 本周统计是锦上添花，失败不打断主流程（静默）
    });
  },

  // 把 YYYY-MM-DD 转成「周几」标签
  dayLabel(dateStr) {
    const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    if (!dateStr || dateStr.length < 10) return '';
    const d = new Date(dateStr + 'T00:00:00+08:00');
    return weekday[d.getDay()];
  },

  // 根据 weekDays 里今天是否已打卡，回填今日打卡按钮状态
  syncCheckedIn() {
    const days = this.data.weekDays;
    if (!days.length) return;
    const today = days[days.length - 1];
    if (today.checkedIn !== this.data.checkedIn) {
      this.setData({ checkedIn: !!today.checkedIn });
    }
  },

  // 绘制本周热量趋势柱状图（canvas 2d）
  // 配色：绿=预算内(≤目标) · 橙=超支(>目标) · 灰=无记录 · 虚线=目标上限
  drawWeekChart() {
    const days = this.data.weekDays;
    if (!days || !days.length) return;
    const query = wx.createSelectorQuery();
    query.select('#weekChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio || 2;
      const w = this.data.chartW;
      const h = this.data.chartH;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
      this.renderWeekChart(ctx, w, h, days);
    });
  },

  // 柱状图绘制逻辑
  renderWeekChart(ctx, w, h, days) {
    const padL = 30, padR = 10, padT = 24, padB = 26;
    const cw = w - padL - padR;
    const ch = h - padT - padB;

    ctx.clearRect(0, 0, w, h);

    // 计算 Y 上限：max(目标热量, 最大已吃) 向上取整到 100
    let maxVal = 0;
    let maxTarget = 0;
    days.forEach((d) => {
      if (d.eaten > maxVal) maxVal = d.eaten;
      if (d.target > maxTarget) maxTarget = d.target;
    });
    const yMax = Math.ceil(Math.max(maxVal, maxTarget, 100) / 100) * 100;

    // 背景横线 + Y 刻度
    ctx.strokeStyle = '#E8EFE2';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#9BA89B';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const y = padT + ch - (ch / ticks) * i;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + cw, y);
      ctx.stroke();
      ctx.fillText(String(Math.round((yMax / ticks) * i)), padL - 4, y);
    }

    // 柱状图
    const n = days.length;
    const slot = cw / n;
    const barW = Math.min(slot * 0.5, 26);

    days.forEach((d, i) => {
      const x = padL + slot * i + (slot - barW) / 2;
      const barH = (d.eaten / yMax) * ch;
      const y = padT + ch - barH;

      // 配色语义（对减肥 App，目标线是「预算上限」而非「要吃到」）：
      //   eaten=0             → 浅灰（无记录）
      //   eaten 在预算内(≤target) → 绿（控制得好）
      //   eaten 超预算(>target)  → 橙（超支提醒）
      // 今天用更深一档强调
      let color;
      if (!(d.eaten > 0)) color = '#DFE7DA';
      else if (d.target > 0 && d.eaten > d.target) color = '#FFB74D';
      else color = '#4CAF50';
      if (i === n - 1) {
        if (color === '#DFE7DA') color = '#C9D5C2';
        else if (color === '#FFB74D') color = '#F57C00';
        else color = '#2E7D32';
      }
      ctx.fillStyle = color;

      // 圆角矩形
      const r = 4;
      ctx.beginPath();
      ctx.moveTo(x, y + r);
      ctx.lineTo(x, y);
      ctx.lineTo(x + barW, y);
      ctx.lineTo(x + barW, y + r);
      ctx.arcTo(x + barW, y + barH, x + barW - r, y + barH, r);
      ctx.lineTo(x + r, y + barH);
      ctx.arcTo(x, y + barH, x, y + barH - r, r);
      ctx.closePath();
      ctx.fill();

      // 顶部数值（有已吃才显示；柱子顶到画布顶太近时挤进柱内，避免被裁掉）
      if (d.eaten > 0) {
        ctx.fillStyle = '#7A8A7A';
        ctx.textAlign = 'center';
        ctx.fillText(String(d.eaten), x + barW / 2, Math.max(y - 8, padT + 12));
      }

      // X 轴「周几」标签
      ctx.fillStyle = '#9BA89B';
      ctx.textBaseline = 'top';
      ctx.fillText(d.label, x + barW / 2, padT + ch + 6);
    });

    // 目标热量虚线（如果近7天有目标）
    if (maxTarget > 0) {
      const ty = padT + ch - (maxTarget / yMax) * ch;
      if (ty > padT && ty < padT + ch) {
        ctx.strokeStyle = '#A5D6A7';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, ty);
        ctx.lineTo(padL + cw, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#A5D6A7';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText('目标', padL + cw - 2, ty - 4);
      }
    }
  },

  // 从全局同步每日热量目标
  syncTarget() {
    const target = app.globalData.dailyCalorieTarget || 1500;
    this.setData({ dailyCalorieTarget: target }, () => this.recalc());
  },

  // 拉取当天计划
  loadPlan() {
    if (!wx.cloud) return;
    this.setData({ loadingPlan: true });
    wx.cloud.callFunction({
      name: 'plan',
      data: { action: 'get' }
    }).then((res) => {
      const r = (res && res.result) || {};
      this.setData({ loadingPlan: false });
      if (r.code === 0 && r.data) {
        const plan = r.data;
        const hasMeals = plan.meals && plan.meals.length > 0;
        if (hasMeals) {
          this.applyPlan(plan);
        } else {
          // 云端有记录但当天没安排三餐（例如只打了卡、或清空过计划）→ 走空态，
          // 但仍回填打卡状态与已吃热量，避免「已打卡」被空态掩盖
          const patch = { hasPlan: false, eaten: plan.eaten || 0 };
          if (plan.checkedIn !== undefined) patch.checkedIn = !!plan.checkedIn;
          this.setData(patch, () => this.recalc());
        }
      } else {
        this.setData({ hasPlan: false, eaten: 0 }, () => this.recalc());
      }
      this._loaded = true;
    }).catch((err) => {
      console.error('拉取计划失败：', err);
      this.setData({ loadingPlan: false });
      this._loaded = true;
      wx.showToast({ title: '计划加载失败，请重试', icon: 'none' });
    });
  },

  // 把云端计划应用到页面
  applyPlan(plan) {
    const meals = this.data.meals.map((m) => {
      const found = (plan.meals || []).find((pm) => pm.type === m.type);
      if (!found) return { ...m, recipes: [], sumCal: 0, sumProtein: 0, eaten: false };
      // 兼容旧数据：早期每餐只有一个 recipe 字段
      // 同时为每道菜补一个 `id` 字段，方便下面 fillDishImgs 按食谱库补齐老快照里缺失的图片
      const recipes = (found.recipes || (found.recipe ? [found.recipe] : [])).map((r) => ({
        ...r,
        id: r._id || r.id,
        nutrition: r.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
        eaten: !!r.eaten
      }));
      return this.decorateMeal({
        ...m,
        recipes,
        targetCal: found.targetCal || m.targetCal || 0
      });
    });
    const eaten = this.sumEaten(meals);
    const patch = { meals, eaten, hasPlan: meals.some((m) => m.recipes.length > 0) };
    // 云端返回的 target 优先：generate 会按性别兜底安全下限，可能比档案里的值高
    if (plan.target > 0) {
      patch.dailyCalorieTarget = plan.target;
      app.globalData.dailyCalorieTarget = plan.target;
    }
    if (plan.nutrition) patch.nutritionTarget = plan.nutrition;
    if (plan.planCal) patch.planCal = plan.planCal;
    patch.planProtein = this.sumMacro(meals, 'protein');
    patch.planCarb = this.sumMacro(meals, 'carb');
    patch.planFat = this.sumMacro(meals, 'fat');
    // 仅当云端明确返回 checkedIn 时才覆盖打卡状态
    // （generate/save 返回的 plan 不含该字段，若直接 !!plan.checkedIn 会把已打卡误置为 false）
    if (plan.checkedIn !== undefined) patch.checkedIn = !!plan.checkedIn;
    this.setData(patch, () => {
      this.recalc();
      this.fillDishImgs();
      // 计划变化 → 本周趋势也需要刷新（异步，不阻塞 UI）
      this.loadWeekStats();
    });
  },

  // 老计划快照里没有 img（同列表会出现有图 + 🍽️ 占位混着，不好看）
  // 按食谱 id 回食谱库实时补齐，单例缓存，多次列表共用，零额外请求
  fillDishImgs() {
    const meals = this.data.meals || [];
    const needFill = meals.some((m) => (m.recipes || []).some((r) => !r.img));
    if (!needFill) return;
    fetchRecipeMap().then((map) => {
      if (!map || !Object.keys(map).length) return;
      const next = this.data.meals.map((m) => ({
        ...m,
        recipes: (m.recipes || []).map((r) => {
          if (r.img) return r;
          const live = map[r._id || r.id];
          return live ? { ...r, img: live.img || '' } : r;
        })
      }));
      // 避免在异步回调里 setData 一个和当前完全一样的对象，造成额外渲染
      this.setData({ meals: next });
    });
  },

  recalc() {
    const { dailyCalorieTarget, eaten, planCal } = this.data;
    const remain = Math.max(0, dailyCalorieTarget - eaten);
    const pct = Math.min(100, Math.round(eaten / dailyCalorieTarget * 100));
    // 两个「超标」必须分开：macroOver 是真吃超了（醒目橙），macroPlanOver 只是计划超目标（弱提示）。
    // 混在一起会让用户看到「还剩 1476」和「1570 标橙」同时出现，像自相矛盾。
    this.setData({
      remain,
      progressPct: pct,
      macroOver: eaten > dailyCalorieTarget,
      macroPlanOver: planCal > dailyCalorieTarget
    });
  },

  // 取某食谱热量
  mealCal(recipe) {
    return recipe && recipe.nutrition ? (recipe.nutrition.energy || 0) : 0;
  },

  // 重算某一餐的小计：热量、蛋白、整餐是否已吃完
  decorateMeal(meal) {
    const recipes = meal.recipes || [];
    const sumCal = recipes.reduce((s, r) => s + ((r.nutrition && r.nutrition.energy) || 0), 0);
    const sumProtein = recipes.reduce((s, r) => s + ((r.nutrition && r.nutrition.protein) || 0), 0);
    return {
      ...meal,
      sumCal,
      sumProtein,
      // 整餐已吃 = 有菜且每道都吃完
      eaten: recipes.length > 0 && recipes.every((r) => r.eaten)
    };
  },

  // 全天已吃热量：逐餐逐菜累加（只算勾了「已吃」的菜）
  sumEaten(meals) {
    return meals.reduce(
      (s, m) =>
        s + (m.recipes || []).filter((r) => r.eaten).reduce((t, r) => t + ((r.nutrition && r.nutrition.energy) || 0), 0),
      0
    );
  },

  // 汇总全天实际搭配的某项营养（key: protein / carb / fat / energy）
  sumMacro(meals, key) {
    return meals.reduce(
      (s, m) => s + (m.recipes || []).reduce((t, r) => t + ((r.nutrition && r.nutrition[key]) || 0), 0),
      0
    );
  },

  sumProtein(meals) {
    return this.sumMacro(meals, 'protein');
  },

  // 统一提交：重算已吃 + 落库 + 刷新进度条
  commitMeals(meals) {
    this.setData(
      {
        meals,
        eaten: this.sumEaten(meals),
        planCal: meals.reduce((s, m) => s + (m.sumCal || 0), 0),
        planProtein: this.sumMacro(meals, 'protein'),
        planCarb: this.sumMacro(meals, 'carb'),
        planFat: this.sumMacro(meals, 'fat'),
        hasPlan: meals.some((m) => m.recipes.length > 0)
      },
      () => {
        this.recalc();
        this.savePlan();
      }
    );
  },

  goProfileSetup() {
    wx.navigateTo({ url: '/pages/profile-setup/profile-setup' });
  },

  goCalorieCalc() {
    wx.navigateTo({ url: '/pages/calorie-calc/calorie-calc' });
  },

  goWeightRecord() {
    wx.navigateTo({ url: '/pages/weight-record/weight-record' });
  },

  // 一键生成三餐
  onGenerate() {
    if (this.data.generating) return;
    if (!wx.cloud) return;
    const target = this.data.dailyCalorieTarget;
    if (!app.globalData.userProfile) {
      wx.showModal({
        title: '先设置身体档案',
        content: '生成三餐需要先填写身体档案和饮食偏好，这样推荐更精准。是否现在设置？',
        confirmText: '去设置',
        success: (res) => {
          if (res.confirm) wx.navigateTo({ url: '/pages/profile-setup/profile-setup' });
        }
      });
      return;
    }
    this.setData({ generating: true });
    wx.showLoading({ title: '生成中...', mask: true });
    wx.cloud.callFunction({
      name: 'plan',
      data: { action: 'generate', target }
    }).then((res) => {
      wx.hideLoading();
      const r = (res && res.result) || {};
      this.setData({ generating: false });
      if (r.code === 0 && r.data) {
        this.applyPlan(r.data);
        wx.showToast({ title: '已生成三餐 🎉', icon: 'success' });
      } else {
        wx.showToast({ title: r.msg || '生成失败', icon: 'none' });
      }
    }).catch((err) => {
      wx.hideLoading();
      this.setData({ generating: false });
      console.error('生成计划失败：', err);
      wx.showToast({ title: '生成失败，请重试', icon: 'none' });
    });
  },

  // 替换某餐 / 加一道菜 → 跳独立选择页（食谱库是 tabBar 页，navigateTo 跳不过去，需用非 tabBar 的 pick-recipe 页）
  // _pickMode 决定回传后是「整餐替换」还是「追加一道」
  onEditMeal(e) {
    this._pickMode = 'replace';
    wx.navigateTo({ url: `/pages/pick-recipe/pick-recipe?mealType=${e.currentTarget.dataset.type}` });
  },

  onAddDish(e) {
    this._pickMode = 'add';
    wx.navigateTo({ url: `/pages/pick-recipe/pick-recipe?mealType=${e.currentTarget.dataset.type}` });
  },

  // 食谱库选中回传 → 替换整餐 或 追加一道
  applyReplace(data) {
    if (!data || !data.recipe || !data.mealType) return;
    const mode = this._pickMode || 'replace';
    this._pickMode = null;
    let duplicated = false;

    const meals = this.data.meals.map((m) => {
      if (m.type !== data.mealType) return m;
      const dish = {
        ...data.recipe,
        _id: data.recipe._id || data.recipe.id,
        nutrition: data.recipe.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
        eaten: false
      };
      if (mode === 'add') {
        // 同一道菜不重复加
        if (m.recipes.some((r) => r._id === dish._id)) {
          duplicated = true;
          return m;
        }
        return this.decorateMeal({ ...m, recipes: m.recipes.concat([dish]) });
      }
      // replace：整餐换成这一道
      return this.decorateMeal({ ...m, recipes: [dish] });
    });

    if (duplicated) {
      wx.showToast({ title: '这一餐已经有这道菜了', icon: 'none' });
      return;
    }
    this.commitMeals(meals);
    wx.showToast({ title: mode === 'add' ? '已添加' : '已替换', icon: 'success' });
  },

  // 标记某一道菜已吃 / 取消
  onToggleDish(e) {
    const { type, idx } = e.currentTarget.dataset;
    const meals = this.data.meals.map((m) => {
      if (m.type !== type) return m;
      const recipes = m.recipes.map((r, i) => (i === Number(idx) ? { ...r, eaten: !r.eaten } : r));
      return this.decorateMeal({ ...m, recipes });
    });
    this.commitMeals(meals);
  },

  // 整餐标记已吃 / 取消（把该餐每道菜一起切换）
  onToggleMeal(e) {
    const type = e.currentTarget.dataset.type;
    const meals = this.data.meals.map((m) => {
      if (m.type !== type || !m.recipes.length) return m;
      const next = !m.eaten;
      return this.decorateMeal({ ...m, recipes: m.recipes.map((r) => ({ ...r, eaten: next })) });
    });
    this.commitMeals(meals);
  },

  // 删掉某一道菜
  onRemoveDish(e) {
    const { type, idx } = e.currentTarget.dataset;
    const dish = (this.data.meals.find((m) => m.type === type) || {}).recipes
      ? this.data.meals.find((m) => m.type === type).recipes[Number(idx)]
      : null;
    wx.showModal({
      title: '移除这道菜',
      content: `确定把「${(dish && dish.name) || '这道菜'}」从这一餐移除吗？`,
      success: (res) => {
        if (!res.confirm) return;
        const meals = this.data.meals.map((m) => {
          if (m.type !== type) return m;
          return this.decorateMeal({ ...m, recipes: m.recipes.filter((_, i) => i !== Number(idx)) });
        });
        this.commitMeals(meals);
        wx.showToast({ title: '已移除', icon: 'none' });
      }
    });
  },

  // 跳食谱详情
  goMealDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  },

  // 保存当前计划到云端
  savePlan() {
    if (!wx.cloud) return;
    const meals = this.data.meals
      .filter((m) => m.recipes && m.recipes.length)
      .map((m) => ({
        type: m.type,
        label: m.label,
        recipes: m.recipes,
        targetCal: m.targetCal,
        eaten: m.eaten
      }));
    if (!meals.length) return;
    wx.cloud.callFunction({
      name: 'plan',
      data: {
        action: 'save',
        plan: {
          meals,
          eaten: this.data.eaten,
          target: this.data.dailyCalorieTarget,
          nutrition: this.data.nutritionTarget,
          planCal: this.data.planCal
        }
      }
    }).then(() => {
      // 保存成功后刷新本周趋势（eaten 变了，柱状图要更新）
      this.loadWeekStats();
    }).catch((err) => {
      console.error('保存计划失败：', err);
    });
  },

  onShoppingList() {
    wx.navigateTo({ url: '/pages/shopping-list/shopping-list' });
  },

  // 今日打卡（支持再次点击取消，持久化到云端）
  onCheckin() {
    if (!wx.cloud) return;
    const next = !this.data.checkedIn;
    if (this._checkinLoading) return;
    this._checkinLoading = true;
    wx.cloud.callFunction({
      name: 'plan',
      data: { action: 'checkin', checkedIn: next }
    }).then((res) => {
      this._checkinLoading = false;
      const r = (res && res.result) || {};
      if (r.code === 0) {
        this.setData({ checkedIn: next });
        wx.showToast({ title: next ? '打卡成功 🎉' : '已取消打卡', icon: 'none' });
        // 刷新本周统计（连续天数 / 打卡天数会变）
        this.loadWeekStats();
      } else {
        wx.showToast({ title: r.msg || '打卡失败', icon: 'none' });
      }
    }).catch((err) => {
      this._checkinLoading = false;
      console.error('打卡失败：', err);
      wx.showToast({ title: '打卡失败，请重试', icon: 'none' });
    });
  }
});
