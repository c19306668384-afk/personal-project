// 云函数入口：addRecipeComment（食谱评论）
// 集合：recipes（评论内嵌在食谱文档的 comments 数组里）
//
// 为什么用「内嵌数组 + _.push」而不是单独建评论集合：
//   1) 详情页现有展示逻辑就是直接读 recipe.comments，沿用零改造成本
//   2) _.push 是原子追加：只动 comments 一个字段，既不会覆盖食谱其它字段，
//      也不会出现「多人同时评论互相覆盖」（doc().set() 整篇替换才会）
//   3) 不需要新增集合，省去去控制台建表的步骤
// 若以后评论量大到需要分页 / 我的评论 / 评论通知，再迁移到独立集合即可
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const DEFAULT_NICK = '轻膳用户';
const DEFAULT_AVATAR = '🥗';

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  if (!openid) return { code: -1, msg: '缺少 openid' };

  const { recipeId, content } = event;
  if (!recipeId) return { code: -1, msg: '缺少 recipeId' };

  const c = (content || '').trim();
  if (!c) return { code: -1, msg: '评论内容不能为空' };
  if (c.length > 200) return { code: -1, msg: '评论最多 200 字' };

  // UGC 内容必须过审（与社区发帖/评论同一口径）
  const check = await safeText(c, openid);
  if (!check.ok) return { code: -10, msg: '评论含违规信息，请修改后重试' };

  // 取用户在 profiles 里设置的昵称/头像，没设置就用默认身份
  const identity = await fetchIdentity(openid);
  const comment = {
    openid,
    content: c,
    nickname: identity.nickname,
    avatar: identity.avatar,
    createdAt: Date.now()
  };

  try {
    await db.collection('recipes').doc(recipeId).update({
      data: {
        comments: _.push([comment]),
        commentCount: _.inc(1)   // 顺带维护计数，方便列表页展示
      }
    });
  } catch (e) {
    // 兜底：seed 数据里 recipes 没有 comments 字段，_.push 对「不存在的字段」会失败。
    // 这里改成直接把 comments 设成只含这一条的数组（即该食谱的第一条评论）。
    try {
      await db.collection('recipes').doc(recipeId).update({
        data: { comments: [comment], commentCount: 1 }
      });
    } catch (e2) {
      console.error('写入食谱评论失败：', e, e2);
      return { code: -9, msg: '评论失败，请稍后重试' };
    }
  }

  return { code: 0, comment };
};

// 拉取用户在 profiles 集合里设置的自定义昵称/头像
async function fetchIdentity(openid) {
  try {
    const res = await db.collection('profiles').doc(openid).get();
    const p = res.data || {};
    return {
      nickname: (p.nickname && p.nickname.trim()) || DEFAULT_NICK,
      avatar: (p.avatar && p.avatar.trim()) || DEFAULT_AVATAR
    };
  } catch (e) {
    return { nickname: DEFAULT_NICK, avatar: DEFAULT_AVATAR };
  }
}

// 文本内容安全审核（v2），返回 { ok }
async function safeText(content, openid) {
  try {
    const r = await cloud.openapi.security.msgSecCheck({
      version: 2,
      scene: 2, // 评论
      openid,
      content
    });
    const suggest = r && r.result && r.result.suggest;
    return { ok: suggest === 'pass' };
  } catch (err) {
    // 系统级异常（如 61010）不阻塞用户，按通过处理并记日志
    console.warn('msgSecCheck 异常，按通过处理：', err && (err.errCode || err.errMsg || err));
    return { ok: true };
  }
}
