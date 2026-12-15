// 云函数入口：favorites（用户收藏读写）
// 按 openid + recipeId 持久化收藏，recipeId 作 _id 去重
// 集合：favorites（_id = openid__recipeId，保证每用户每食谱唯一）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

// 组合主键：openid + recipeId，避免不同用户同 recipeId 冲突
function docId(openid, recipeId) {
  return openid + '__' + recipeId;
}

// 用 recipes 集合实时补全收藏快照中缺失/过期的展示字段
// 场景：用户先收藏（当时食谱 img 为空），之后食谱补了图片 → 旧快照仍是无图状态
// 策略：快照字段优先，缺失（空字符串/undefined）时用 recipes 的实时值兜底
async function fillRecipeFields(list) {
  if (!list.length) return list;
  const ids = list.map((it) => it.recipeId).filter(Boolean);
  if (!ids.length) return list;

  // 批量拉取对应食谱（_id in 查询）
  const map = {};
  try {
    const rRes = await db.collection('recipes')
      .where({ _id: _.in(ids) })
      .limit(100)
      .get();
    (rRes.data || []).forEach((r) => { map[r._id] = r; });
  } catch (e) {
    // 拉取失败则原样返回快照，不影响列表展示
    return list;
  }

  return list.map((it) => {
    const snap = it.recipe || {};
    const live = map[it.recipeId] || {};
    // 空值兜底：快照里为空字符串/undefined 的字段，用实时数据补
    const pick = (key, fallback) => {
      const v = snap[key];
      if (v !== undefined && v !== null && v !== '') return v;
      return live[key] !== undefined ? live[key] : (fallback !== undefined ? fallback : '');
    };
    return {
      ...it,
      recipe: {
        ...snap,
        name: pick('name', '菜名'),
        img: pick('img'),
        tool: pick('tool'),
        tag: pick('tag'),
        calories: pick('calories', 0)
      }
    };
  });
}

exports.main = async (event, context) => {
  const { action, recipeId, recipe } = event;

  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  if (!openid) return { code: -1, msg: '缺少 openid' };
  if (!recipeId && action !== 'list' && action !== 'count') return { code: -1, msg: '缺少 recipeId' };

  try {
    // 收藏：upsert（不存在创建，存在则更新快照与时间）
    if (action === 'add') {
      const data = {
        openid,
        recipeId,
        // 食谱快照（前端传入，便于列表页直接展示，无需再查 recipes）
        recipe: recipe || {},
        favoritedAt: Date.now()
      };
      await db.collection('favorites').doc(docId(openid, recipeId)).set({ data });
      return { code: 0, msg: 'added' };
    }

    // 取消收藏
    if (action === 'remove') {
      try {
        await db.collection('favorites').doc(docId(openid, recipeId)).remove();
      } catch (e) {
        // 记录不存在也视为成功
      }
      return { code: 0, msg: 'removed' };
    }

    // 检查是否已收藏
    if (action === 'check') {
      try {
        const res = await db.collection('favorites').doc(docId(openid, recipeId)).get();
        return { code: 0, favorited: !!res.data };
      } catch (e) {
        return { code: 0, favorited: false };
      }
    }

    // 列出当前用户全部收藏（按收藏时间倒序）
    // 注意：快照可能过期（如食谱后续补了 img / 改了营养数据），
    //       这里用 recipes 集合实时补全缺失字段，避免旧收藏显示占位图
    if (action === 'list') {
      const res = await db.collection('favorites')
        .where({ openid })
        .orderBy('favoritedAt', 'desc')
        .limit(100)
        .get();
      const list = res.data || [];
      const merged = await fillRecipeFields(list);
      return { code: 0, data: merged };
    }

    // 统计当前用户收藏总数（用于「我的」页徽标，不拉全量数据）
    if (action === 'count') {
      const countRes = await db.collection('favorites').where({ openid }).count();
      return { code: 0, count: countRes.total || 0 };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    console.error('favorites 云函数错误：', err);
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};
