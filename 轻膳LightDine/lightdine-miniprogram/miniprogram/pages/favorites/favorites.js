// pages/favorites/favorites.js 我的收藏（接入 favorites 云函数）
const app = getApp();
const { fillMissing } = require('../../utils/recipe-img.js');

Page({
  data: {
    list: [],
    loading: false,
    hasUser: false
  },

  onLoad() {
    // 云开发已在 app.js onLaunch 初始化，此处不再重复 init
    this.fetchFavorites();
  },

  onShow() {
    // 每次返回刷新（详情页可能取消收藏）
    if (this._loaded) this.fetchFavorites();
  },

  onPullDownRefresh() {
    this.fetchFavorites(() => wx.stopPullDownRefresh());
  },

  fetchFavorites(done) {
    if (!wx.cloud) return;
    const openid = app.globalData.openid;
    if (!openid) {
      this.setData({ hasUser: false, list: [] });
      if (done) done();
      return;
    }
    this.setData({ hasUser: true, loading: true });
    wx.cloud.callFunction({
      name: 'favorites',
      data: { action: 'list' }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const list = (r.data || []).map((item) => {
          const rc = item.recipe || {};
          return {
            id: item.recipeId,
            name: rc.name || '菜名',
            img: rc.img || '',
            tool: rc.tool || '',
            tag: rc.tag || '',
            calories: rc.calories || 0
          };
        });
        // 兜底：早期快照缺图时，从食谱库实时补齐（不依赖云函数更新）
        return fillMissing(list).then((filled) => {
          this.setData({ list: filled, loading: false });
        });
      } else {
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ loading: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
    }).then(() => {
      this._loaded = true;
      if (done) done();
    });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  },

  // 空态 CTA：去食谱库
  goRecipes() {
    wx.switchTab({ url: '/pages/recipes/recipes' });
  },

  // 长按取消收藏
  onItemLongPress(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '取消收藏',
      content: `确定取消收藏「${name}」吗？`,
      success: (res) => {
        if (!res.confirm) return;
        wx.cloud.callFunction({
          name: 'favorites',
          data: { action: 'remove', recipeId: id }
        }).then((r) => {
          if (r.result && r.result.code === 0) {
            wx.showToast({ title: '已取消收藏', icon: 'none' });
            this.fetchFavorites();
          }
        });
      }
    });
  }
});
