// pages/shopping-list/shopping-list.js 购物清单（从今日三餐计划汇总食材）
const app = getApp();

// 食材 → 分类映射（按中文常见食材名归类，未命中归「其他」）
const CATEGORY_KEYWORDS = [
  { cat: '肉类', icon: '🥩', keys: ['鸡胸', '鸡腿', '鸡翅', '鸡肉', '牛肉', '牛腩', '猪肉', '排骨', '培根', '火腿', '腊肠', '香肠', '鸭', '肉'] },
  { cat: '海鲜水产', icon: '🦐', keys: ['虾', '三文鱼', '鳕鱼', '鲈鱼', '龙利鱼', '鱼', '蟹', '蛤蜊', '鱿鱼'] },
  { cat: '蛋奶豆', icon: '🥚', keys: ['鸡蛋', '蛋', '牛奶', '酸奶', '奶酪', '豆腐', '豆浆', '豆干', '豆皮', '腐竹'] },
  { cat: '蔬菜菌菇', icon: '🥬', keys: ['青菜', '白菜', '菠菜', '西兰花', '花菜', '番茄', '西红柿', '黄瓜', '胡萝卜', '萝卜', '土豆', '红薯', '南瓜', '洋葱', '香菇', '蘑菇', '木耳', '金针菇', '菌', '彩椒', '青椒', '辣椒', '茄子', '豆角', '玉米', '生菜', '芦笋', '芹菜', '葱', '姜', '蒜'] },
  { cat: '主食谷物', icon: '🍚', keys: ['糙米', '大米', '米饭', '燕麦', '全麦', '面包', '玉米', '红薯', '土豆', '意面', '面', '藜麦', '紫薯', '荞麦'] },
  { cat: '水果', icon: '🍎', keys: ['苹果', '香蕉', '橙子', '蓝莓', '草莓', '猕猴桃', '火龙果', '葡萄', '梨', '柠檬', '水果'] },
  { cat: '调味料', icon: '🧂', keys: ['生抽', '老抽', '酱油', '盐', '糖', '醋', '料酒', '蚝油', '橄榄油', '油', '黑胡椒', '白胡椒', '孜然', '辣椒粉', '五香粉', '淀粉', '蜂蜜', '芝麻', '豆瓣酱', '番茄酱', '沙拉酱', '味淋'] },
];

// 分类顺序（未含在里的分类会追加在最后）
const CATEGORY_ORDER = ['肉类', '海鲜水产', '蛋奶豆', '蔬菜菌菇', '主食谷物', '水果', '调味料', '其他'];

// 取食材所属分类
function categorize(name) {
  for (const { cat, keys } of CATEGORY_KEYWORDS) {
    for (const k of keys) {
      if (name.indexOf(k) >= 0) return cat;
    }
  }
  return '其他';
}

Page({
  data: {
    dateLabel: '',
    // 汇总后的分组列表：[{ cat, icon, items:[{ name, amount, unit, mealTypes:[...], checked }] }]
    groups: [],
    // 筛选后展示的分组列表（受 mealFilter 影响）
    groupsView: [],
    // 所有食材已勾选数量 / 总数
    checkedCount: 0,
    totalCount: 0,
    // 是否全部勾选
    allChecked: false,
    // 按餐次筛选：all / breakfast / lunch / dinner
    mealFilter: 'all',
    // 是否有来源（三餐计划）
    hasSource: false,
    loading: false
  },

  onLoad() {
    // 日期标签：今天
    const d = new Date();
    const tzOffset = 8 * 60;
    const local = new Date(d.getTime() + (d.getTimezoneOffset() + tzOffset) * 60000);
    this.setData({ dateLabel: `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}` });
    this.loadPlan();
  },

  // 拉取当天三餐计划
  loadPlan() {
    if (!wx.cloud) return;
    this.setData({ loading: true });
    wx.cloud.callFunction({
      name: 'plan',
      data: { action: 'get' }
    }).then((res) => {
      const r = (res && res.result) || {};
      this.setData({ loading: false });
      if (r.code === 0 && r.data && r.data.meals && r.data.meals.length) {
        this.buildList(r.data.meals);
      } else {
        this.setData({ groups: [], hasSource: false });
      }
    }).catch((err) => {
      console.error('拉取计划失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '清单加载失败，请重试', icon: 'none' });
    });
  },

  // 汇总三餐食材
  // 设计：每个食材项同时保存「跨餐次汇总量(amount)」和「按餐次拆分量(amountByMeal)」
  //       切换餐次筛选时，展示对应餐次的量，而不是跨餐次汇总量
  buildList(meals) {
    const mealLabel = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
    const catMap = {}; // cat -> { cat, icon, itemsMap }
    // 去重 key 用 name + unit（同食材同单位跨餐次合并）
    const itemKey = (name, unit) => `${name}__${unit || 'g'}`;

    // 把 amount 累加；非数值（如「适量」）保留原值并标记 multiAmount
    // accumulateInto(target.amount, ingAmount) —— 写入汇总量
    const accumulateInto = (amountHolder, ingAmount) => {
      const cur = ingAmount == null ? '' : String(ingAmount).trim();
      if (cur === '') return;
      const curNum = parseFloat(cur);
      if (isNaN(curNum)) {
        if (amountHolder.value === '') amountHolder.value = cur;
        amountHolder.multi = true;
        return;
      }
      const existNum = parseFloat(amountHolder.value);
      if (isNaN(existNum)) {
        if (amountHolder.value === '') amountHolder.value = String(curNum);
        amountHolder.multi = true;
        return;
      }
      const sum = existNum + curNum;
      amountHolder.value = Number.isInteger(sum) ? String(sum) : String(Math.round(sum * 10) / 10);
    };

    meals.forEach((m) => {
      // 兼容新旧结构：新 = recipes 数组（一餐多道菜），旧 = recipe 单道
      const recipes = Array.isArray(m.recipes)
        ? m.recipes
        : m.recipe
          ? Array.isArray(m.recipe)
            ? m.recipe
            : [m.recipe]
          : [];
      const ml = mealLabel[m.type] || m.type;
      recipes.forEach((recipe) => {
        (recipe.ingredients || []).forEach((ing) => {
          const name = ing.name || '';
          if (!name) return;
          const cat = categorize(name);
          if (!catMap[cat]) catMap[cat] = { cat, icon: this.catIcon(cat), itemsMap: {} };
          const key = itemKey(name, ing.unit);
          if (!catMap[cat].itemsMap[key]) {
            catMap[cat].itemsMap[key] = {
              name,
              unit: ing.unit || 'g',
              amount: { value: '', multi: false },          // 跨餐次汇总量
              amountByMeal: {},                              // { '早餐': '1', '晚餐': '1' }
              mealTypes: [],
              checked: false
            };
          }
          const item = catMap[cat].itemsMap[key];
          // 累加到汇总量
          accumulateInto(item.amount, ing.amount);
          // 累加到该餐次的量（同一餐次可能出现多份食谱都含此食材 → 也要累加）
          if (!item.amountByMeal[ml]) {
            item.amountByMeal[ml] = { value: '', multi: false };
          }
          accumulateInto(item.amountByMeal[ml], ing.amount);
          if (item.mealTypes.indexOf(ml) < 0) item.mealTypes.push(ml);
        });
      });
    });

    // 转数组并按固定顺序排序
    const groups = [];
    Object.keys(catMap).forEach((cat) => {
      const g = catMap[cat];
      g.items = Object.keys(g.itemsMap).map((k) => {
        const it = g.itemsMap[k];
        // 计算"全部"展示量字符串
        const totalAmountStr = it.amount.multi && it.amount.value !== '' && !isNaN(parseFloat(it.amount.value))
          ? it.amount.value  // 数值型即使 multi 也直接显示累加值
          : (it.amount.value === '' ? '' : it.amount.value);
        return {
          name: it.name,
          unit: it.unit,
          amount: totalAmountStr,                 // 全部页展示的汇总量
          multiAmount: it.amount.multi,           // 是否含非数值 amount
          amountByMeal: it.amountByMeal,          // 按餐次拆分量 { '早餐': {value, multi}, ... }
          mealTypes: it.mealTypes,
          checked: it.checked
        };
      });
      groups.push(g);
    });
    groups.sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a.cat);
      const ib = CATEGORY_ORDER.indexOf(b.cat);
      const oa = ia >= 0 ? ia : CATEGORY_ORDER.length;
      const ob = ib >= 0 ? ib : CATEGORY_ORDER.length;
      return oa - ob;
    });

    this.setData({ groups }, () => {
      this.recalc();
      this.applyMealFilter();
      this.setData({ hasSource: true });
    });
  },

  catIcon(cat) {
    for (const c of CATEGORY_KEYWORDS) {
      if (c.cat === cat) return c.icon;
    }
    return '🛒';
  },

  // 重新计算勾选数量
  recalc() {
    let checked = 0, total = 0;
    (this.data.groups || []).forEach((g) => {
      (g.items || []).forEach((it) => {
        total++;
        if (it.checked) checked++;
      });
    });
    this.setData({ checkedCount: checked, totalCount: total, allChecked: total > 0 && checked === total });
  },

  // 应用餐次筛选（前端过滤显示，不影响勾选数据）
  // 筛选某餐次时，食材的 amount 应显示「该餐次的量」而非跨餐次汇总量
  applyMealFilter() {
    const { groups, mealFilter } = this.data;
    // 筛选值(英文 key) → 中文标签映射，与 mealTypes 里存的中文标签对齐
    const filterLabel = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' }[mealFilter] || null;
    const groupsView = groups.map((g) => {
      let items;
      if (!filterLabel) {
        // 全部：显示汇总量
        items = g.items;
      } else {
        // 某餐次：只保留包含该餐次的食材，且 amount 换成该餐次的量
        items = g.items
          .filter((it) => it.mealTypes.indexOf(filterLabel) >= 0)
          .map((it) => {
            const byMeal = (it.amountByMeal && it.amountByMeal[filterLabel]) || { value: '', multi: false };
            const amountStr = byMeal.multi && byMeal.value !== '' && !isNaN(parseFloat(byMeal.value))
              ? byMeal.value
              : (byMeal.value === '' ? '' : byMeal.value);
            return { ...it, amount: amountStr, multiAmount: byMeal.multi };
          });
      }
      return { ...g, items };
    }).filter((g) => g.items.length);
    this.setData({ groupsView });
  },

  // 切换餐次筛选
  onMealFilter(e) {
    const filter = e.currentTarget.dataset.filter;
    this.setData({ mealFilter: filter }, () => this.applyMealFilter());
  },

  // 勾选 / 取消勾选某个食材（用「分组+name+unit」定位）
  onToggle(e) {
    const { cat, name, unit } = e.currentTarget.dataset;
    const groups = this.data.groups.map((g) => {
      if (g.cat !== cat) return g;
      g.items = g.items.map((it) => {
        if (it.name === name && (it.unit || 'g') === (unit || 'g')) {
          return { ...it, checked: !it.checked };
        }
        return it;
      });
      return g;
    });
    this.setData({ groups }, () => {
      this.recalc();
      this.applyMealFilter();
      this.saveLocal();
    });
  },

  // 全部勾选 / 全部取消
  onToggleAll() {
    const next = !this.data.allChecked;
    const groups = this.data.groups.map((g) => {
      g.items = g.items.map((it) => ({ ...it, checked: next }));
      return g;
    });
    this.setData({ groups }, () => {
      this.recalc();
      this.applyMealFilter();
      this.saveLocal();
    });
  },

  // 清空所有勾选
  onClear() {
    const groups = this.data.groups.map((g) => {
      g.items = g.items.map((it) => ({ ...it, checked: false }));
      return g;
    });
    this.setData({ groups }, () => {
      this.recalc();
      this.applyMealFilter();
      this.saveLocal();
      wx.showToast({ title: '已清空勾选', icon: 'none' });
    });
  },

  // 刷新（重新拉取三餐）
  onRefresh() {
    this.loadPlan();
  },

  // 空态 CTA：去计划页生成三餐
  goPlan() {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  // 本地持久化勾选状态（购物清单为临时态，存 storage 即可）
  saveLocal() {
    const data = (this.data.groups || []).map((g) => ({
      cat: g.cat,
      items: g.items.map((it) => ({ name: it.name, unit: it.unit, checked: it.checked }))
    }));
    wx.setStorageSync('shopping_checked', data);
  }
});
