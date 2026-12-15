// 云函数入口：history（用户浏览历史读写）
// 按 openid + recipeId 记录，去重，每用户最多保留 MAX 条
// 集合：history（_id = openid__recipeId）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const MAX_HISTORY = 50; // 每用户最多保留 50 条浏览历史

function docId(openid, recipeId) {
  return openid + '__' + recipeId;
}

// 用 recipes 集合实时补全历史快照中缺失/过期的展示字段
// 场景：用户先浏览（当时食谱 img 为空），之后食谱补了图片 → 旧快照仍是无图状态
// 策略：快照字段优先，缺失（空字符串/undefined）时用 recipes 的实时值兜底
async function fillRecipeFields(list) {
  if (!list.length) return list;
  const ids = list.map((it) => it.recipeId).filter(Boolean);
  if (!ids.length) return list;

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

  try {
    // 记录浏览：upsert + 更新 viewedAt（去重）
    if (action === 'add') {
      if (!recipeId) return { code: -1, msg: '缺少 recipeId' };
      await db.collection('history').doc(docId(openid, recipeId)).set({
        data: {
          openid,
          recipeId,
          recipe: recipe || {},
          viewedAt: Date.now()
        }
      });

      // 控制条数：超过 MAX 则删除最旧的
      const countRes = await db.collection('history').where({ openid }).count();
      const over = countRes.total - MAX_HISTORY;
      if (over > 0) {
        const old = await db.collection('history')
          .where({ openid })
          .orderBy('viewedAt', 'asc')
          .limit(over)
          .get();
        const removeTasks = (old.data || []).map((r) => {
          try { return db.collection('history').doc(r._id).remove(); } catch (e) { return null; }
        });
        await Promise.all(removeTasks);
      }
      return { code: 0, msg: 'added' };
    }

    // 列出浏览历史（按时间倒序）
    // 快照可能过期（食谱后续补了 img），用 recipes 实时补全缺失字段
    if (action === 'list') {
      const res = await db.collection('history')
        .where({ openid })
        .orderBy('viewedAt', 'desc')
        .limit(50)
        .get();
      const merged = await fillRecipeFields(res.data || []);
      return { code: 0, data: merged };
    }

    // 统计当前用户浏览历史总数（用于「我的」页徽标）
    if (action === 'count') {
      const countRes = await db.collection('history').where({ openid }).count();
      return { code: 0, count: countRes.total || 0 };
    }

    // 清空历史
    if (action === 'clear') {
      const res = await db.collection('history').where({ openid }).remove();
      return { code: 0, msg: 'cleared', removed: res.stats && res.stats.removed };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    console.error('history 云函数错误：', err);
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};
