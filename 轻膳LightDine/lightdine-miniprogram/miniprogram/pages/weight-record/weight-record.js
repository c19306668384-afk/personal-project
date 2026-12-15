// pages/weight-record/weight-record.js 体重记录与变化曲线
const app = getApp();

Page({
  data: {
    // 身体档案（用于显示目标体重、当前档案体重）
    profile: null,
    targetWeight: null,
    // 今日体重输入值
    todayInput: '',
    todayDate: '',
    // 全部记录（按日期倒序，最新在前）
    records: [],
    // 用于绘制曲线的有序数据（按日期升序，最早在前）
    chartData: [],
    // 统计
    latestWeight: null,      // 最新一条体重
    firstWeight: null,       // 最早一条体重
    diffFromFirst: null,     // 相对最早变化（减为负、增为正）
    diffToTarget: null,      // 距目标体重
    // 折线图尺寸（按屏宽适配）
    canvasW: 320,
    canvasH: 180,
    // 折线图布局数据（纯 WXML 渲染，不用 canvas）
    chart: null,
    loading: false,
    saving: false
  },

  onLoad() {
    // 今日日期（东八区）
    const d = new Date();
    const tzOffset = 8 * 60;
    const local = new Date(d.getTime() + (d.getTimezoneOffset() + tzOffset) * 60000);
    const today = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
    this.setData({ todayDate: today });

    // 取屏宽适配 canvas
    try {
      const sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const w = Math.min(Math.max((sys.windowWidth || 360) - 48, 260), 420);
      this.setData({ canvasW: w, canvasH: Math.round(w * 0.56) });
    } catch (e) { /* 用默认值 */ }

    this.loadAll();
  },

  onShow() {
    // 每次进入页面刷新档案（档案可能在 profile-setup 改过）
    if (this.data.profile === null) this.loadProfile();
  },

  // 拉取身体档案
  loadProfile() {
    app.fetchProfile().then((profile) => {
      if (!profile) {
        this.setData({ profile: false });
        return;
      }
      this.setData({
        profile,
        targetWeight: profile.targetWeight ? Number(profile.targetWeight) : null
      }, () => {
        // 档案可能比体重记录晚返回，补算一次以便画出「目标」虚线
        if (this.data.chartData.length) this.buildChart();
      });
    });
  },

  // 拉取全部体重记录 + 统计 + 绘图
  loadAll() {
    if (!wx.cloud) return;
    this.setData({ loading: true });
    wx.cloud.callFunction({
      name: 'weight-record',
      data: { action: 'list' }
    }).then((res) => {
      const r = (res && res.result) || {};
      this.setData({ loading: false });
      if (r.code === 0) {
        const records = (r.data || []).slice().sort((a, b) => a.date < b.date ? 1 : -1); // 倒序
        // 最早在前，用于绘图
        const asc = records.slice().reverse();
        // 如果今天已有记录，回显到输入框
        const todayRec = records.find((x) => x.date === this.data.todayDate);
        this.setData({
          records,
          chartData: asc,
          todayInput: todayRec ? String(todayRec.weight) : ''
        }, () => {
          this.calcStats();
          this.buildChart();
        });
      }
    }).catch((err) => {
      console.error('拉取体重记录失败：', err);
      this.setData({ loading: false });
      wx.showToast({ title: '记录加载失败', icon: 'none' });
    });
  },

  // 计算统计：最新、最早、变化、距目标
  calcStats() {
    const { records, targetWeight } = this.data;
    if (!records.length) {
      this.setData({ latestWeight: null, firstWeight: null, diffFromFirst: null, diffToTarget: null });
      return;
    }
    const latest = records[0].weight;
    const first = records[records.length - 1].weight;
    const diffFromFirst = Math.round((latest - first) * 10) / 10;
    let diffToTarget = null;
    if (targetWeight) diffToTarget = Math.round((latest - targetWeight) * 10) / 10;
    this.setData({ latestWeight: latest, firstWeight: first, diffFromFirst, diffToTarget });
  },

  // 输入体重
  onInput(e) {
    this.setData({ todayInput: e.detail.value });
  },

  // 保存今日体重
  onSave() {
    const w = Number(this.data.todayInput);
    if (!(w > 20 && w < 300)) {
      wx.showToast({ title: '请输入 20~300 的体重', icon: 'none' });
      return;
    }
    if (this.data.saving) return;
    this.setData({ saving: true });
    wx.cloud.callFunction({
      name: 'weight-record',
      data: { action: 'add', date: this.data.todayDate, weight: w }
    }).then((res) => {
      const r = (res && res.result) || {};
      this.setData({ saving: false });
      if (r.code === 0) {
        wx.showToast({ title: '已记录', icon: 'success' });
        // 同步更新档案里的当前体重（便于计划页/我的页热量目标参考）
        if (app.globalData.userProfile) {
          app.saveProfile(Object.assign({}, app.globalData.userProfile, { weight: w }));
        }
        this.loadAll();
      } else {
        wx.showToast({ title: r.msg || '保存失败', icon: 'none' });
      }
    }).catch((err) => {
      console.error('保存体重失败：', err);
      this.setData({ saving: false });
      wx.showToast({ title: '保存失败', icon: 'none' });
    });
  },

  // 删除某天记录
  onRemove(e) {
    const date = e.currentTarget.dataset.date;
    wx.showModal({
      title: '删除记录',
      content: `确定删除 ${date} 的体重记录？`,
      success: (res) => {
        if (!res.confirm) return;
        wx.cloud.callFunction({
          name: 'weight-record',
          data: { action: 'remove', date }
        }).then((rst) => {
          const r = (rst && rst.result) || {};
          if (r.code === 0) {
            wx.showToast({ title: '已删除', icon: 'none' });
            this.loadAll();
          } else {
            wx.showToast({ title: r.msg || '删除失败', icon: 'none' });
          }
        });
      }
    });
  },

  // 计算折线图布局数据（纯 WXML 渲染）
  // 为什么不用 canvas：canvas 是原生组件，页面重排后绘制层不会跟着移动，
  // 曾出现「曲线画到页面顶部、卡片内空白」的错位问题。改用 view + rotate 画斜线最稳。
  buildChart() {
    const data = this.data.chartData || [];
    if (!data.length) {
      this.setData({ chart: null });
      return;
    }

    const w = this.data.canvasW;
    const h = this.data.canvasH;
    const padL = 36, padR = 12, padT = 16, padB = 28;
    const cw = w - padL - padR;
    const ch = h - padT - padB;

    // Y 轴范围（上下各留 25% 余量；数据过于集中时给最小跨度，避免曲线贴边）
    const weights = data.map((d) => Number(d.weight));
    let wMin = Math.min.apply(null, weights);
    let wMax = Math.max.apply(null, weights);
    let span = wMax - wMin;
    if (span < 0.8) span = 0.8;
    wMin = Math.round((wMin - span * 0.25) * 10) / 10;
    wMax = Math.round((wMax + span * 0.25) * 10) / 10;
    const yRange = (wMax - wMin) || 1;

    const ptY = (v) => padT + ch - ((v - wMin) / yRange) * ch;

    // Y 轴刻度（5 条横线）
    const ticks = 4;
    const yTicks = [];
    for (let i = 0; i <= ticks; i++) {
      const y = Math.round((padT + ch - (ch / ticks) * i) * 10) / 10;
      yTicks.push({
        y,
        val: (wMin + (yRange / ticks) * i).toFixed(1)
      });
    }

    // 数据点坐标
    const n = data.length;
    const xStep = n > 1 ? cw / (n - 1) : 0;
    const ptX = (i) => padL + (n > 1 ? xStep * i : cw / 2);

    const points = data.map((d, i) => ({
      i,
      date: d.date,
      weight: d.weight,
      x: Math.round(ptX(i) * 10) / 10,
      y: Math.round(ptY(Number(d.weight)) * 10) / 10
    }));

    // 折线段：细长条 + rotate 拼成斜线
    const segments = [];
    for (let i = 1; i < n; i++) {
      const x1 = points[i - 1].x, y1 = points[i - 1].y;
      const x2 = points[i].x, y2 = points[i].y;
      const dx = x2 - x1, dy = y2 - y1;
      segments.push({
        i,
        left: x1,
        top: y1,
        len: Math.round(Math.sqrt(dx * dx + dy * dy) * 10) / 10,
        angle: Math.round(Math.atan2(dy, dx) * 180 / Math.PI * 10) / 10
      });
    }

    // 目标体重：在可视范围内画虚线；超出范围则在右上角提示方向
    // （避免为了显示目标线把 Y 轴拉得过宽，导致曲线被压平）
    let targetLine = null;
    let targetHint = null;
    const tw = this.data.targetWeight ? Number(this.data.targetWeight) : null;
    if (tw) {
      const ty = ptY(tw);
      if (ty > padT && ty < padT + ch) {
        targetLine = { y: Math.round(ty * 10) / 10 };
      } else {
        targetHint = { text: (tw < wMin ? '↓ ' : '↑ ') + '目标 ' + tw.toFixed(1) + 'kg' };
      }
    }

    // X 轴日期标签（最多 5 个，均匀取）
    const labelCount = Math.min(5, n);
    const xLabels = [];
    for (let i = 0; i < labelCount; i++) {
      const idx = Math.round((n - 1) * (labelCount === 1 ? 0 : i / (labelCount - 1)));
      const d = data[idx].date || '';
      xLabels.push({
        i,
        x: points[idx].x,
        label: d.length >= 10 ? d.slice(5) : d
      });
    }

    this.setData({
      chart: {
        w, h, padL, padT,
        cw: Math.round(cw * 10) / 10,
        ch: Math.round(ch * 10) / 10,
        yTicks, points, segments, targetLine, targetHint, xLabels
      }
    });
  },

  // 去设置身体档案（空态引导）
  goSetupProfile() {
    wx.navigateTo({ url: '/pages/profile-setup/profile-setup' });
  }
});
