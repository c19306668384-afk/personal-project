// 页面：开发用数据初始化工具
// 通过调用 seed 云函数，把 categories / ingredients / recipes 初始数据写入云数据库
const app = getApp();

Page({
  data: {
    loading: false,
    result: '',
    error: ''
  },

  onLoad() {
    // 确保云开发已初始化
    if (!wx.cloud) {
      this.setData({ error: '当前基础库不支持云开发，请更新微信开发者工具/基础库' });
      return;
    }
    if (app.globalData.cloudEnvId) {
      wx.cloud.init({ env: app.globalData.cloudEnvId, traceUser: true });
    }
  },

  seedAll() {
    this.runSeed({ collection: 'all' });
  },

  seedIngredients() {
    this.runSeed({ collection: 'ingredients' });
  },

  seedCategories() {
    this.runSeed({ collection: 'categories' });
  },

  seedRecipes() {
    this.runSeed({ collection: 'recipes' });
  },

  resetAndSeedIngredients() {
    this.runSeed({ collection: 'ingredients', reset: true });
  },

  // 重置 recipes 后再写入：seed 是「插入」模式且每条带固定 _id，
  // 重复写入会主键冲突，必须先清空再灌（recipes 是纯种子集合，清空安全）
  resetAndSeedRecipes() {
    this.runSeed({ collection: 'recipes', reset: true });
  },

  resetAndSeedCategories() {
    this.runSeed({ collection: 'categories', reset: true });
  },

  resetAndSeedAll() {
    this.runSeed({ collection: 'all', reset: true });
  },

  runSeed(data) {
    if (this.data.loading) return;
    this.setData({ loading: true, result: '', error: '' });
    wx.cloud.callFunction({
      name: 'seed',
      data: data
    }).then((res) => {
      const r = (res && res.result) || {};
      this.setData({
        result: '初始化完成：' + JSON.stringify(r),
        loading: false
      });
    }).catch((err) => {
      this.setData({
        error: '初始化失败：' + (err && err.errMsg ? err.errMsg : JSON.stringify(err)),
        loading: false
      });
    });
  }
});
