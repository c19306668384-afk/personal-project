// pages/recipes/recipes.js 食谱库·浏览（接入 getRecipes 云函数）
const app = getApp();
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
    loading: false
  },

  onLoad() {
    // 云开发已在 app.js onLaunch 初始化，此处不再重复 init
    this.fetchRecipes();
  },

  onShow() {
    // 从详情页返回时刷新（可能有收藏/评价变化）
    if (this._loaded) this.fetchRecipes();
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.fetchRecipes(() => wx.stopPullDownRefresh());
  },

  onToolTap(e) {
    this.setData({ activeTool: e.currentTarget.dataset.id }, this.fetchRecipes);
  },

  onCalTap(e) {
    const id = e.currentTarget.dataset.id;
    const range = CAL_FILTERS.find(c => c.id === id);
    this.setData({
      activeCal: id,
      activeCalRange: { min: range.min, max: range.max }
    }, this.fetchRecipes);
  },

  // 从云函数拉取食谱列表
  fetchRecipes(done) {
    if (!wx.cloud) {
      this.setData({ loading: false });
      if (done) done();
      return;
    }
    const { activeTool, activeCalRange } = this.data;
    this.setData({ loading: true });
    wx.cloud.callFunction({
      name: 'getRecipes',
      data: {
        tool: activeTool || '',          // 英文 key，空串表示全部
        minCal: activeCalRange.min,
        maxCal: activeCalRange.max,
        page: 0,
        size: 50
      }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const list = (r.data || []).map(item => this.normalize(item));
        this.setData({ list, filteredList: list, loading: false });
        this._loaded = true;
      } else {
        this.setData({ filteredList: [], list: [], loading: false });
        console.warn('getRecipes 返回错误：', r.message);
        wx.showToast({ title: '食谱加载失败', icon: 'none' });
      }
      if (done) done();
    }).catch((err) => {
      this.setData({ filteredList: [], list: [], loading: false });
      console.error('getRecipes 调用失败：', err);
      wx.showToast({ title: '食谱加载失败', icon: 'none' });
      if (done) done();
    });
  },

  // 云函数返回字段 → 前端展示字段映射
  normalize(item) {
    return {
      ...item,
      id: item._id || item.id,
      calories: item.nutrition && item.nutrition.energy != null ? item.nutrition.energy : 0,
      tag: (item.tags && item.tags[0]) || ''
    };
  },

  goSearch() {
    wx.navigateTo({ url: '/pages/search/search' });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  }
});
