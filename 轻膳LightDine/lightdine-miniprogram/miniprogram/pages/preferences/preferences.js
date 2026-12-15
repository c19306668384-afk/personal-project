// pages/preferences/preferences.js 饮食偏好与禁忌（从身体档案独立出来）
const app = getApp();

Page({
  data: {
    // 是否首次引导（从登录弹窗进入时为 true，展示引导文案）
    isFirstSetup: false,

    // 饮食偏好（多选）——保留方框选择
    dietOptions: ['素食', '高蛋白', '低碳', '低脂', '均衡'],
    dietActive: [false, false, false, false, false],
    dietSelected: [],

    // 过敏原 / 禁忌（多选）——搜索框 + 常见食物方框
    allergyAll: ['无', '海鲜', '花生', '乳制品', '蛋类', '豆类', '麸质', '坚果', '芒果', '辛辣', '芝麻', '大豆', '玉米', '味精'],
    allergyOptions: [],
    allergyActive: [],
    allergySelected: [],
    allergyKeyword: '',

    // 食材偏好（多选）——搜索框 + 常见食物方框
    foodAll: ['鸡胸肉', '牛肉', '鱼', '虾', '鸡蛋', '豆腐', '西兰花', '菠菜', '番茄', '黄瓜', '胡萝卜', '土豆', '红薯', '玉米', '燕麦', '糙米', '藜麦', '牛油果', '苹果', '香蕉', '蘑菇', '芦笋', '南瓜', '洋葱', '大蒜', '牛奶', '酸奶', '全麦面包'],
    foodOptions: [],
    foodActive: [],
    foodSelected: [],
    foodKeyword: '',

    saving: false
  },

  onLoad(options) {
    // 从登录弹窗进入时携带 from=login，展示"首次设置"引导
    if (options && options.from === 'login') {
      this.setData({ isFirstSetup: true });
    }
    // 初始化列表（先显示全部），再回显已有偏好
    this.resetFiltered();
    this.loadPreference();
  },

  // 重置搜索过滤为显示全部
  resetFiltered() {
    this.setData({
      allergyOptions: this.data.allergyAll,
      allergyActive: this.data.allergyAll.map(() => false),
      foodOptions: this.data.foodAll,
      foodActive: this.data.foodAll.map(() => false)
    });
  },

  // 拉取已有偏好并回显
  loadPreference() {
    app.fetchProfile().then((profile) => {
      if (!profile) return;
      const set = {};
      if (Array.isArray(profile.dietPreference)) set.dietSelected = profile.dietPreference;
      if (Array.isArray(profile.allergies)) set.allergySelected = profile.allergies;
      if (Array.isArray(profile.foodPreference)) set.foodSelected = profile.foodPreference;
      this.setData(set);
      // 根据回显数据重建各组 active 标志
      this.rebuildActive('diet', this.data.dietSelected, this.data.dietOptions);
      this.rebuildActive('allergy', this.data.allergySelected, this.data.allergyOptions);
      this.rebuildActive('food', this.data.foodSelected, this.data.foodOptions);
    });
  },

  // 根据 selected 与当前 options 重建该组 active 布尔数组
  rebuildActive(group, selected, options) {
    this.setData({ [group + 'Active']: options.map((it) => selected.indexOf(it) >= 0) });
  },

  // —— 过敏原 / 食材：搜索过滤 ——
  onAllergyInput(e) {
    const kw = e.detail.value.trim();
    const opts = kw ? this.data.allergyAll.filter((it) => it.indexOf(kw) >= 0) : this.data.allergyAll;
    this.setData({
      allergyKeyword: kw,
      allergyOptions: opts,
      allergyActive: opts.map((it) => this.data.allergySelected.indexOf(it) >= 0)
    });
  },
  onFoodInput(e) {
    const kw = e.detail.value.trim();
    const opts = kw ? this.data.foodAll.filter((it) => it.indexOf(kw) >= 0) : this.data.foodAll;
    this.setData({
      foodKeyword: kw,
      foodOptions: opts,
      foodActive: opts.map((it) => this.data.foodSelected.indexOf(it) >= 0)
    });
  },
  clearAllergySearch() {
    this.setData({
      allergyKeyword: '',
      allergyOptions: this.data.allergyAll,
      allergyActive: this.data.allergyAll.map((it) => this.data.allergySelected.indexOf(it) >= 0)
    });
  },
  clearFoodSearch() {
    this.setData({
      foodKeyword: '',
      foodOptions: this.data.foodAll,
      foodActive: this.data.foodAll.map((it) => this.data.foodSelected.indexOf(it) >= 0)
    });
  },

  // —— 多选切换 ——
  onToggleDiet(e) { this.toggle('diet', e.currentTarget.dataset.val, e.currentTarget.dataset.index); },
  onToggleAllergy(e) { this.toggle('allergy', e.currentTarget.dataset.val, e.currentTarget.dataset.index); },
  onToggleFood(e) { this.toggle('food', e.currentTarget.dataset.val, e.currentTarget.dataset.index); },

  toggle(group, val, index) {
    const selKey = group + 'Selected';
    const actKey = group + 'Active';
    const optionsKey = (group === 'diet' ? 'dietOptions' : group + 'Options');

    const list = this.data[selKey].slice();
    const i = list.indexOf(val);
    if (i >= 0) list.splice(i, 1);
    else list.push(val);

    const set = { [selKey]: list };
    const idx = Number(index);
    if (idx >= 0) {
      // 常规可选项点击：用 index 精确翻转对应 active
      const act = this.data[actKey].slice();
      act[idx] = !act[idx];
      set[actKey] = act;
    } else {
      // 已选标签区点击（index=-1）：该值被移出 selected，同步重建整个 active 数组
      this.rebuildActive(group, list, this.data[optionsKey]);
    }
    this.setData(set);
  },

  onSave() {
    const profile = app.globalData.userProfile || {};
    // 只更新偏好字段，保留原有身体数据
    const updated = Object.assign({}, profile, {
      dietPreference: this.data.dietSelected,
      allergies: this.data.allergySelected,
      foodPreference: this.data.foodSelected
    });

    this.setData({ saving: true });
    app.saveProfile(updated).then((ok) => {
      this.setData({ saving: false });
      wx.showToast({ title: ok ? '已保存到云端' : '已本地保存', icon: ok ? 'success' : 'none' });
      // 从登录首次引导进入时，保存后返回上一页
      if (this.data.isFirstSetup) {
        setTimeout(() => {
          wx.navigateBack({ delta: 1 });
        }, 600);
      }
    });
  }
});
