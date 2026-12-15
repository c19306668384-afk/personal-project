// pages/post-detail/post-detail.js 单帖详情页
// 入口：community 帖子卡 / my-posts 帖子卡 / notifications 通知卡片
// 数据：community 云函数 action: 'detail'
const app = getApp();

Page({
  data: {
    post: null,           // 帖子主体（含 liked / commentCount）
    comments: [],          // 评论列表（独立字段，方便追加新评论）
    loading: false,
    commentText: '',
    sending: false,
    isOwner: false,       // 当前用户是否为帖子作者（决定显示删除按钮）

    // 删除（确认弹窗用原生 wx.showModal，不需要自定义显隐字段）
    deleting: false
  },

  // 缓存 postId（onLoad 后所有操作都要用）
  _postId: '',

  onLoad(options) {
    const postId = options && options.id;
    if (!postId) {
      wx.showToast({ title: '参数错误', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 800);
      return;
    }
    this._postId = postId;
    this.loadDetail();
  },

  // 拉详情（含是否点赞 + 评论列表）
  loadDetail() {
    this.setData({ loading: true });
    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'detail', postId: this._postId }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0 && r.data) {
        const post = r.data;
        // 仅作者本人可见删除入口（openid 由云函数按真实身份校验，前端只做展示判断）
        const isOwner = !!app.globalData.openid && post.openid === app.globalData.openid;
        const comments = (post.comments || []).map((c) => ({
          ...c,
          isAvatarImage: this.isAvatarImage(c.avatar),
          timeText: this.fmtTime(c.createdAt)
        }));
        const normalized = {
          ...post,
          isAvatarImage: this.isAvatarImage(post.avatar),
          timeText: this.fmtTime(post.createdAt),
          comments: undefined  // post 上不要带 comments，单独存到 comments
        };
        this.setData({
          post: normalized,
          comments,
          isOwner,
          loading: false
        });
      } else {
        this.setData({ loading: false });
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ loading: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  // 判断头像是否为图片（cloud fileID / http）
  isAvatarImage(v) {
    return !!v && (v.indexOf('cloud://') === 0 || v.indexOf('http') === 0);
  },

  // ============ 点赞（乐观更新 + 失败回滚） ============
  onLike() {
    const post = this.data.post;
    if (!post) return;
    const newLiked = !post.liked;
    const newCount = post.likeCount + (newLiked ? 1 : -1);
    this.setData({
      'post.liked': newLiked,
      'post.likeCount': newCount
    });

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'like', postId: post._id }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code !== 0) {
        this.setData({
          'post.liked': post.liked,
          'post.likeCount': post.likeCount
        });
        wx.showToast({ title: r.msg || '操作失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({
        'post.liked': post.liked,
        'post.likeCount': post.likeCount
      });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  // ============ 评论 ============
  onCommentInput(e) {
    this.setData({ commentText: e.detail.value });
  },

  sendComment() {
    const text = (this.data.commentText || '').trim();
    const post = this.data.post;
    if (!post || !text) {
      wx.showToast({ title: '请输入评论', icon: 'none' });
      return;
    }

    const profile = app.globalData.userProfile || {};
    const nickname = profile.nickname || '轻膳用户';
    const avatar = profile.avatar || '🥗';

    this.setData({ sending: true });
    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'comment', postId: post._id, content: text, nickname, avatar }
    }).then((res) => {
      this.setData({ sending: false });
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const newComment = {
          _id: r.id,
          postId: post._id,
          content: text,
          nickname,
          avatar,
          createdAt: Date.now(),
          isAvatarImage: this.isAvatarImage(avatar),
          timeText: '刚刚'
        };
        const comments = this.data.comments.concat(newComment);
        this.setData({
          comments,
          commentText: '',
          'post.commentCount': (post.commentCount || 0) + 1
        });
      } else {
        wx.showToast({ title: r.msg || '发送失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ sending: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  // ============ 图片预览 ============
  previewImage(e) {
    const urls = e.currentTarget.dataset.urls;
    const cur = e.currentTarget.dataset.src;
    if (!urls || urls.length === 0) return;
    wx.previewImage({ current: cur, urls });
  },

  // ============ 删除自己的帖子 ============
  // 点 🗑️（仅作者可见）→ 原生二次确认 → 确认后真正调云函数删除
  onDeletePost() {
    const post = this.data.post;
    if (!post || !this.data.isOwner) return;
    if (this.data.deleting) return;

    wx.showModal({
      title: '删除帖子',
      content: '删除后无法恢复，相关的点赞与评论也会一并清除。',
      confirmText: '删除',
      confirmColor: '#E57373',
      cancelText: '再想想',
      success: (res) => {
        if (res.confirm) this.confirmDelete();
      }
    });
  },

  // 真正执行删除：帖子 + 关联点赞/评论 + 云存储图片（云函数内完成）
  confirmDelete() {
    const post = this.data.post;
    if (!post || this.data.deleting) return;
    this.setData({ deleting: true });
    wx.showLoading({ title: '删除中...', mask: true });
    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'delete', postId: post._id }
    }).then((res) => {
      wx.hideLoading();
      this.setData({ deleting: false });
      const r = (res && res.result) || {};
      if (r.code === 0) {
        // 通知上一页（社区/我的投稿）返回时刷新，避免残留已删除的帖子
        const pages = getCurrentPages();
        const prev = pages[pages.length - 2];
        if (prev && typeof prev.loadPosts === 'function') {
          prev._needReload = true;
        }
        wx.showToast({ title: '已删除', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 600);
      } else {
        wx.showToast({ title: r.msg || '删除失败', icon: 'none' });
      }
    }).catch((err) => {
      wx.hideLoading();
      console.error('删除失败：', err);
      this.setData({ deleting: false });
      wx.showToast({ title: '网络异常，删除失败', icon: 'none' });
    });
  },

  // 时间格式化（与 community.js 一致）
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