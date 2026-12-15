// pages/index/index.js 首页·推荐（接入 getRecipes 云函数）
const app = getApp();

// 厨具入口（核心亮点：按厨房工具找食谱）
// img 为本地生成图标（扁平插画风，与工具名一一对应）；icon 为 emoji 兜底（图缺失时显示）
const TOOLS = [
  { id: 'airfryer', name: '空气炸锅', img: '/images/tools/airfryer.png', icon: '🍳' },
  { id: 'microwave', name: '微波炉', img: '/images/tools/microwave.png', icon: '🍲' },
  { id: 'oven', name: '烤箱', img: '/images/tools/oven.png', icon: '🔥' },
  { id: 'ricecooker', name: '电饭煲', img: '/images/tools/ricecooker.png', icon: '🍚' },
  { id: 'steamer', name: '蒸锅', img: '/images/tools/steamer.png', icon: '♨️' },
  { id: 'pan', name: '平底锅', img: '/images/tools/pan.png', icon: '🥘' },
  { id: 'pot', name: '电煮锅', img: '/images/tools/pot.png', icon: '🫕' }
];

Page({
  data: {
    nickname: '',
    dailyCalorieTarget: 1500,
    tools: TOOLS,
    // 今日推荐 / 热门食谱 来自 getRecipes 云函数
    dailyRecipes: [],
    hotRecipes: [],
    loading: true
  },

  onLoad() {
    const target = app.globalData.dailyCalorieTarget || 1500;
    this.setData({ dailyCalorieTarget: target });
    // 云开发已在 app.js onLaunch 初始化，此处不再重复 init
    this.fetchRecipes();
  },

  onShow() {
    // 登录后读取昵称
    const userInfo = app.globalData.userInfo;
    if (userInfo && userInfo.nickName) {
      this.setData({ nickname: userInfo.nickName });
    }
    // 同步每日热量目标（身体档案页保存后回到首页能立即刷新）
    this.setData({ dailyCalorieTarget: app.globalData.dailyCalorieTarget || 1500 });
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.fetchRecipes(() => wx.stopPullDownRefresh());
  },

  // 从云函数拉取首页数据（今日推荐 = 低卡，热门 = 标记 hot）
  fetchRecipes(done) {
    if (!wx.cloud) {
      this.setData({ loading: false });
      if (done) done();
      return;
    }
    wx.cloud.callFunction({
      name: 'getRecipes',
      data: { tool: '', minCal: 0, maxCal: 99999, page: 0, size: 50 }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code !== 0 || !r.data) {
        this.setData({ loading: false });
        if (done) done();
        return;
      }
      const list = r.data.map((item) => this.normalize(item));
      // 今日推荐：取 400 千卡以内的低卡菜（适合减肥）
      const daily = list
        .filter((x) => x.calories <= 400)
        .slice(0, 4);
      // 热门：优先取带 hot 标记的，不足则补满 4 道
      let hot = list.filter((x) => x.hot).slice(0, 4);
      if (hot.length < 4) {
        const rest = list.filter((x) => !x.hot);
        hot = hot.concat(rest).slice(0, 4);
      }
      this.setData({ dailyRecipes: daily, hotRecipes: hot, loading: false });
      if (done) done();
    }).catch((err) => {
      console.error('首页数据加载失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '首页数据加载失败', icon: 'none' });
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

  // 跳转到搜索页
  goSearch() {
    wx.navigateTo({ url: '/pages/search/search' });
  },

  // 跳转到身体档案设置（点击"今日目标·可调整"）
  goProfileSetup() {
    wx.navigateTo({ url: '/pages/profile-setup/profile-setup' });
  },

  // 跳转到工具分类页
  goTool(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.navigateTo({ url: `/pages/tools/tools?tool=${id}&name=${name}` });
  },

  // 跳转到食谱详情页
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/detail/detail?id=${id}` });
  }
});
