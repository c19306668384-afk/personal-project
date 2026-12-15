// 云函数入口：profile（用户身体档案读写）
// 按 openid 持久化用户身体档案（6 必选 + 4 可选字段）
// 集合：profiles（主键 = openid）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

// 允许保存的字段白名单（防止前端传无关字段污染）
// nickname/avatar：社区发帖/评论用的展示身份（wx.getUserProfile 已受限，自定义昵称替代）
const ALLOWED_FIELDS = [
  'gender', 'height', 'weight', 'age', 'goal', 'activity',
  'target',
  'dietPreference', 'allergies', 'foodPreference', 'targetWeight',
  'nickname', 'avatar'
];

exports.main = async (event, context) => {
  const { action, openid } = event;

  // 优先用微信上下文 openid，前端传入仅作备用校验
  const wxContext = cloud.getWXContext();
  const realOpenid = wxContext.OPENID || openid;

  if (!realOpenid) {
    return { code: -1, msg: '缺少 openid' };
  }

  try {
    if (action === 'get') {
      const res = await db.collection('profiles').doc(realOpenid).get();
      return { code: 0, data: res.data };
    }

    if (action === 'save') {
      const profile = event.profile || {};
      // 只保留白名单字段
      const clean = {};
      ALLOWED_FIELDS.forEach((k) => {
        if (profile[k] !== undefined && profile[k] !== null && profile[k] !== '') {
          clean[k] = profile[k];
        }
      });
      if (!clean.target) {
        return { code: -2, msg: '缺少热量目标 target' };
      }

      // ===== 合并式保存 =====
      // 修复：原来 doc(openid).set(clean) 是整篇替换，只提交部分字段时
      // 会把库里其他字段（饮食偏好/过敏原/食材偏好/昵称头像）一并抹掉，
      // 导致「重新设置身体档案后偏好被迫重设」。
      // 改为：先读旧档（不存在则视为空），本次提交的字段覆盖同名旧值，
      // 未提交的字段保留旧值，再整篇写回。
      // 清空语义不受影响：前端传空数组（如 allergies: []）依然会覆盖旧值。
      let oldData = null;
      try {
        const old = await db.collection('profiles').doc(realOpenid).get();
        oldData = old && old.data;
      } catch (e) { /* 记录不存在 → 全新创建 */ }

      const existing = {};
      let createdAt = null;
      if (oldData) {
        createdAt = oldData.createdAt || null;
        ALLOWED_FIELDS.forEach((k) => {
          if (oldData[k] !== undefined && oldData[k] !== null && oldData[k] !== '') {
            existing[k] = oldData[k];
          }
        });
      }

      const merged = Object.assign({}, existing, clean);
      merged.openid = realOpenid;
      merged.updatedAt = Date.now();
      merged.createdAt = createdAt || Date.now();

      await db.collection('profiles').doc(realOpenid).set({ data: merged });
      return { code: 0, msg: 'saved' };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    // get 时记录不存在会抛错 → 视为无档案
    if (action === 'get' && err && (err.errCode === -1 || /not exist|document.get:fail/i.test(err.errMsg || ''))) {
      return { code: 0, data: null };
    }
    console.error('profile 云函数错误：', err);
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};
