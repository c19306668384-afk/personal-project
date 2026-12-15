// pages/tools/tools.js 工具分类页（接入 getRecipes 云函数）
const TOOL_MAP = {
  airfryer: { id: 'airfryer', name: '空气炸锅', img: '/images/tools/airfryer.png', icon: '🍳' },
  microwave: { id: 'microwave', name: '微波炉', img: '/images/tools/microwave.png', icon: '🍲' },
  oven: { id: 'oven', name: '烤箱', img: '/images/tools/oven.png', icon: '🔥' },
  ricecooker: { id: 'ricecooker', name: '电饭煲', img: '/images/tools/ricecooker.png', icon: '🍚' },
  steamer: { id: 'steamer', name: '蒸锅', img: '/images/tools/steamer.png', icon: '♨️' },
  pan: { id: 'pan', name: '平底锅', img: '/images/tools/pan.png', icon: '🥘' },
  pot: { id: 'pot', name: '电煮锅', img: '/images/tools/pot.png', icon: '🫕' }
};

Page({
  data: {
    toolId: '',
    tool: {},
    sortBy: 'default',
    recipes: [],
    // 原始数据缓存（用于排序切换，避免每次重新调云函数）
    _origin: []
  },

  onLoad(options) {
    const toolId = options.tool || 'pan';
    const tool = TOOL_MAP[toolId] || TOOL_MAP.pan;
    const name = options.name || tool.name;
    this.setData({ toolId, tool: { ...tool, name } });
    wx.setNavigationBarTitle({ title: `${tool.name}食谱` });
    if (wx.cloud) {
      this.loadRecipes();
    }
  },

  // 从云函数按 toolEn 拉取该工具下真实食谱
  loadRecipes() {
    wx.showLoading({ title: '加载中...', mask: true });
    wx.cloud.callFunction({
      name: 'getRecipes',
      data: {
        tool: this.data.toolId,   // 英文 key
        minCal: 0,
        maxCal: 99999,
        page: 0,
        size: 50
      }
    }).then((res) => {
      wx.hideLoading();
      const r = (res && res.result) || {};
      if (r.code !== 0 || !r.data) {
        this.setData({ recipes: [], _origin: [] });
        return;
      }
      const list = r.data.map((item) => this.normalize(item));
      this.applySort(this.data.sortBy, list);
    }).catch((err) => {
      wx.hideLoading();
      console.error('工具页数据加载失败：', err);
      this.setData({ recipes: [], _origin: [] });
      wx.showToast({ title: '加载失败', icon: 'none' });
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

  onSort(e) {
    const sortBy = e.currentTarget.dataset.sort;
    this.applySort(sortBy, this.data._origin);
  },

  // 排序：default 用云函数返回顺序；cal/time 在前端排
  applySort(sortBy, origin) {
    let recipes = [...origin];
    if (sortBy === 'cal') {
      recipes.sort((a, b) => a.calories - b.calories);
    } else if (sortBy === 'time') {
      recipes.sort((a, b) => (a.time || 0) - (b.time || 0));
    }
    this.setData({ sortBy, recipes, _origin: origin });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/detail/detail?id=${e.currentTarget.dataset.id}` });
  }
});
