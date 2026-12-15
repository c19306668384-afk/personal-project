// pages/pick-recipe/pick-recipe.js 食谱选择页（从计划页「替换」进入，非 tabBar）
// 与食谱库不同：点击食谱不跳详情，而是通过 storage 回传给计划页后返回
const TOOL_FILTERS = [
  { id: '', name: '全部' },
  { id: 'airfryer', name: '空气炸锅' },
  { id: 'microwave', name: '微波炉' },
  { id: 'oven', name: '烤箱' },
  { id: 'ricecooker', name: '电饭煲' },
  { id: 'steamer', name: '蒸锅' },
  { id: 'pan', name: '平底锅' },
  { id: 'pot', name: '电煮锅' }
];
const CAL_FILTERS = [
  { id: '', name: '全部', min: 0, max: 99999 },
  { id: 'low', name: '<200', min: 0, max: 200 },
  { id: 'mid', name: '200-400', min: 200, max: 400 },
  { id: 'high', name: '400-600', min: 400, max: 600 },
  { id: 'extra', name: '600+', min: 600, max: 99999 }
];

Page({
  data: {
    toolFilters: TOOL_FILTERS,
    calFilters: CAL_FILTERS,
    activeTool: '',
    activeCal: '',
    activeCalRange: { min: 0, max: 99999 },
    list: [],
    filteredList: [],
    loading: false,
    mealLabel: ''
  },

  onLoad(options) {
    this._mealType = options.mealType || '';
    const labelMap = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
    this.setData({ mealLabel: labelMap[this._mealType] || '该餐' });
    this.fetchRecipes();
  },

  onToolTap(e) {
    this.setData({ activeTool: e.currentTarget.dataset.id }, this.fetchRecipes);
  },

  onCalTap(e) {
    const id = e.currentTarget.dataset.id;
    const range = CAL_FILTERS.find((c) => c.id === id);
    this.setData({
      activeCal: id,
      activeCalRange: { min: range.min, max: range.max }
    }, this.fetchRecipes);
  },

  fetchRecipes() {
    if (!wx.cloud) {
      this.setData({ loading: false });
      return;
    }
    const { activeTool, activeCalRange } = this.data;
    this.setData({ loading: true });
    wx.cloud.callFunction({
      name: 'getRecipes',
      data: {
        tool: activeTool || '',
        minCal: activeCalRange.min,
        maxCal: activeCalRange.max,
        page: 0,
        size: 50
      }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const list = (r.data || []).map((item) => this.normalize(item));
        this.setData({ list, filteredList: list, loading: false });
      } else {
        this.setData({ filteredList: [], list: [], loading: false });
        wx.showToast({ title: '食谱加载失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ filteredList: [], list: [], loading: false });
      wx.showToast({ title: '食谱加载失败', icon: 'none' });
    });
  },

  normalize(item) {
    return {
      ...item,
      id: item._id || item.id,
      calories: item.nutrition && item.nutrition.energy != null ? item.nutrition.energy : 0,
      tag: (item.tags && item.tags[0]) || ''
    };
  },

  // 选择该食谱 → 写 storage → 返回（plan 页 onShow 读取应用）
  onPick(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.find((r) => r.id === id);
    if (item && this._mealType) {
      wx.setStorageSync('plan_pick', { recipe: item, mealType: this._mealType });
      wx.navigateBack({ delta: 1 });
    }
  },

  // 放弃选择，直接返回
  onCancel() {
    wx.navigateBack({ delta: 1 });
  }
});
