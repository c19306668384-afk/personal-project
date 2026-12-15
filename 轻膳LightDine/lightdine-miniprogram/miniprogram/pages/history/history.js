// pages/history/history.js 浏览历史（接入 history 云函数）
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
    this.fetchHistory();
  },

  onShow() {
    if (this._loaded) this.fetchHistory();
  },

  onPullDownRefresh() {
    this.fetchHistory(() => wx.stopPullDownRefresh());
  },

  fetchHistory(done) {
    if (!wx.cloud) return;
    const openid = app.globalData.openid;
    if (!openid) {
      this.setData({ hasUser: false, list: [] });
      if (done) done();
      return;
    }
    this.setData({ hasUser: true, loading: true });
    wx.cloud.callFunction({
      name: 'history',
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
            calories: rc.calories || 0,
            viewedAt: this.fmtTime(item.viewedAt)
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

  fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  },

  // 空态 CTA：去食谱库
  goRecipes() {
    wx.switchTab({ url: '/pages/recipes/recipes' });
  },

  onClear() {
    if (this.data.list.length === 0) return;
    wx.showModal({
      title: '清空历史',
      content: '确定清空所有浏览历史吗？此操作不可恢复。',
      confirmColor: '#e53935',
      success: (res) => {
        if (!res.confirm) return;
        wx.cloud.callFunction({
          name: 'history',
          data: { action: 'clear' }
        }).then((r) => {
          if (r.result && r.result.code === 0) {
            wx.showToast({ title: '已清空', icon: 'none' });
            this.setData({ list: [] });
          }
        });
      }
    });
  }
});
