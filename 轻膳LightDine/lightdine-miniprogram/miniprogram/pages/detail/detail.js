// pages/detail/detail.js 食谱详情页（核心，接入 getRecipeDetail 云函数）
const app = getApp();
const { fmtTime } = require('../../utils/time');

Page({
  data: {
    recipe: {},
    isFavorited: false,
    timerRunning: false,
    timerText: '00:00',
    timerMode: 'countdown', // countdown=倒计时 / step=本步计时
    timerStepIndex: -1,     // 当前计时的步骤下标（-1 表示非步骤计时）
    recordedSteps: [],      // 每步记录耗时，如 ['01:20', '', ...]
    commentInput: '',       // 评论输入框内容
    commentSending: false,  // 评论发送中（防重复点击）
    loading: true
  },

  onLoad(options) {
    // 云开发已在 app.js onLaunch 初始化，此处不再重复 init
    if (options.id) {
      this.fetchDetail(options.id);
    } else {
      this.setData({ loading: false });
    }
  },

  // 从云函数加载食谱详情
  fetchDetail(id) {
    if (!wx.cloud) {
      this.setData({ loading: false });
      return;
    }
    wx.cloud.callFunction({
      name: 'getRecipeDetail',
      data: { id }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        const recipe = this.normalize(r.data || {});
        // 定时器初值 = 烹饪时间（分钟）
        const minutes = recipe.time || 0;
        this.setData({
          recipe,
          loading: false,
          timerText: `${String(minutes).padStart(2, '0')}:00`
        });
        if (recipe.name) wx.setNavigationBarTitle({ title: recipe.name });
        // 详情加载成功后：记录浏览历史 + 查询收藏状态
        this.recordHistory(recipe);
        this.checkFavorite(recipe.id);
      } else {
        this.setData({ loading: false });
        console.warn('getRecipeDetail 返回错误：', r.message);
        wx.showToast({ title: '食谱加载失败', icon: 'none' });
      }
    }).catch((err) => {
      this.setData({ loading: false });
      console.error('getRecipeDetail 调用失败：', err);
      wx.showToast({ title: '食谱加载失败', icon: 'none' });
    });
  },

  // 兜底字段，防止 wxml 取不存在字段报错
  normalize(item) {
    return {
      id: item._id || item.id || '',
      name: item.name || '菜名',
      tool: item.tool || '未标注工具',
      time: item.time || 0,
      tags: item.tags || [],
      img: item.img || '',
      nutrition: item.nutrition || { energy: 0, protein: 0, carb: 0, fat: 0 },
      ingredients: item.ingredients || [],
      steps: item.steps || [],
      // 视频：有 videoUrl 才渲染播放器，没有则整个「视频教程」区块隐藏
      // （数据来源：云存储 fileID / https 直链；poster 可省略，缺省用封面图）
      videoUrl: item.videoUrl || '',
      videoPoster: item.videoPoster || '',
      hasVideo: !!item.hasVideo,
      // 评论补 timeText（相对时间）：WXML 里不做运算，直接取现成字符串
      comments: (item.comments || []).map((c) => ({ ...c, timeText: fmtTime(c.createdAt) }))
    };
  },

  // ============ 评论 ============
  // 输入：直接存原值（不 trim，否则打字中间的空格会被吃掉），发送时再 trim
  onCommentInput(e) {
    this.setData({ commentInput: (e && e.detail && e.detail.value) || '' });
  },

  // 发送评论：调 addRecipeComment 云函数（内容过审 + 原子追加 comments），
  // 成功后把返回的新评论直接追加到本地列表，不重新拉整页
  onSubmitComment() {
    const content = (this.data.commentInput || '').trim();
    if (!content) {
      wx.showToast({ title: '说点什么吧～', icon: 'none' });
      return;
    }
    if (this.data.commentSending) return;                 // 防重复点击

    const recipe = this.data.recipe;
    if (!recipe || !recipe.id) {
      wx.showToast({ title: '食谱信息不完整', icon: 'none' });
      return;
    }
    if (app.globalData.loggedOut) {
      wx.showToast({ title: '请先登录后再评论', icon: 'none' });
      return;
    }

    this.setData({ commentSending: true });
    wx.cloud.callFunction({
      name: 'addRecipeComment',
      data: { recipeId: recipe.id, content }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0 && r.comment) {
        const old = (this.data.recipe && this.data.recipe.comments) || [];
        // 刚发的评论直接显示「刚刚」，不重新拉整页
        const fresh = { ...r.comment, timeText: fmtTime(r.comment.createdAt) || '刚刚' };
        this.setData({
          'recipe.comments': old.concat([fresh]),
          commentInput: '',
          commentSending: false
        });
        wx.showToast({ title: '评论成功', icon: 'none' });
      } else {
        this.setData({ commentSending: false });
        wx.showToast({ title: r.msg || '评论失败', icon: 'none' });
      }
    }).catch((err) => {
      this.setData({ commentSending: false });
      console.error('addRecipeComment 调用失败：', err);
      wx.showToast({ title: '评论失败，请稍后重试', icon: 'none' });
    });
  },

  // 记录浏览历史（快照：name/img/tool/calories/tag）
  recordHistory(recipe) {
    if (!recipe || !recipe.id) return;
    const snapshot = {
      name: recipe.name,
      img: recipe.img,
      tool: recipe.tool,
      tag: (recipe.tags && recipe.tags[0]) || '',
      calories: recipe.nutrition && recipe.nutrition.energy != null ? recipe.nutrition.energy : 0
    };
    wx.cloud.callFunction({
      name: 'history',
      data: { action: 'add', recipeId: recipe.id, recipe: snapshot }
    }).catch(() => {});
  },

  // 查询当前食谱是否已收藏
  checkFavorite(id) {
    if (!id) return;
    wx.cloud.callFunction({
      name: 'favorites',
      data: { action: 'check', recipeId: id }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) this.setData({ isFavorited: !!r.favorited });
    }).catch(() => {});
  },

  onToggleFavorite() {
    const recipe = this.data.recipe;
    if (!recipe || !recipe.id) {
      wx.showToast({ title: '食谱信息不完整', icon: 'none' });
      return;
    }
    const newState = !this.data.isFavorited;
    // 乐观更新 UI
    this.setData({ isFavorited: newState });
    const snapshot = {
      name: recipe.name,
      img: recipe.img,
      tool: recipe.tool,
      tag: (recipe.tags && recipe.tags[0]) || '',
      calories: recipe.nutrition && recipe.nutrition.energy != null ? recipe.nutrition.energy : 0
    };
    wx.cloud.callFunction({
      name: 'favorites',
      data: {
        action: newState ? 'add' : 'remove',
        recipeId: recipe.id,
        recipe: snapshot
      }
    }).then((res) => {
      const r = (res && res.result) || {};
      if (r.code === 0) {
        wx.showToast({ title: newState ? '已收藏 ⭐' : '已取消收藏', icon: 'none' });
      } else {
        // 失败回滚
        this.setData({ isFavorited: !newState });
        wx.showToast({ title: '操作失败，请重试', icon: 'none' });
      }
    }).catch(() => {
      this.setData({ isFavorited: !newState });
      wx.showToast({ title: '网络异常，请重试', icon: 'none' });
    });
  },

  onShare() {
    wx.showShareMenu({ withShareTicket: true });
  },

  // 定时器：支持两种模式
  //  mode='countdown' 倒计时（默认，倒计时整个烹饪时间）
  //  mode='step'      本步计时（从 00:00 正向计时，记录某步骤实际耗时）
  onStartTimer() {
    if (this.data.timerRunning) {
      // 暂停
      if (this._timer) clearInterval(this._timer);
      this.setData({ timerRunning: false });
      // step 模式暂停后保留累计秒数，便于继续
      return;
    }
    // 开始
    if (this._timer) clearInterval(this._timer);
    this.setData({ timerRunning: true });

    if (this.data.timerMode === 'countdown') {
      // 倒计时模式：剩余秒数 = 总时长 - 已累计
      const total = (this.data.recipe.time || 0) * 60;
      if (total <= 0) {
        wx.showToast({ title: '本食谱未标注烹饪时间', icon: 'none' });
        this.setData({ timerRunning: false });
        return;
      }
      this._remain = (this._remain != null ? this._remain : total);
      this._timer = setInterval(() => {
        this._remain -= 1;
        if (this._remain <= 0) {
          clearInterval(this._timer);
          this.setData({ timerRunning: false, timerText: '00:00' });
          wx.vibrateLong();
          wx.showToast({ title: '时间到！', icon: 'none' });
          return;
        }
        this.setData({ timerText: this._fmt(this._remain) });
      }, 1000);
    } else {
      // 步骤计时模式：正向
      this._stepSec = this._stepSec || 0;
      this._timer = setInterval(() => {
        this._stepSec += 1;
        this.setData({ timerText: this._fmt(this._stepSec) });
      }, 1000);
    }
  },

  onResetTimer() {
    if (this._timer) clearInterval(this._timer);
    const isCountdown = this.data.timerMode === 'countdown';
    if (isCountdown) {
      const total = (this.data.recipe.time || 0) * 60;
      this._remain = total;
      this.setData({ timerRunning: false, timerText: this._fmt(total) });
    } else {
      this._stepSec = 0;
      this.setData({ timerRunning: false, timerText: '00:00' });
    }
  },

  // 点击某步骤 → 启动该步计时（正向）
  onTimerStep(e) {
    const idx = e.currentTarget.dataset.index;
    const steps = this.data.recipe.steps || [];
    if (idx === undefined || idx < 0 || idx >= steps.length) return;
    // 若正在计同一步，则暂停并记录耗时
    if (this.data.timerStepIndex === idx && this.data.timerRunning) {
      if (this._timer) clearInterval(this._timer);
      const done = this._fmt(this._stepSec || 0);
      const recorded = (this.data.recordedSteps || []).slice();
      recorded[idx] = done;
      this.setData({ timerRunning: false, recordedSteps: recorded });
      wx.showToast({ title: `第 ${idx + 1} 步用时 ${done}`, icon: 'none' });
      return;
    }
    // 切到该步：正向计时从 0 开始
    if (this._timer) clearInterval(this._timer);
    this._stepSec = 0;
    this.setData({
      timerMode: 'step',
      timerStepIndex: idx,
      timerText: '00:00',
      timerRunning: true
    });
    this._timer = setInterval(() => {
      this._stepSec += 1;
      this.setData({ timerText: this._fmt(this._stepSec) });
    }, 1000);
  },

  _fmt(sec) {
    const m = Math.floor(Math.max(0, sec) / 60);
    const s = Math.max(0, sec) % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  },

  // 视频加载/播放失败兜底：提示并隐藏播放器，避免页面上留一个黑块
  onVideoError(e) {
    console.warn('视频播放失败：', e && e.detail);
    wx.showToast({ title: '视频加载失败', icon: 'none' });
  },

  onAddToPlan() {
    const recipe = this.data.recipe;
    if (!recipe || !recipe.id) {
      wx.showToast({ title: '食谱信息不完整', icon: 'none' });
      return;
    }
    if (this._adding) return;
    // 让用户选择加入哪一餐
    wx.showActionSheet({
      itemList: ['早餐 ☀️', '午餐 🌤️', '晚餐 🌙'],
      success: (res) => {
        const mealType = ['breakfast', 'lunch', 'dinner'][res.tapIndex];
        if (!mealType) return;
        this._adding = true;
        wx.showLoading({ title: '加入中...', mask: true });
        wx.cloud.callFunction({
          name: 'plan',
          data: { action: 'add', recipeId: recipe.id, mealType }
        }).then((res2) => {
          wx.hideLoading();
          this._adding = false;
          const r = (res2 && res2.result) || {};
          if (r.code === 0) {
            wx.showToast({ title: '已加入今日计划 🎉', icon: 'success' });
          } else {
            wx.showToast({ title: r.msg || '加入失败', icon: 'none' });
          }
        }).catch((err) => {
          wx.hideLoading();
          this._adding = false;
          console.error('加入计划失败：', err);
          wx.showToast({ title: '网络异常，请重试', icon: 'none' });
        });
      }
    });
  },

  onUnload() {
    if (this._timer) clearInterval(this._timer);
  }
});
