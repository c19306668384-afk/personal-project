// pages/profile-setup/profile-setup.js 身体档案设置
const app = getApp();

const GOAL_FACTORS = [0.8, 1.0, 1.15]; // 减脂 / 维持 / 增肌（减脂-20%，增肌+15%）
const ACTIVITY_FACTORS = [1.2, 1.375, 1.55, 1.725]; // 久坐 / 轻量 / 中量 / 高量

Page({
  data: {
    // —— 6 必选 ——
    gender: 'male',
    height: '',
    weight: '',
    age: '',
    goalOptions: ['减脂', '维持', '增肌'],
    goalIndex: 0,
    activityOptions: ['久坐', '轻量活动', '中量活动', '高量活动'],
    activityIndex: 1,

    // —— 可选 ——
    // 目标体重（可选）；饮食偏好/过敏原/食材偏好已独立到「饮食偏好与禁忌」页
    targetWeight: '',

    // 计算结果 / 状态
    calculatedTarget: 0,
    saving: false,
    // 是否首次引导（从登录弹窗进入时为 true，展示引导卡片 + 保存后返回）
    isFirstSetup: false
  },

  onLoad(options) {
    // 从登录弹窗进入时携带 from=login，展示"首次设置"引导
    if (options && options.from === 'login') {
      this.setData({ isFirstSetup: true });
    }
    // 进入时回显已有档案（云端优先）
    this.loadProfile();
  },

  // 拉取已有档案并回显
  loadProfile() {
    app.fetchProfile().then((profile) => {
      if (!profile) return;
      const set = {};
      if (profile.gender) set.gender = profile.gender;
      if (profile.height) set.height = String(profile.height);
      if (profile.weight) set.weight = String(profile.weight);
      if (profile.age) set.age = String(profile.age);
      if (profile.targetWeight) set.targetWeight = String(profile.targetWeight);

      const gi = this.data.goalOptions.indexOf(profile.goal);
      if (gi >= 0) set.goalIndex = gi;
      const ai = this.data.activityOptions.indexOf(profile.activity);
      if (ai >= 0) set.activityIndex = ai;

      if (profile.target) set.calculatedTarget = profile.target;

      this.setData(set);
    });
  },

  // —— 6 必选 ——
  onSelectGender(e) {
    this.setData({ gender: e.currentTarget.dataset.val });
  },
  onInputHeight(e) { this.setData({ height: e.detail.value }); },
  onInputWeight(e) { this.setData({ weight: e.detail.value }); },
  onInputAge(e) { this.setData({ age: e.detail.value }); },
  onInputTargetWeight(e) { this.setData({ targetWeight: e.detail.value }); },
  onGoalChange(e) { this.setData({ goalIndex: e.detail.value }); },
  onActivityChange(e) { this.setData({ activityIndex: e.detail.value }); },

  onSave() {
    const { gender, height, weight, age, goalIndex, activityIndex } = this.data;

    if (!height || !weight || !age) {
      wx.showToast({ title: '请完整填写必填信息', icon: 'none' });
      return;
    }

    const h = parseFloat(height);
    const w = parseFloat(weight);
    const a = parseInt(age);

    if (!h || !w || !a || h <= 0 || w <= 0 || a <= 0) {
      wx.showToast({ title: '请输入有效的数字', icon: 'none' });
      return;
    }

    // Mifflin-St Jeor 公式
    let bmr;
    if (gender === 'male') {
      bmr = 10 * w + 6.25 * h - 5 * a + 5;
    } else {
      bmr = 10 * w + 6.25 * h - 5 * a - 161;
    }

    const tdee = bmr * ACTIVITY_FACTORS[activityIndex];
    const target = Math.round(tdee * GOAL_FACTORS[goalIndex]);

    this.setData({ calculatedTarget: target });

    // 组装完整档案对象
    // 修复：先合并已有档案（饮食偏好/过敏原/食材偏好/昵称头像），避免部分保存
    // 把云端旧偏好抹掉导致"重设身体档案后偏好被迫重设"（云函数已改合并式保存，此处双保险）
    const base = app.globalData.userProfile || {};
    const profile = Object.assign({}, base, {
      gender,
      height: h,
      weight: w,
      age: a,
      goal: this.data.goalOptions[goalIndex],
      activity: this.data.activityOptions[activityIndex],
      target,
      targetWeight: parseFloat(this.data.targetWeight) || 0
    });

    // 合并「我的」页提前设下的昵称/头像（用户在「我的」改了身份但还没填档案的情况）：
    // profile.js 用 pendingIdentity 做兜底缓存，profile-setup 一并落库，避免社区发帖显示旧昵称
    const pending = app.globalData.pendingIdentity;
    if (pending) {
      if (pending.nickname) profile.nickname = pending.nickname;
      if (pending.avatar) profile.avatar = pending.avatar;
    }

    this.setData({ saving: true });
    app.saveProfile(profile).then((ok) => {
      this.setData({ saving: false });
      wx.showToast({
        title: ok ? '已保存到云端' : '已本地保存',
        icon: ok ? 'success' : 'none'
      });
      // 保存成功后清掉 pending，避免重复带在下次保存请求里
      if (ok && pending) {
        app.globalData.pendingIdentity = null;
      }
      // 从登录首次引导进入时：保存后返回上一页（「我的」页），并触发偏好引导
      if (this.data.isFirstSetup) {
        app.globalData.justSetProfile = true;
        setTimeout(() => wx.navigateBack(), 800);
      }
    });
  }
});
