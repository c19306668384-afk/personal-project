// pages/community/community.js 社区·互动
const app = getApp();

Page({
  data: {
    activeTab: 'hot', // hot | new
    posts: [],
    keyword: '', // 搜索关键词（本地过滤）
    loading: false,
    refreshing: false,

    // 发帖弹窗
    showPost: false,
    postContent: '',
    postImages: [], // [{ fileID, tempFilePath }]
    publishing: false,

    // 评论弹窗
    showComments: false,
    activePost: null,
    comments: [],
    commentText: '',
    loadingComments: false
  },

  onLoad() {
    this.loadPosts();
  },

  onShow() {
    // 切回时若有发帖成功标记则刷新
    if (this._needReload) {
      this._needReload = false;
      this.loadPosts();
    }
  },

  onPullDownRefresh() {
    this.loadPosts(true);
  },

  // 跳转到独立的「我的投稿」页面（保留用户在自己页面栈里）
  goMyPosts() {
    wx.navigateTo({
      url: '/pages/my-posts/my-posts',
      fail: (err) => {
        console.error('跳转我的投稿失败：', err);
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  // 跳转帖子详情（点帖子卡中间区域；点赞/评论按钮已 catchtap 阻止冒泡）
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

  // 空操作：阻止弹窗内部点击冒泡关闭
  noop() {},

  // 判断头像是否为图片（云 fileID 或 http），否则按 emoji 文本渲染
  isAvatarImage(v) {
    return !!v && (v.indexOf('cloud://') === 0 || v.indexOf('http') === 0);
  },

  // 切换热门/最新
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.setData({ activeTab: tab, posts: [] });
    this.loadPosts();
  },

  // ============ 关键词搜索（本地过滤，不请求云端） ============
  // 按关键词过滤帖子（匹配内容或昵称，不区分大小写）
  // 注意：keyword 必须由调用方显式传入 —— setData 的参数对象先求值，
  // 若在内部读 this.data.keyword 拿到的还是旧值，会导致过滤延迟一拍/完全失效
  filterPosts(posts, keyword) {
    const kw = (keyword || '').trim().toLowerCase();
    if (!kw) return posts;
    return posts.filter((p) => {
      const content = (p.content || '').toLowerCase();
      const nickname = (p.nickname || '').toLowerCase();
      return content.indexOf(kw) >= 0 || nickname.indexOf(kw) >= 0;
    });
  },

  onSearchInput(e) {
    const keyword = e.detail.value || '';
    this.setData({
      keyword,
      posts: this.filterPosts(this._allPosts || [], keyword)
    });
  },

  // 清空关键词，恢复完整列表
  onSearchClear() {
    this.setData({ keyword: '', posts: this._allPosts || [] });
  },

  // 加载帖子列表
  loadPosts(isRefresh) {
    if (this.data.loading) return;
    this.setData({ loading: true, refreshing: !!isRefresh });

    wx.cloud.callFunction({
      name: 'community',
      data: { action: 'list', sort: this.data.activeTab, page: 1 }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const posts = (r.data || []).map((p) => ({
          ...p,
          isAvatarImage: this.isAvatarImage(p.avatar),
          timeText: this.fmtTime(p.createdAt)
        }));
        // 原始列表存 _allPosts，搜索时基于它本地过滤（切换 tab 后关键词保留）
        this._allPosts = posts;
        this.setData({
          posts: this.filterPosts(posts, this.data.keyword),
          loading: false,
          refreshing: false
        });
      } else {
        this.setData({ loading: false, refreshing: false });
        wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
      }
      if (isRefresh) wx.stopPullDownRefresh();
    }).catch((err) => {
      console.error('加载社区失败：', err);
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

    // 乐观更新：先切换 UI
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
        // 失败回滚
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

  // 预览图片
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
    wx.showLoading({ title: '发布中...' });

    // 先上传图片到云存储，拿到 fileID
    this.uploadImages(images).then((fileIDs) => {
      const imageObjs = fileIDs.map((fileID) => ({ fileID }));

      // 拿昵称/头像（复用 globalData）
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
        // 本地追加评论 + 帖子评论数 +1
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
