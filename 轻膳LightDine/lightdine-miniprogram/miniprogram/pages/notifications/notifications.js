// pages/notifications/notifications.js 互动消息中心（应用内）
// 用途：聚合展示我的帖子被点赞/被评论的记录，无需外部订阅消息即可见
// 数据：调 community 云函数 action: 'notifications'
const app = getApp();

Page({
  data: {
    notifications: [],   // 通知列表（按时间倒序）
    loading: false,
    refreshing: false,
    hasMore: false,
    page: 1
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: '消息中心' });
    // 记录进入前的「上次已读时间」，用于给本次新消息打未读标记
    // （列表加载成功后再把已读时间推进到当下 → 角标清零）
    this._lastRead = app.getNotifLastReadAt();
    this.loadNotifications(1, false);
  },

  onShow() {
    // 首次进来在 onLoad 已经加载；如果是从别处返回再拉一次
    if (this.data.notifications.length > 0) {
      this.loadNotifications(1, false);
    }
  },

  onPullDownRefresh() {
    this.loadNotifications(1, true);
  },

  // 触底加载更多
  onReachBottom() {
    if (this.data.hasMore && !this.data.loading) {
      this.loadNotifications(this.data.page + 1, false);
    }
  },

  // 判断头像是否为图片
  isAvatarImage(v) {
    return !!v && (v.indexOf('cloud://') === 0 || v.indexOf('http') === 0);
  },

  // 拉通知列表
  loadNotifications(page, isRefresh) {
    if (this.data.loading && !isRefresh) return;
    this.setData({ loading: true, refreshing: !!isRefresh });
    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'notifications', page }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const raw = r.data || [];
        const lastRead = this._lastRead || 0;
        const list = raw.map((n) => ({
          ...n,
          isAvatarImage: this.isAvatarImage(n.actorAvatar),
          timeText: this.fmtTime(n.createdAt),
          // 本次进入前未读过的 → 打未读标记（左侧绿条 + 红点）
          isNew: !!lastRead && n.createdAt > lastRead,
          // 把"评论：xxx"格式化进 desc
          actionText: n.type === 'like' ? '赞了你的帖子' : '评论你的帖子',
          commentText: n.type === 'comment' ? (n.text || '') : ''
        }));
        if (page === 1) {
          this.setData({ notifications: list, hasMore: !!r.hasMore, page: 1 });
        } else {
          this.setData({
            notifications: this.data.notifications.concat(list),
            hasMore: !!r.hasMore,
            page: page
          });
        }
      } else {
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
      }
      if (r.code === 0) {
        // 列表已成功加载 → 推进「上次已读时间」，角标随之清零；
        // 同时刷新本次会话基准，返回本页时不重复显示未读标记
        this._lastRead = app.markNotificationsRead();
      }
      this.setData({ loading: false, refreshing: false });
      if (isRefresh) wx.stopPullDownRefresh();
    }).catch((err) => {
      console.error('拉取消息失败：', err);
      this.setData({ loading: false, refreshing: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
      if (isRefresh) wx.stopPullDownRefresh();
    });
  },

  // 点击单条通知 → 跳转到帖子详情页（带 postId）
  goPost(e) {
    const postId = e.currentTarget.dataset.id;
    if (!postId) return;
    wx.navigateTo({
      url: '/pages/post-detail/post-detail?id=' + postId,
      fail: () => {
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  // 空态 CTA：去社区逛逛
  goCommunity() {
    wx.switchTab({ url: '/pages/community/community' });
  },

  // 时间格式化
  fmtTime(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + ' 天前';
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
});
