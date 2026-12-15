// pages/search/search.js 搜索页（接入 getRecipes 云函数）
const app = getApp();

Page({
  data: {
    keyword: '',
    history: [],
    hotKeywords: ['鸡胸肉', '虾仁', '三文鱼', '鸡蛋', '蔬菜'],
    results: []
  },

  onLoad() {
    this.setData({ history: wx.getStorageSync('searchHistory') || [] });
  },

  onInput(e) {
    const keyword = e.detail.value;
    this.setData({ keyword });
    if (!keyword) {
      this.setData({ results: [] });
      return;
    }
    this.search(keyword);
  },

  onSearch(e) {
    const keyword = e.detail.value || this.data.keyword;
    if (!keyword.trim()) return;
    this.saveHistory(keyword.trim());
    this.search(keyword);
  },

  // 搜索：云函数拉取全部食谱（按工具/热量），前端本地对「菜名 + 食材名 + 工具 + 热量」做关键词过滤
  // 缓存全量食谱，避免每次输入都调云函数
  search(keyword) {
    if (!wx.cloud) {
      this.setData({ results: [] });
      return;
    }
    const kw = keyword.trim();
    // 有缓存就用缓存，没有就先拉取
    if (this._allRecipes) {
      this.filterAndSet(this._allRecipes, kw);
      return;
    }
    wx.cloud.callFunction({
      name: 'getRecipes',
      data: {
        tool: '',
        minCal: 0,
        maxCal: 99999,
        keyword: '',          // 不让云函数做关键词过滤，前端本地过滤更准
        page: 0,
        size: 200             // 拉取足够多，确保覆盖全部食谱
      }
    }).then((res) => {
      const r = (res && res.result) || {};
      const list = (r.code === 0 && r.data) ? r.data : [];
      // 缓存归一化后的全量食谱
      this._allRecipes = list.map((item) => this.normalize(item));
      this.filterAndSet(this._allRecipes, kw);
    }).catch((err) => {
      console.error('搜索失败：', err);
      this.setData({ results: [] });
      wx.showToast({ title: '搜索失败，请重试', icon: 'none' });
    });
  },

  // 本地过滤：菜名 OR 食材名 OR 工具名 OR 热量
  filterAndSet(all, kw) {
    const results = kw
      ? all.filter((x) =>
          (x.name && x.name.includes(kw)) ||
          (x.ingredients || []).some((ing) => ing && ing.name && ing.name.includes(kw)) ||
          (x.tool && x.tool.includes(kw)) ||
          String(x.calories).includes(kw)
        )
      : [];
    this.setData({ results });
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

  saveHistory(keyword) {
    let history = this.data.history.filter(h => h !== keyword);
    history.unshift(keyword);
    history = history.slice(0, 10);
    this.setData({ history });
    wx.setStorageSync('searchHistory', history);
  },

  onHistoryTap(e) {
    const keyword = e.currentTarget.dataset.key;
    this.setData({ keyword });
    this.search(keyword);
  },

  onClearHistory() {
    wx.showModal({
      title: '清空历史',
      content: '确定清空所有搜索历史？',
      success: (res) => {
        if (res.confirm) {
          wx.removeStorageSync('searchHistory');
          this.setData({ history: [] });
        }
      }
    });
  },

  onClear() {
    this.setData({ keyword: '', results: [] });
  },

  onCancel() {
    wx.navigateBack();
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/detail/detail?id=${e.currentTarget.dataset.id}` });
  }
});
