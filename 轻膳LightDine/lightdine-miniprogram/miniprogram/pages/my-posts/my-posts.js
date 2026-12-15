// pages/my-posts/my-posts.js 我的投稿（独立非 tabBar 页面，从「我的」/「社区」入口进入）
// 设计：与 community 共用云函数 + 同一套样式，但走独立页面栈，保留在「我的」模块
const app = getApp();

Page({
  data: {
    posts: [],
    loading: false,
    refreshing: false,

    // 发帖弹窗
    showPost: false,
    postContent: '',
    postImages: [], // [{ tempFilePath, fileID }]
    publishing: false,

    // 评论弹窗
    showComments: false,
    activePost: null,
    comments: [],
    commentText: '',
    loadingComments: false,

    // 删除确认弹窗
    showDeleteConfirm: false,
    deleteTargetId: '',
    deleting: false,

    // 未读通知数（🔔 角标用）
    unreadCount: 0
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: '我的投稿' });
    this.loadPosts();
  },

  onShow() {
    // 发帖成功返回时刷新
    if (this._needReload) {
      this._needReload = false;
      this.loadPosts();
    }
    // 每次进入页面都拉一次未读数（轻量，确保消息中心小红点实时）
    this.loadUnreadCount();
  },

  onPullDownRefresh() {
    this.loadPosts(true);
    this.loadUnreadCount();
  },

  noop() {},

  // 判断头像是否为图片（cloud fileID 或 http），否则按 emoji 文本渲染
  isAvatarImage(v) {
    return !!v && (v.indexOf('cloud://') === 0 || v.indexOf('http') === 0);
  },

  // 跳转到「消息中心」（互动通知）
  goNotifications() {
    if (!app.globalData.openid) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: '/pages/notifications/notifications',
      fail: (err) => {
        console.error('跳转消息中心失败：', err);
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  // 跳转帖子详情（点帖子卡中间区域；点赞/评论/删除已 catchtap 阻止冒泡）
  goDetail(e) {
    const postId = e.currentTarget.dataset.id;
    if (!postId) return;
    wx.navigateTo({
      url: '/pages/post-detail/post-detail?id=' + postId,
      fail: () => {
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  // 拉取未读通知数（云端聚合，不读消息中心也能展示角标）
  loadUnreadCount() {
    if (!app.globalData.openid || !wx.cloud) return;
    wx.cloud.callFunction({
      name: 'community',
      // 传上次已读时间：只统计未读互动，进过消息中心后角标自动清零
      data: { action: 'notification-count', since: app.getNotifLastReadAt() }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        this.setData({ unreadCount: r.count || 0 });
      }
    }).catch(() => { /* 静默失败 */ });
  },

  // 加载我的帖子（始终 mine: true，绕过社区 tab 始终看全部的限制）
  loadPosts(isRefresh) {
    if (this.data.loading) return;
    this.setData({ loading: true, refreshing: !!isRefresh });

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'list', sort: 'new', page: 1, mine: true }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const posts = (r.data || []).map((p) => ({
          ...p,
          isAvatarImage: this.isAvatarImage(p.avatar),
          timeText: this.fmtTime(p.createdAt)
        }));
        this.setData({ posts, loading: false, refreshing: false });
      } else {
        this.setData({ loading: false, refreshing: false });
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
      }
      if (isRefresh) wx.stopPullDownRefresh();
    }).catch((err) => {
      console.error('加载我的投稿失败：', err);
      this.setData({ loading: false, refreshing: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
      if (isRefresh) wx.stopPullDownRefresh();
    });
  },

  // ============ 点赞 ============
  onLike(e) {
    const postId = e.currentTarget.dataset.id;
    const idx = this.data.posts.findIndex((p) => p._id === postId);
    if (idx < 0) return;
    const post = this.data.posts[idx];

    // 乐观更新
    const newLiked = !post.liked;
    const newCount = post.likeCount + (newLiked ? 1 : -1);
    this.setData({
      [`posts[${idx}].liked`]: newLiked,
      [`posts[${idx}].likeCount`]: newCount
    });

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'like', postId }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code !== 0) {
        // 回滚
        this.setData({
          [`posts[${idx}].liked`]: post.liked,
          [`posts[${idx}].likeCount`]: post.likeCount
        });
        wx.showToast({ title: r.msg || '操作失败', icon: 'none' });
      }
    }).catch(() => {
      this.setData({
        [`posts[${idx}].liked`]: post.liked,
        [`posts[${idx}].likeCount`]: post.likeCount
      });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  // ============ 发帖弹窗 ============
  openPost() {
    this.setData({ showPost: true, postContent: '', postImages: [] });
  },

  closePost() {
    if (this.data.publishing) return;
    this.setData({ showPost: false });
  },

  onPostInput(e) {
    this.setData({ postContent: e.detail.value });
  },

  // 选择图片（最多 3 张）
  chooseImage() {
    const remain = 3 - this.data.postImages.length;
    if (remain <= 0) {
      wx.showToast({ title: '最多 3 张图片', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles.map((f) => ({ tempFilePath: f.tempFilePath, fileID: '' }));
        this.setData({ postImages: this.data.postImages.concat(files) });
      }
    });
  },

  removeImage(e) {
    const idx = e.currentTarget.dataset.idx;
    const imgs = this.data.postImages.slice();
    imgs.splice(idx, 1);
    this.setData({ postImages: imgs });
  },

  previewImage(e) {
    const urls = e.currentTarget.dataset.urls;
    const cur = e.currentTarget.dataset.src;
    if (!urls || urls.length === 0) return;
    wx.previewImage({ current: cur, urls });
  },

  // 发布
  publish() {
    const content = (this.data.postContent || '').trim();
    const images = this.data.postImages;

    if (!content && images.length === 0) {
      wx.showToast({ title: '请填写内容或添加图片', icon: 'none' });
      return;
    }
    if (content.length > 500) {
      wx.showToast({ title: '内容最多 500 字', icon: 'none' });
      return;
    }

    this.setData({ publishing: true });
    wx.showLoading({ title: '发布中...', mask: true });

    this.uploadImages(images).then((fileIDs) => {
      const imageObjs = fileIDs.map((fileID) => ({ fileID }));

      const profile = app.globalData.userProfile || {};
      const nickname = profile.nickname || '轻膳用户';
      const avatar = profile.avatar || '🥗';

      return wx.cloud.callFunction({
        name: 'community',
        data: {
          action: 'publish',
          content,
          images: imageObjs,
          nickname,
          avatar
        }
      });
    }).then((res) => {
      wx.hideLoading();
      const r = (res && res.result) || {};
      if (r.code === 0) {
        wx.showToast({ title: '发布成功', icon: 'success' });
        this.setData({ showPost: false, postContent: '', postImages: [], publishing: false });
        this._needReload = true;
        // 立即刷新列表
        this.loadPosts();
      } else {
        this.setData({ publishing: false });
        wx.showToast({ title: r.msg || '发布失败', icon: 'none' });
      }
    }).catch((err) => {
      wx.hideLoading();
      console.error('发布失败：', err);
      this.setData({ publishing: false });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  },

  // 逐张上传图片到云存储
  uploadImages(images) {
    if (!images || images.length === 0) return Promise.resolve([]);
    const tasks = images.map((img, i) => {
      const ext = (img.tempFilePath.match(/\.\w+$/) || ['.jpg'])[0];
      const cloudPath = `community/${Date.now()}_${i}${ext}`;
      return wx.cloud.uploadFile({
        cloudPath,
        filePath: img.tempFilePath
      }).then((r) => r.fileID);
    });
    return Promise.all(tasks);
  },

  // ============ 评论 ============
  openComments(e) {
    const postId = e.currentTarget.dataset.id;
    const post = this.data.posts.find((p) => p._id === postId);
    if (!post) return;
    this.setData({ showComments: true, activePost: post, comments: [], commentText: '' });
    this.loadComments(postId);
  },

  closeComments() {
    this.setData({ showComments: false, activePost: null });
  },

  loadComments(postId) {
    this.setData({ loadingComments: true });
    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'comments', postId }
    }).then((res) => {
      const r = (res && res.result) || {};
      const list = (r.data || []).map((c) => ({
        ...c,
        isAvatarImage: this.isAvatarImage(c.avatar),
        timeText: this.fmtTime(c.createdAt)
      }));
      this.setData({ comments: list, loadingComments: false });
    }).catch(() => {
      this.setData({ loadingComments: false });
      wx.showToast({ title: '加载评论失败', icon: 'none' });
    });
  },

  onCommentInput(e) {
    this.setData({ commentText: e.detail.value });
  },

  sendComment() {
    const text = (this.data.commentText || '').trim();
    const post = this.data.activePost;
    if (!post) return;
    if (!text) {
      wx.showToast({ title: '请输入评论', icon: 'none' });
      return;
    }

    const profile = app.globalData.userProfile || {};
    const nickname = profile.nickname || '轻膳用户';
    const avatar = profile.avatar || '🥗';

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'comment', postId: post._id, content: text, nickname, avatar }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const newComment = {
          _id: r.id,
          postId: post._id,
          content: text,
          nickname,
          avatar,
          createdAt: Date.now(),
          timeText: '刚刚'
        };
        const comments = this.data.comments.concat(newComment);
        const idx = this.data.posts.findIndex((p) => p._id === post._id);
        this.setData({
          comments,
          commentText: '',
          [`posts[${idx}].commentCount`]: (post.commentCount || 0) + 1
        });
      } else {
        wx.showToast({ title: r.msg || '发送失败', icon: 'none' });
      }
    }).catch(() => {
      wx.showToast({ title: '网络异常', icon: 'none' });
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
  },

  // ============ 删除稿件 ============
  // 步骤 1：点 🗑️ → 弹出二次确认 modal
  onDeletePost(e) {
    const postId = e.currentTarget.dataset.id;
    if (!postId) return;
    this.setData({ showDeleteConfirm: true, deleteTargetId: postId });
  },

  closeDeleteConfirm() {
    if (this.data.deleting) return;
    this.setData({ showDeleteConfirm: false, deleteTargetId: '' });
  },

  // 步骤 2：确认删除 → 乐观更新 + 调云函数 + 失败回滚
  confirmDelete() {
    const postId = this.data.deleteTargetId;
    if (!postId || this.data.deleting) return;

    // 找到要删的那条，先做乐观更新
    const idx = this.data.posts.findIndex((p) => p._id === postId);
    if (idx < 0) {
      this.setData({ showDeleteConfirm: false, deleteTargetId: '' });
      return;
    }
    const removed = this.data.posts[idx];

    this.setData({
      deleting: true,
      posts: this.data.posts.filter((p) => p._id !== postId)
    });

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'delete', postId }
    }).then((res) => {
      this.setData({ deleting: false, showDeleteConfirm: false, deleteTargetId: '' });
      const r = (res && res.result) || {};
      if (r.code === 0) {
        wx.showToast({ title: '已删除', icon: 'success' });
        // 顺手刷新下未读数（虽然删的是自己发的，不过保持一致性）
        this.loadUnreadCount();
      } else {
        // 失败回滚
        const posts = this.data.posts.slice();
        posts.splice(idx, 0, removed);
        this.setData({ posts });
        wx.showToast({ title: r.msg || '删除失败', icon: 'none' });
      }
    }).catch((err) => {
      console.error('删除失败：', err);
      this.setData({ deleting: false, showDeleteConfirm: false, deleteTargetId: '' });
      // 失败回滚
      const posts = this.data.posts.slice();
      posts.splice(idx, 0, removed);
      this.setData({ posts });
      wx.showToast({ title: '网络异常', icon: 'none' });
    });
  }
});
