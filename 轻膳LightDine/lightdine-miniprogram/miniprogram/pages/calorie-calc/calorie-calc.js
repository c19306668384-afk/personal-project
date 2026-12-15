// pages/calorie-calc/calorie-calc.js 卡路里计算器
const app = getApp();

// 活动量系数（久坐/轻量/中量/高量），与档案页 ACTIVITY_FACTORS 保持一致
const ACTIVITY_FACTORS = [1.2, 1.375, 1.55, 1.725];

Page({
  data: {
    // 输入项
    gender: 'male',
    height: '',
    weight: '',
    age: '',
    activityOptions: ['久坐（几乎不运动）', '轻量活动（每周1-3次）', '中量活动（每周3-5次）', '高量活动（每周6-7次）'],
    activityIndex: 1,

    // 结果
    bmr: 0,
    tdee: 0,
    // 减肥/维持/增肌三档热量
    loss: 0,       // 减脂（-300）
    maintain: 0,   // 维持（TDEE）
    gain: 0,       // 增肌（+300）
    hasResult: false,
    filled: false, // 是否已从档案带入
    loaded: false
  },

  onLoad() {
    // 尝试带入档案（无档案也可手填）
    app.fetchProfile().then((p) => {
      if (!p) { this.setData({ loaded: true }); return; }
      const set = { filled: false, loaded: true };
      if (p.gender) set.gender = p.gender;
      if (p.height) set.height = String(p.height);
      if (p.weight) set.weight = String(p.weight);
      if (p.age) set.age = String(p.age);
      if (p.activity) {
        const ai = this.data.activityOptions.indexOf(p.activity);
        if (ai >= 0) set.activityIndex = ai;
      }
      this.setData(set);
      // 档案齐全则自动算一次
      if (p.height && p.weight && p.age) this.calc();
    });
  },

  onSelectGender(e) { this.setData({ gender: e.currentTarget.dataset.val }); },
  onInputHeight(e) { this.setData({ height: e.detail.value }); },
  onInputWeight(e) { this.setData({ weight: e.detail.value }); },
  onInputAge(e) { this.setData({ age: e.detail.value }); },
  onActivityChange(e) { this.setData({ activityIndex: Number(e.detail.value) }); },

  // 从档案一键带入当前体重（档案里可能改了体重）
  useProfileWeight() {
    app.fetchProfile().then((p) => {
      if (!p || !p.weight) {
        wx.showToast({ title: '请先填写身体档案', icon: 'none' });
        return;
      }
      this.setData({ weight: String(p.weight), filled: true });
      wx.showToast({ title: '已带入当前体重', icon: 'none' });
    });
  },

  calc() {
    const { gender, height, weight, age, activityIndex } = this.data;
    const h = parseFloat(height);
    const w = parseFloat(weight);
    const a = parseInt(age);
    if (!h || !w || !a || h <= 0 || w <= 0 || a <= 0) {
      wx.showToast({ title: '请完整填写身高/体重/年龄', icon: 'none' });
      return;
    }

    // Mifflin-St Jeor 公式
    let bmr;
    if (gender === 'male') bmr = 10 * w + 6.25 * h - 5 * a + 5;
    else bmr = 10 * w + 6.25 * h - 5 * a - 161;

    const tdee = bmr * ACTIVITY_FACTORS[activityIndex];
    this.setData({
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      loss: Math.max(1200, Math.round(tdee - 300)),
      maintain: Math.round(tdee),
      gain: Math.round(tdee + 300),
      hasResult: true
    });
  }
});
