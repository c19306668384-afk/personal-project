// app.js
App({
  globalData: {
    userInfo: null,
    // 当前用户 openid（登录后由 login 云函数返回）
    openid: '',
    // 退出登录标志：true 时一切身份拉取（getOpenid/fetchProfile）都返回空，
    // 直到用户主动点「登录」恢复 —— 否则 onShow 会用残留 openid 从云端拉回档案
    loggedOut: false,
    // 首次登录引导：本次登录/会话是否已引导过身体档案或偏好，
    // 防止每次进「我的」都弹；退出登录后重置（与 loggedOut 行为一致）
    firstRunGuideDone: false,
    // 用户身体档案（身体档案页保存后写入，各页面读取）
    userProfile: null,
    // 每日热量目标（千卡），默认值，登录+身体档案后可个性化
    dailyCalorieTarget: 1500,
    // 云开发环境 ID（开通云开发后在云开发控制台查看，替换这里）
    cloudEnvId: 'cloud1-d2g8mbxln7845243f',
    // ============ 微信订阅消息模板 ID（互动通知，可选升级项） ============
    // 申请地址：登录 https://mp.weixin.qq.com → 你的小程序 → 功能 → 订阅消息 → 公共模板库
    // 详细步骤见工作区根目录《轻膳LightDine-订阅消息配置指南.md》
    // 注意：这里的 ID 必须和云函数 cloudfunctions/community/index.js 顶部的
    //       SUBSCRIBE_COMMENT_TEMPLATE_ID / SUBSCRIBE_LIKE_TEMPLATE_ID 保持一致！
    // 留空字符串 = 未配置（「我的」页开关会提示"暂未开放"，云函数不发微信通知）
    subscribeTemplates: {
      comment: 'w7o08bitxsyP4-B0dvn-7HYPhMbkVyfwJrxAFlxtD7Y', // 评论提醒（与云函数 community 顶部常量一致）
      like: 'w7o08bitxsyP4-B0dvn-7HYPhMbkVyfwJrxAFlxtD7Y'    // 点赞提醒（复用同一模板）
    }
  },

  onLaunch() {
    // 检查云开发环境是否已配置
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }

    wx.cloud.init({
      env: this.globalData.cloudEnvId || undefined,
      traceUser: true
    });

    // 恢复退出登录状态：退出后不再自动拉云端档案，直到用户主动点「登录」
    if (wx.getStorageSync('loggedOut')) {
      this.globalData.loggedOut = true;
    } else {
      // 读取本地缓存的目标热量（如有）
      const target = wx.getStorageSync('dailyCalorieTarget');
      if (target) {
        this.globalData.dailyCalorieTarget = target;
      }

      // 读取本地缓存的 openid 与身体档案（离线时先用缓存兜底）
      const openid = wx.getStorageSync('openid');
      if (openid) this.globalData.openid = openid;

      const profile = wx.getStorageSync('userProfile');
      if (profile) {
        this.globalData.userProfile = profile;
        if (profile.target) this.globalData.dailyCalorieTarget = profile.target;
      }

      // 自动登录：onLaunch 阶段就调一次 login 云函数拿 openid（不阻塞、不报错）
      // 修复：原流程只有用户点「我的」卡才触发 getOpenid，体感是「还要手动登录」；
      // 实际上 wx.cloud 已在 init 时完成微信静默授权，这里只是把「调云函数」前置即可。
      // 失败静默（无网/未开通云开发）时仍按未登录处理；getOpenid 自身有缓存兜底。
      this.getOpenid().catch((e) => {
        console.warn('onLaunch 自动登录未拿到 openid：', e);
      });
    }
  },

  /**
   * 退出登录：清空全部本地身份（含 openid），并设置 loggedOut 标志
   * 退出后 getOpenid/fetchProfile 一律返回空，页面按「未登录」展示；
   * 云端 profiles 等数据不删除（微信 openid 绑定微信号，重新登录即恢复）
   */
  logout() {
    this.globalData.loggedOut = true;
    this.globalData.openid = '';
    this.globalData.userInfo = null;
    this.globalData.userProfile = null;
    this.globalData.dailyCalorieTarget = 1500;
    this.globalData.pendingIdentity = null;
    this.globalData.firstRunGuideDone = false;
    try {
      wx.setStorageSync('loggedOut', true);
      wx.removeStorageSync('openid');
      wx.removeStorageSync('userInfo');
      wx.removeStorageSync('userProfile');
      wx.removeStorageSync('dailyCalorieTarget');
      // 清掉消息已读时间：避免换微信号登录后沿用上一个账号的已读基准导致漏报角标
      wx.removeStorageSync('notifLastReadAt');
    } catch (e) {
      console.error('清理本地身份失败：', e);
    }
  },

  /**
   * 读取消息中心「上次已读时间」（本地存储）
   * 角标数 = 云端互动记录中 createdAt > 该时间的条数，读过即清零
   * @returns {number} 毫秒时间戳，无记录返回 0
   */
  getNotifLastReadAt() {
    return Number(wx.getStorageSync('notifLastReadAt')) || 0;
  },

  /**
   * 标记消息中心为「已读」（进入消息中心并成功加载列表后调用）
   * @returns {number} 写入的时间戳
   */
  markNotificationsRead() {
    const t = Date.now();
    try {
      wx.setStorageSync('notifLastReadAt', t);
    } catch (e) {
      console.error('写入已读时间失败：', e);
    }
    return t;
  },

  /**
   * 请求订阅消息授权（互动通知：评论 / 点赞）
   * 模板 ID 配置在 globalData.subscribeTemplates，须与云函数 community 顶部常量一致
   * 注意：wx.requestSubscribeMessage 必须由用户点击行为直接触发（switch 的 bindchange 就是点击）
   * @returns {Promise<{configured: boolean, granted?: number, total?: number, error?: object}>}
   *   configured=false 表示模板 ID 还没配置；granted/total 为同意授权的模板数
   */
  requestSubscribeMessages() {
    const t = this.globalData.subscribeTemplates || {};
    const tmplIds = [t.comment, t.like].filter((v) => !!v);
    if (tmplIds.length === 0) {
      return Promise.resolve({ configured: false });
    }
    return new Promise((resolve) => {
      wx.requestSubscribeMessage({
        tmplIds,
        success: (res) => {
          let granted = 0;
          tmplIds.forEach((id) => {
            const st = res[id];
            // accept / acceptWithAudio 都算同意
            if (st === 'accept' || st === 'acceptWithAudio') granted++;
          });
          resolve({ configured: true, granted, total: tmplIds.length });
        },
        fail: (err) => {
          console.error('请求订阅授权失败：', err);
          resolve({ configured: true, granted: 0, total: tmplIds.length, error: err });
        }
      });
    });
  },

  /**
   * 重新登录：清掉退出标志，恢复正常身份链路
   */
  restoreLogin() {
    this.globalData.loggedOut = false;
    this.globalData.firstRunGuideDone = false;
    try {
      wx.removeStorageSync('loggedOut');
    } catch (e) {}
  },

  /**
   * 获取当前用户 openid（幂等，缓存于 globalData + storage）
   * 通过 login 云函数换取，作为一切用户数据的唯一标识
   * @returns {Promise<string>}
   */
  getOpenid() {
    // 已退出登录：不再提供身份，页面按未登录处理
    if (this.globalData.loggedOut) {
      return Promise.resolve('');
    }
    if (this.globalData.openid) {
      return Promise.resolve(this.globalData.openid);
    }
    return wx.cloud.callFunction({ name: 'login' }).then((res) => {
      const r = (res && res.result) || {};
      const openid = r.openid || '';
      if (openid) {
        this.globalData.openid = openid;
        wx.setStorageSync('openid', openid);
      }
      return openid;
    }).catch((err) => {
      console.error('获取 openid 失败：', err);
      return '';
    });
  },

  /**
   * 拉取当前用户的身体档案（云端优先，本地缓存兜底）
   * 结果写入 globalData.userProfile 并同步 dailyCalorieTarget
   * @param {object} [opts]
   * @param {boolean} [opts.cloudOnly] true 时只认云端真实结果（云端没有即返回 null，
   *   不回退本地缓存），用于判断"当前用户是否真的已设置"（如「我的」页状态）
   * @returns {Promise<object|null>}
   */
  fetchProfile(opts) {
    const cloudOnly = !!(opts && opts.cloudOnly);
    return this.getOpenid().then((openid) => {
      if (!openid) return null;
      return wx.cloud.callFunction({
        name: 'profile',
        data: { action: 'get', openid }
      }).then((res) => {
        const r = (res && res.result) || {};
        if (r.code === 0 && r.data) {
          this.setProfile(r.data);
          return r.data;
        }
        // 云端没有
        if (cloudOnly) return null; // 只认云端 → 视为未设置
        // 否则回退本地缓存
        return this.globalData.userProfile || null;
      }).catch((err) => {
        console.error('拉取档案失败：', err);
        // cloudOnly：云端请求失败视为"未知"，返回 null 让页面按未设置处理，
        // 避免退出登录后仍靠本地缓存显示"已设置"
        if (cloudOnly) return null;
        // 否则回退本地缓存兜底（离线可用）
        return this.globalData.userProfile || null;
      });
    });
  },

  /**
   * 写入当前用户身体档案（云端 + 本地缓存 + 全局同步）
   * @param {object} profile 完整档案对象
   * @returns {Promise<boolean>}
   */
  saveProfile(profile) {
    this.setProfile(profile);
    return this.getOpenid().then((openid) => {
      if (!openid) return false;
      return wx.cloud.callFunction({
        name: 'profile',
        data: { action: 'save', openid, profile }
      }).then((res) => {
        const r = (res && res.result) || {};
        return r.code === 0;
      }).catch((err) => {
        console.error('保存档案失败：', err);
        // 云端失败时保留本地缓存，下次有机会再同步
        return false;
      });
    });
  },

  // 把档案写入全局与本地缓存（含热量目标同步）
  setProfile(profile) {
    this.globalData.userProfile = profile;
    if (profile && profile.target) {
      this.globalData.dailyCalorieTarget = profile.target;
      wx.setStorageSync('dailyCalorieTarget', profile.target);
    }
    wx.setStorageSync('userProfile', profile);
  }
});
