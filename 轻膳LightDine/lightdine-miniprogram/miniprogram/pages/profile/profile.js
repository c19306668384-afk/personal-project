// pages/profile/profile.js 我的·个人中心
const app = getApp();

// 可选头像 emoji 列表（wx.getUserProfile 受限，用 emoji 替代头像图片）
const AVATAR_OPTIONS = ['🥗', '🥑', '🥦', '🍎', '🥕', '🏃', '💪', '🌿', '✨', '🍳'];

Page({
  data: {
    userInfo: {},
    // 自定义昵称/头像（存 profiles 集合，社区发帖/评论共用）
    nickname: '',
    avatar: '',
    isAvatarImage: false,     // 头像是否为图片（WXML 用，由 JS 计算后 setData）
    hasProfile: false,
    hasPref: false,
    favCount: 0,
    hisCount: 0,
    postCount: 0,
    notifCount: 0,
    // 微信互动通知开关（订阅消息；本地记忆，打开时才请求微信授权）
    notifyEnabled: false,

    // 昵称/头像资料浮层
    showEdit: false,
    editGuide: false,     // true = 首次自动弹出的「完善资料」引导浮层（可点「跳过」）
    editNickname: '',
    editAvatar: '',
    isEditAvatarImage: false, // 编辑弹窗内头像是否为图片
    avatarOptions: AVATAR_OPTIONS,
    saving: false
  },

  onShow() {
    // 恢复通知开关的本地记忆（是否开过授权，微信侧额度由微信自己管理）
    const notifyEnabled = !!wx.getStorageSync('notifyEnabled');
    // 已退出登录：不拉云端档案、不拉计数，页面保持未登录状态（等用户主动点登录）
    if (app.globalData.loggedOut) {
      this.setData({
        userInfo: {},
        nickname: '',
        avatar: '',
        isAvatarImage: false,
        hasProfile: false,
        hasPref: false,
        favCount: 0,
        hisCount: 0,
        postCount: 0,
        notifCount: 0,
        notifyEnabled: false // 退出登录后不显示已开启
      });
      return;
    }
    this.setData({
      userInfo: app.globalData.userInfo || {},
      notifyEnabled
    });
    // 拉取云端身体档案，刷新"是否已设置"（cloudOnly：只认云端，避免未登录/退出登录
    // 后仍靠本地缓存显示"已设置"）
    app.fetchProfile({ cloudOnly: true }).then((profile) => {
      const avatar = (profile && profile.avatar) || '';
      this.setData({
        hasProfile: !!(profile && profile.target),
        hasPref: this.hasAnyPreference(profile),
        nickname: (profile && profile.nickname) || '',
        avatar: avatar,
        isAvatarImage: this._isAvatarImage(avatar)
      });
      // 刚从身体档案首次引导保存返回 → 顺带引导补充偏好
      if (app.globalData.justSetProfile) {
        app.globalData.justSetProfile = false;
        if (profile && profile.target) {
          this.guidePreferencesIfEmpty();
        }
      } else {
        // 首次登录引导（修复：原仅 onLogin 弹，新设备 wx.cloud 静默登录后 loggedOut=false
        // 不会触发 onLogin，导致身体档案引导缺失）。本次登录会话最多弹一次。
        this.checkFirstRunGuide(profile);
      }
    });
    this.refreshCounts();
  },

  // 拉取收藏数/历史数/投稿数（用于「我的」页徽标，未登录则清零）
  refreshCounts() {
    const openid = app.globalData.openid;
    if (!openid) {
      this.setData({ favCount: 0, hisCount: 0, postCount: 0 });
      return;
    }
    if (!wx.cloud) return;
    const tasks = [
      wx.cloud.callFunction({ name: 'favorites', data: { action: 'count' } }),
      wx.cloud.callFunction({ name: 'history', data: { action: 'count' } }),
      wx.cloud.callFunction({ name: 'community', data: { action: 'list', mine: true, page: 1 } }),
      // 传上次已读时间：只统计未读互动，进过消息中心后角标自动清零
      wx.cloud.callFunction({
        name: 'community',
        data: { action: 'notification-count', since: app.getNotifLastReadAt() }
      })
    ];
    Promise.all(tasks).then(([fRes, hRes, pRes, nRes]) => {
      const f = (fRes && fRes.result) || {};
      const h = (hRes && hRes.result) || {};
      const p = (pRes && pRes.result) || {};
      const n = (nRes && nRes.result) || {};
      this.setData({
        favCount: (f.code === 0 && f.count) ? f.count : 0,
        hisCount: (h.code === 0 && h.count) ? h.count : 0,
        postCount: (p.code === 0 && p.data) ? p.data.length : 0,
        notifCount: (n.code === 0 && n.count) ? n.count : 0
      });
    }).catch((err) => {
      console.error('拉取收藏/历史/投稿数失败：', err);
      this.setData({ favCount: 0, hisCount: 0, postCount: 0, notifCount: 0 });
    });
  },

  // 判断是否已设置过饮食偏好/过敏原/食材偏好
  hasAnyPreference(profile) {
    if (!profile) return false;
    return (
      (Array.isArray(profile.dietPreference) && profile.dietPreference.length > 0) ||
      (Array.isArray(profile.allergies) && profile.allergies.length > 0) ||
      (Array.isArray(profile.foodPreference) && profile.foodPreference.length > 0)
    );
  },

  // 微信授权登录（正式接入 login 云函数拿 openid）
  onLogin() {
    // 先清退出标志，恢复正常身份链路
    app.restoreLogin();
    // 先确保拿到 openid（login 云函数），再取用户资料
    app.getOpenid().then((openid) => {
      if (!openid) {
        wx.showToast({ title: '登录失败：请确认 login 云函数已部署', icon: 'none', duration: 3000 });
        return;
      }
      // 登录成功后：先弹「完善资料」浮层（微信头像/昵称一键带入），
      // 保存或跳过之后自动接「身体档案 → 饮食偏好」引导链，避免与浮层同时弹两个框
      this.openEdit(true);
    });
  },

  // 登录后检查身体档案是否已设置；未设置过则弹框引导去「身体档案」
  guideProfileIfEmpty() {
    app.fetchProfile().then((profile) => {
      this.setData({
        hasProfile: !!(profile && profile.target),
        hasPref: this.hasAnyPreference(profile)
      });
      if (!profile || !profile.target) {
        this.showProfileGuide();
      }
    });
  },

  // 首次引导（本次会话最多弹一次；退出登录后重置）
  // 修复：第二台手机 wx.cloud 静默登录后 loggedOut=false，原 onLogin 引导不会触发，
  // 把首次引导挂到「我的」页 onShow 即可解决。
  // 引导链顺序（用户要求：先用微信完成身份，再填档案/偏好）：
  //   ① 昵称/头像（微信头像昵称填写能力，自动弹浮层）
  //   ② 身体档案  ③ 饮食偏好
  checkFirstRunGuide(profile) {
    if (app.globalData.loggedOut) return;
    if (app.globalData.firstRunGuideDone) return;

    // ① 身份信息缺失（没有昵称也没有头像）→ 先弹「完善资料」浮层
    const noIdentity = !profile || (!profile.nickname && !profile.avatar);
    if (noIdentity) {
      app.globalData.firstRunGuideDone = true;
      this.openEdit(true);
      return;
    }

    // ② 身体档案未设置
    if (!profile || !profile.target) {
      app.globalData.firstRunGuideDone = true;
      this.showProfileGuide();
      return;
    }

    // ③ 档案已设置但偏好为空
    if (!this.hasAnyPreference(profile)) {
      app.globalData.firstRunGuideDone = true;
      this.showPreferenceGuide();
    }
  },

  // 身份浮层走完（保存或跳过）后，继续 ②身体档案 → ③饮食偏好 的链式引导
  continueGuideChain() {
    app.fetchProfile({ cloudOnly: true }).then((profile) => {
      if (!profile || !profile.target) {
        this.showProfileGuide();
        return;
      }
      if (!this.hasAnyPreference(profile)) {
        this.showPreferenceGuide();
      }
    });
  },

  // 引导去填身体档案（modal，点击确认跳 profile-setup?from=login，返回后由 justSetProfile 接偏好引导）
  showProfileGuide() {
    wx.showModal({
      title: '完善身体档案',
      content: '填写身高、体重、年龄等基础信息，我们就能算出你的每日热量目标，并据此个性化推荐减肥餐。',
      confirmText: '去填写',
      cancelText: '稍后',
      success: (r) => {
        if (r.confirm) {
          wx.navigateTo({ url: '/pages/profile-setup/profile-setup?from=login' });
        }
      }
    });
  },

  // 引导去设置饮食偏好
  showPreferenceGuide() {
    wx.showModal({
      title: '设置你的饮食偏好',
      content: '再花 10 秒选一下你的饮食偏好、过敏原和食材喜好，我们会据此推荐更合适的食谱。',
      confirmText: '去设置',
      cancelText: '稍后',
      success: (r) => {
        if (r.confirm) {
          wx.navigateTo({ url: '/pages/preferences/preferences?from=login' });
        }
      }
    });
  },

  // 身体档案已存在时，可额外引导补充偏好（供 profile-setup 保存返回后调用）
  guidePreferencesIfEmpty() {
    app.fetchProfile().then((profile) => {
      if (this.hasAnyPreference(profile)) return;
      wx.showModal({
        title: '设置你的饮食偏好',
        content: '再花 10 秒选一下你的饮食偏好、过敏原和食材喜好，我们会据此推荐更合适的食谱。',
        confirmText: '去设置',
        cancelText: '稍后',
        success: (r) => {
          if (r.confirm) {
            wx.navigateTo({ url: '/pages/preferences/preferences?from=login' });
          }
        }
      });
    });
  },

  // ============ 昵称/头像编辑弹窗 ============
  // 用户卡点击：已退出登录 → 触发登录；openid 缺失（首次进/无网/未开通云开发）→ 也走登录；
  // 已登录 → 打开编辑弹窗
  // 修复：onLaunch 已自动 getOpenid，正常情况下 openid 已有；此处仅作兜底（onLaunch
  // 自动登录失败时仍可点用户卡走 onLogin 拿 openid）
  onUserCardTap() {
    if (app.globalData.loggedOut || !app.globalData.openid) {
      this.onLogin();
      return;
    }
    this.openEdit();
  },

  // guide = true 时是「首次引导浮层」：标题/按钮文案不同，且关闭后要继续走后面的引导链
  openEdit(guide) {
    const isGuide = guide === true;
    // 首次引导：没设过头像时不预置 emoji，让用户看到「用微信头像」的引导
    if (isGuide) app.globalData.firstRunGuideDone = true;
    this.setData({
      showEdit: true,
      editGuide: isGuide,
      editNickname: this.data.nickname,
      editAvatar: this.data.avatar || '',
      isEditAvatarImage: this._isAvatarImage(this.data.avatar || '')
    });
  },

  closeEdit() {
    if (this.data.saving) return;
    const wasGuide = this.data.editGuide;
    this.setData({ showEdit: false, editGuide: false });
    // 首次引导浮层被「跳过」也要继续后续引导（身体档案 → 饮食偏好），否则后面的引导全丢
    if (wasGuide) setTimeout(() => this.continueGuideChain(), 350);
  },

  noop() {},

  onNicknameInput(e) {
    this.setData({ editNickname: e.detail.value });
  },

  pickAvatar(e) {
    const v = e.currentTarget.dataset.v;
    this.setData({
      editAvatar: v,
      isEditAvatarImage: this._isAvatarImage(v)
    });
  },

  // 从相册/拍照选择头像图片，上传到云存储，用返回的 fileID 作为头像
  chooseAvatarImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempPath = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!tempPath) return;
        wx.showLoading({ title: '上传中...', mask: true });
        const openid = app.globalData.openid || '';
        const ext = (tempPath.match(/\.(\w+)$/) || [])[1] || 'jpg';
        const cloudPath = `avatars/${openid || 'anon'}_${Date.now()}.${ext}`;
        wx.cloud.uploadFile({
          cloudPath,
          filePath: tempPath
        }).then((upRes) => {
          wx.hideLoading();
          this.setData({
            editAvatar: upRes.fileID,
            isEditAvatarImage: this._isAvatarImage(upRes.fileID)
          });
        }).catch((err) => {
          wx.hideLoading();
          console.error('头像上传失败：', err);
          wx.showToast({ title: '头像上传失败', icon: 'none' });
        });
      },
      fail: () => {
        // 用户取消选择，不做处理
      }
    });
  },

  // 微信官方头像：open-type="chooseAvatar" 拿到的是临时文件路径，必须上传到云存储换成
  // fileID 才能长期保存（临时路径隔天失效）。cloudPath 加 openid 前缀避免互相覆盖。
  onChooseWechatAvatar(e) {
    const tempPath = e.detail && e.detail.avatarUrl;
    if (!tempPath) return;
    wx.showLoading({ title: '上传中...', mask: true });
    const openid = app.globalData.openid || '';
    const cloudPath = `avatars/${openid || 'anon'}_${Date.now()}.png`;
    wx.cloud.uploadFile({ cloudPath, filePath: tempPath }).then((upRes) => {
      wx.hideLoading();
      if (!upRes || !upRes.fileID) throw new Error('no fileID');
      this.setData({ editAvatar: upRes.fileID, isEditAvatarImage: true });
      wx.showToast({ title: '已使用微信头像', icon: 'success' });
    }).catch((err) => {
      wx.hideLoading();
      console.error('微信头像上传失败：', err);
      wx.showToast({ title: '头像上传失败，请重试', icon: 'none' });
    });
  },

  // 判断头像是否为图片（云 fileID 或 http），否则按 emoji 文本渲染
  // 注：WXML 里不能直接调用 Page 方法，必须在 setData 时作为数据字段注入
  _isAvatarImage(v) {
    return !!v && (v.indexOf('cloud://') === 0 || v.indexOf('http') === 0);
  },

  // 保存昵称/头像到 profiles 集合
  saveEdit() {
    const nick = (this.data.editNickname || '').trim();
    if (!nick) {
      wx.showToast({ title: '请输入昵称', icon: 'none' });
      return;
    }
    if (nick.length > 12) {
      wx.showToast({ title: '昵称最多 12 字', icon: 'none' });
      return;
    }

    // 必须先登录（拿到 openid）
    app.getOpenid().then((openid) => {
      if (!openid) {
        wx.showToast({ title: '请先登录', icon: 'none' });
        return;
      }

      this.setData({ saving: true });
      // 拉取现有档案（若已设置身体档案，需把所有字段一起 set 回去，避免 nickname 单独覆盖丢失）
      app.fetchProfile().then((profile) => {
        const merged = Object.assign({}, profile || {}, {
          nickname: nick,
          avatar: this.data.editAvatar
        });
        // 若没有 target（身体档案未设置），先单独存昵称/头像占位
        // profile 云函数要求 target，但我们的 profile-save 实际允许无 target？检查一下
        // 实际 profile 云函数 save 要求 target，没有会返回 -2
        // 所以这里若没有 target，先在本地 globalData 缓存 nickname/avatar，待用户填档案时一起存
        if (!merged.target) {
          // 本地缓存，等档案填写时一并带上
          app.globalData.pendingIdentity = { nickname: nick, avatar: this.data.editAvatar };
          this.setData({
            nickname: nick,
            avatar: this.data.editAvatar,
            isAvatarImage: this._isAvatarImage(this.data.editAvatar),
            saving: false,
            showEdit: false
          });
          wx.showToast({ title: '昵称已保存（填完身体档案后生效到云端）', icon: 'none', duration: 2000 });
          this.afterIdentityGuide();
          return;
        }
        // 有 target，直接调 profile save
        return app.saveProfile(merged).then((ok) => {
          if (ok) {
            this.setData({
              nickname: nick,
              avatar: this.data.editAvatar,
              isAvatarImage: this._isAvatarImage(this.data.editAvatar),
              saving: false,
              showEdit: false
            });
            wx.showToast({ title: '已保存', icon: 'success' });
            this.afterIdentityGuide();
          } else {
            this.setData({ saving: false });
            wx.showToast({ title: '保存失败，请重试', icon: 'none' });
          }
        });
      }).catch((err) => {
        console.error('保存昵称失败：', err);
        this.setData({ saving: false });
        wx.showToast({ title: '保存失败', icon: 'none' });
      });
    });
  },

  // 首次引导的身份浮层保存完成后：清引导标记，稍延迟再接后续引导（等浮层收起动画走完）
  afterIdentityGuide() {
    if (!this.data.editGuide) return;
    this.setData({ editGuide: false });
    setTimeout(() => this.continueGuideChain(), 400);
  },

  // ============ 跳转入口 ============
  goFavorites() {
    wx.navigateTo({ url: '/pages/favorites/favorites' });
  },

  goNotifications() {
    if (!app.globalData.openid) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/notifications/notifications' });
  },

  goHistory() {
    wx.navigateTo({ url: '/pages/history/history' });
  },

  goMyPosts() {
    // 进入独立的「我的投稿」页面（navigateTo，保留在「我的」页面栈，不切到社区 tab）
    wx.navigateTo({
      url: '/pages/my-posts/my-posts',
      fail: (err) => {
        console.error('跳转我的投稿失败：', err);
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  goProfileSetup() {
    wx.navigateTo({ url: '/pages/profile-setup/profile-setup' });
  },

  goPreferences() {
    wx.navigateTo({ url: '/pages/preferences/preferences' });
  },

  goWeightRecord() {
    wx.navigateTo({ url: '/pages/weight-record/weight-record' });
  },

  // ============ 微信互动通知开关（订阅消息） ============
  // 打开 → 必须已登录 → 调 wx.requestSubscribeMessage 弹微信授权框；
  // 关闭 → 只关本地开关（微信侧授权无法在小程序里撤销，可在系统设置里管理）
  onNotifySwitch(e) {
    const on = e.detail.value;

    // 关闭：本地记住即可
    if (!on) {
      try { wx.setStorageSync('notifyEnabled', false); } catch (e2) {}
      this.setData({ notifyEnabled: false });
      wx.showToast({ title: '已关闭', icon: 'none' });
      return;
    }

    // 打开：先要求已登录（通知要发给这个 openid）
    app.getOpenid().then((openid) => {
      if (!openid) {
        this.setData({ notifyEnabled: false });
        wx.showToast({ title: '请先登录', icon: 'none' });
        return;
      }
      // 弹微信订阅授权框（switch 的 bindchange 本身就是点击行为，满足触发条件）
      app.requestSubscribeMessages().then((r) => {
        if (!r.configured) {
          // 模板 ID 尚未配置（开发者还没去公众平台申请）
          this.setData({ notifyEnabled: false });
          wx.showModal({
            title: '暂未开放',
            content: '微信提醒模板尚未配置。不影响应用内消息中心的使用；开发者可参考《订阅消息配置指南》申请模板后开放此功能。',
            showCancel: false
          });
          return;
        }
        if (r.error || r.granted === 0) {
          // 用户拒绝授权 / 调用失败 → 回弹开关
          this.setData({ notifyEnabled: false });
          wx.showToast({ title: '需要同意授权才能开启', icon: 'none' });
          return;
        }
        try { wx.setStorageSync('notifyEnabled', true); } catch (e2) {}
        this.setData({ notifyEnabled: true });
        if (r.granted < r.total) {
          wx.showToast({ title: '已开启（部分类型未授权）', icon: 'none' });
        } else {
          wx.showToast({ title: '已开启', icon: 'success' });
        }
      });
    });
  },

  // 清除本地缓存（食谱缓存、storage 等，但保留 openid/档案避免重登）
  clearCache() {
    wx.showModal({
      title: '清除本地缓存',
      content: '将清除食谱列表缓存等本地数据，不影响你的账号和身体档案。下次进入页面会重新从云端加载。',
      confirmText: '清除',
      confirmColor: '#E57373',
      success: (res) => {
        if (res.confirm) {
          // 保留：openid / userProfile / dailyCalorieTarget / userInfo
          const keepKeys = ['openid', 'userProfile', 'dailyCalorieTarget', 'userInfo'];
          const keep = {};
          keepKeys.forEach((k) => { const v = wx.getStorageSync(k); if (v) keep[k] = v; });
          try {
            wx.clearStorageSync();
            Object.keys(keep).forEach((k) => wx.setStorageSync(k, keep[k]));
            wx.showToast({ title: '已清除', icon: 'success' });
          } catch (e) {
            wx.showToast({ title: '清除失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 重置：聚合操作（重置档案 / 重置偏好）
  goSettings() {
    wx.showActionSheet({
      itemList: ['重置身体档案', '重置饮食偏好'],
      success: (res) => {
        if (res.tapIndex === 0) {
          wx.navigateTo({ url: '/pages/profile-setup/profile-setup?reset=1' });
        } else if (res.tapIndex === 1) {
          wx.navigateTo({ url: '/pages/preferences/preferences?reset=1' });
        }
      }
    });
  },

  goAbout() {
    wx.navigateTo({ url: '/pages/about/about' });
  },

  // 开发工具：数据初始化（seed 云函数手动触发入口）
  goDevSeed() {
    wx.navigateTo({ url: '/pages/dev/seed' });
  },

  onLogout() {
    wx.showModal({
      title: '退出登录',
      content: '确定要退出当前账号吗？退出后将清空本地登录信息，重新进入不会自动恢复，需重新点「登录」。',
      success: (res) => {
        if (res.confirm) {
          // 统一走 app.logout()：清 openid + 设 loggedOut 标志 + 清本地缓存
          app.logout();
          this.setData({
            userInfo: {},
            hasProfile: false,
            hasPref: false,
            nickname: '',
            avatar: '',
            isAvatarImage: false,
            favCount: 0,
            hisCount: 0,
            postCount: 0,
            notifCount: 0,
            notifyEnabled: false
          });
          wx.showToast({ title: '已退出登录', icon: 'none' });
        }
      }
    });
  }
});
