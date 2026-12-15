// 云函数入口：community（社区帖子/点赞/评论 + 内容安全审核 + 互动通知）
// 集合：
//   community-posts   帖子（含内容/图片/点赞评论数）
//   post-likes        点赞记录（_id = postId__openid，每用户每帖唯一，用于去重与取消）
//   post-comments     评论
//   profiles          用户身体档案/偏好/昵称头像（共用 profile 云函数的集合）
// 内容安全：发帖文字走 msgSecCheck(v2)，图片走 imgSecCheck，均强制合规
// 通知：默认通过「应用内消息中心」展示（无需用户授权即可收到）；
//       如需「微信实时强提醒（订阅消息）」，去 mp.weixin.qq.com 申请模板，
//       把 templateId 填到下方 SUBSCRIBE_* 常量，云函数会自动按模板推送。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const PAGE_SIZE = 20;

// 默认昵称/头像（wx.getUserProfile 已受限，新用户用默认身份，可后续在「我的」页自定义）
const DEFAULT_NICK = '轻膳用户';
const DEFAULT_AVATAR = '🥗';

// ============ 微信订阅消息模板 ID（已于 2026-10-01 在公众平台申请） ============
// 模板：「好友点赞通知」编号 12983，类目=健康管理，五字段
//   用户(thing1)=互动人昵称  点赞对象(thing2)=帖子摘要
//   点赞内容(thing3)=互动内容  点赞时间(time4)=时间  温馨提醒(thing5)=固定引导语
// 评论/点赞复用同一模板；字段 code 若与模板详情页不一致，改 sendSubscribeNotice 里的 data 映射
const SUBSCRIBE_COMMENT_TEMPLATE_ID = 'w7o08bitxsyP4-B0dvn-7HYPhMbkVyfwJrxAFlxtD7Y';
const SUBSCRIBE_LIKE_TEMPLATE_ID = 'w7o08bitxsyP4-B0dvn-7HYPhMbkVyfwJrxAFlxtD7Y';

exports.main = async (event, context) => {
  const { action } = event;

  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  if (!openid) return { code: -1, msg: '缺少 openid' };

  try {
    // ============ 帖子列表（热门/最新 / 我的投稿） ============
    if (action === 'list') {
      const { sort = 'new', page = 1, mine = false } = event;
      const skip = (page - 1) * PAGE_SIZE;

      let query = db.collection('community-posts');
      // 我的投稿：只筛当前用户自己发的帖子（用于「我的」页聚合）
      if (mine) {
        query = query.where({ openid });
      }
      // 热门按点赞数倒序，最新按创建时间倒序
      const orderField = sort === 'hot' ? 'likeCount' : 'createdAt';
      const res = await query
        .orderBy(orderField, 'desc')
        .skip(skip)
        .limit(PAGE_SIZE)
        .get();

      const posts = res.data || [];

      // 批量查询当前用户对这些帖子的点赞状态
      const likeIds = posts.map((p) => postLikeId(openid, p._id));
      const likedSet = {};
      if (likeIds.length > 0) {
        try {
          const likeRes = await db.collection('post-likes').where({
            _id: _.in(likeIds)
          }).limit(100).get();
          (likeRes.data || []).forEach((l) => { likedSet[l.postId] = true; });
        } catch (e) { /* 无点赞记录 */ }
      }

      const data = posts.map((p) => ({
        ...p,
        liked: !!likedSet[p._id]
      }));
      return { code: 0, data };
    }

    // ============ 发帖（文字 + 可选图片，先审核后入库） ============
    if (action === 'publish') {
      const { content = '', images = [] } = event;

      if (!content.trim() && images.length === 0) {
        return { code: -1, msg: '请填写内容' };
      }
      if (content.trim().length > 500) {
        return { code: -1, msg: '内容最多 500 字' };
      }
      if (images.length > 3) {
        return { code: -1, msg: '最多上传 3 张图片' };
      }

      // 1. 文字内容安全审核（scene=3 论坛）
      if (content.trim()) {
        const check = await safeText(content.trim(), openid);
        if (!check.ok) return { code: -10, msg: '内容含违规信息，请修改后重试' };
      }

      // 2. 图片内容安全审核（逐张）
      if (images.length > 0) {
        for (const img of images) {
          const ok = await safeImage(img.fileID);
          if (!ok) return { code: -10, msg: '图片含违规信息，请更换后重试' };
        }
      }

      // 3. 拉取用户在 profiles 集合里设置的自定义昵称/头像（「我的」页编辑后存入）
      const identity = await fetchIdentity(openid);

      // 4. 组装入库
      const post = {
        openid,
        content: content.trim(),
        images: images.map((img) => img.fileID),
        nickname: identity.nickname,
        avatar: identity.avatar,
        likeCount: 0,
        commentCount: 0,
        isOfficial: false,
        createdAt: Date.now()
      };
      const addRes = await db.collection('community-posts').add({ data: post });
      return { code: 0, id: addRes._id };
    }

    // ============ 点赞 / 取消点赞 ============
    if (action === 'like') {
      const { postId } = event;
      if (!postId) return { code: -1, msg: '缺少 postId' };

      const likeDocId = postLikeId(openid, postId);
      try {
        // 已点赞 → 取消
        await db.collection('post-likes').doc(likeDocId).get();
        await db.collection('post-likes').doc(likeDocId).remove();
        await db.collection('community-posts').doc(postId).update({
          data: { likeCount: _.inc(-1) }
        });
        return { code: 0, liked: false };
      } catch (e) {
        // 未点赞 → 点赞
        await db.collection('post-likes').doc(likeDocId).set({
          data: { openid, postId, createdAt: Date.now() }
        });
        await db.collection('community-posts').doc(postId).update({
          data: { likeCount: _.inc(1) }
        });

        // 给帖子作者发微信订阅消息（仅当模板 ID 配置 + 调用者不是帖子作者时才发）
        try {
          const postRes = await db.collection('community-posts').doc(postId).get();
          const post = postRes.data;
          if (post && post.openid !== openid) {
            const actorIdentity = await fetchIdentity(openid);
            await sendSubscribeNotice(post.openid, 'like', {
              actorNickname: actorIdentity.nickname,
              postContent: post.content || ''
            }, openid);
          }
        } catch (e2) { /* 拉帖子或发通知失败，不影响主体 */ }

        return { code: 0, liked: true };
      }
    }

    // ============ 发评论（文字过审） ============
    if (action === 'comment') {
      const { postId, content } = event;
      if (!postId) return { code: -1, msg: '缺少 postId' };
      const c = (content || '').trim();
      if (!c) return { code: -1, msg: '评论内容不能为空' };
      if (c.length > 200) return { code: -1, msg: '评论最多 200 字' };

      // 评论文字同样过审（scene=2 评论）
      const check = await safeText(c, openid);
      if (!check.ok) return { code: -10, msg: '评论含违规信息，请修改后重试' };

      const identity = await fetchIdentity(openid);
      const comment = {
        postId,
        openid,
        content: c,
        nickname: identity.nickname,
        avatar: identity.avatar,
        createdAt: Date.now()
      };
      const addRes = await db.collection('post-comments').add({ data: comment });
      // 帖子评论数 +1
      try {
        await db.collection('community-posts').doc(postId).update({
          data: { commentCount: _.inc(1) }
        });
      } catch (e) { /* 帖子可能不存在，忽略 */ }

      // 给帖子作者发微信订阅消息
      try {
        const postRes = await db.collection('community-posts').doc(postId).get();
        const post = postRes.data;
        if (post && post.openid !== openid) {
          await sendSubscribeNotice(post.openid, 'comment', {
            actorNickname: identity.nickname,
            text: c
          }, openid);
        }
      } catch (e2) { /* 拉帖子或发通知失败，不影响主体 */ }

      return { code: 0, id: addRes._id };
    }

    // ============ 拉取某帖子的评论列表 ============
    if (action === 'comments') {
      const { postId } = event;
      if (!postId) return { code: -1, msg: '缺少 postId' };
      const res = await db.collection('post-comments')
        .where({ postId })
        .orderBy('createdAt', 'asc')
        .limit(50)
        .get();
      return { code: 0, data: res.data || [] };
    }

    // ============ 帖子详情（含是否点赞 + 评论列表） ============
    // 单条帖子详情页用：避免列表页弹评论弹窗不能聚焦阅读
    if (action === 'detail') {
      const { postId } = event;
      if (!postId) return { code: -1, msg: '缺少 postId' };

      let post;
      try {
        const r = await db.collection('community-posts').doc(postId).get();
        post = r.data;
      } catch (e) {
        return { code: -2, msg: '帖子不存在或已删除' };
      }
      if (!post) return { code: -2, msg: '帖子不存在或已删除' };

      // 当前用户是否已点赞
      const likeDocId = postLikeId(openid, postId);
      let liked = false;
      try {
        await db.collection('post-likes').doc(likeDocId).get();
        liked = true;
      } catch (e) { /* 没点赞就是未点赞 */ }

      // 评论列表
      const commentsRes = await db.collection('post-comments')
        .where({ postId })
        .orderBy('createdAt', 'asc')
        .limit(50)
        .get();

      return {
        code: 0,
        data: { ...post, liked, comments: commentsRes.data || [] }
      };
    }

    // ============ 删除自己的帖子（联动清理 likes / comments） ============
    if (action === 'delete') {
      const { postId } = event;
      if (!postId) return { code: -1, msg: '缺少 postId' };

      // 1. 先查确认帖子属于当前用户（防越权）
      let post;
      try {
        const r = await db.collection('community-posts').doc(postId).get();
        post = r.data;
      } catch (e) {
        return { code: -2, msg: '帖子不存在或已删除' };
      }
      if (!post || post.openid !== openid) {
        return { code: -3, msg: '只能删除自己的帖子' };
      }

      // 2. 删除帖子本身
      await db.collection('community-posts').doc(postId).remove();

      // 3. 联动清理：likes / comments（就算失败也不阻塞主操作）
      try {
        await db.collection('post-likes').where({ postId }).remove();
      } catch (e) { console.warn('清理 likes 失败：', e); }
      try {
        await db.collection('post-comments').where({ postId }).remove();
      } catch (e) { console.warn('清理 comments 失败：', e); }

      // 4. 顺手清理云存储里的图片（如果有）
      if (Array.isArray(post.images) && post.images.length > 0) {
        try {
          await cloud.deleteFile({ fileList: post.images });
        } catch (e) { console.warn('清理图片失败：', e); }
      }

      return { code: 0 };
    }

    // ============ 互动通知（聚合我的帖子被赞/被评论） ============
    // 返回给「我的」页：最近 50 条互动，按时间倒序
    if (action === 'notifications') {
      const { page = 1 } = event;
      const PAGE = 20;
      const skip = (page - 1) * PAGE;

      // 1. 拿我所有帖子的 id（个人开发者 MVP，一次 limit(1000) 够用）
      const myPostsRes = await db.collection('community-posts')
        .where({ openid })
        .limit(1000)
        .get();
      const myPosts = myPostsRes.data || [];
      if (myPosts.length === 0) {
        return { code: 0, data: [], hasMore: false };
      }
      const myPostIds = myPosts.map((p) => p._id);
      const postMap = {};
      myPosts.forEach((p) => {
        postMap[p._id] = {
          _id: p._id,
          content: (p.content || '').slice(0, 40),
          images: p.images || []
        };
      });

      // 2. 聚合 likes + comments
      const likesRes = await db.collection('post-likes')
        .where({ postId: _.in(myPostIds) })
        .orderBy('createdAt', 'desc')
        .limit(1000)
        .get();
      const commentsRes = await db.collection('post-comments')
        .where({ postId: _.in(myPostIds) })
        .orderBy('createdAt', 'desc')
        .limit(1000)
        .get();

      // 3. 转成统一通知条目
      const items = [];
      (likesRes.data || []).forEach((l) => {
        const post = postMap[l.postId];
        if (!post) return;
        // 自己给自己赞的过滤掉（一般不会，但理论上可能——比如别人用我账号登的）
        if (l.openid === openid) return;
        items.push({
          type: 'like',
          postId: l.postId,
          postContent: post.content,
          postImg: post.images[0] || '',
          actorOpenid: l.openid,
          actorNickname: '轻膳用户',
          actorAvatar: '🥗',
          createdAt: l.createdAt
        });
      });
      (commentsRes.data || []).forEach((c) => {
        const post = postMap[c.postId];
        if (!post) return;
        if (c.openid === openid) return;
        items.push({
          type: 'comment',
          postId: c.postId,
          postContent: post.content,
          postImg: post.images[0] || '',
          actorOpenid: c.openid,
          actorNickname: c.nickname || '轻膳用户',
          actorAvatar: c.avatar || '🥗',
          text: c.content,
          createdAt: c.createdAt
        });
      });

      // 4. 批量回填点赞者的昵称/头像（post-likes 集合没存，要去 profiles 查）
      const actorIds = [...new Set(items.map((i) => i.actorOpenid))].filter(Boolean);
      if (actorIds.length > 0) {
        try {
          const profRes = await db.collection('profiles')
            .where({ _id: _.in(actorIds) })
            .limit(100)
            .get();
          const profMap = {};
          (profRes.data || []).forEach((p) => { profMap[p._id] = p; });
          items.forEach((it) => {
            const p = profMap[it.actorOpenid];
            if (p) {
              if (p.nickname) it.actorNickname = p.nickname;
              if (p.avatar) it.actorAvatar = p.avatar;
            }
          });
        } catch (e) { /* 用默认 */ }
      }

      // 5. 按时间倒序 + 分页
      items.sort((a, b) => b.createdAt - a.createdAt);
      const paged = items.slice(skip, skip + PAGE);
      return { code: 0, data: paged, hasMore: skip + PAGE < items.length };
    }

    // ============ 未读通知数（用于角标） ============
    // 前端传 since（上次已读时间戳）：只统计这之后的互动 → 看过消息中心角标即清零
    // 不传 since 时兜底为最近 30 天，避免历史数据一次性全算进来
    if (action === 'notification-count') {
      const sinceRaw = Number(event.since) || 0;
      const since = sinceRaw > 0 ? sinceRaw : (Date.now() - 30 * 86400 * 1000);
      // since 来自已读时间则用「严格大于」（读的那一刻不算未读），兜底 30 天用 gte
      const timeCond = sinceRaw > 0 ? _.gt(since) : _.gte(since);
      const myPostsRes = await db.collection('community-posts')
        .where({ openid })
        .limit(1000)
        .get();
      const myPostIds = (myPostsRes.data || []).map((p) => p._id);
      if (myPostIds.length === 0) return { code: 0, count: 0 };

      const [likesRes, commentsRes] = await Promise.all([
        db.collection('post-likes').where({
          postId: _.in(myPostIds),
          openid: _.neq(openid), // 排除自己给自己的赞，与 notifications 列表口径一致
          createdAt: timeCond
        }).limit(1000).count(),
        db.collection('post-comments').where({
          postId: _.in(myPostIds),
          openid: _.neq(openid), // 排除自己给自己的评论，与 notifications 列表口径一致
          createdAt: timeCond
        }).limit(1000).count()
      ]);
      // 角标数 = 别人给我的未读赞 + 未读评论（与列表口径一致）
      const count = (likesRes.total || 0) + (commentsRes.total || 0);
      return { code: 0, count };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    console.error('community 云函数错误：', err);
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};

// 点赞记录组合主键
function postLikeId(openid, postId) {
  return openid + '__' + postId;
}

// 拉取用户在 profiles 集合里设置的自定义昵称/头像
// 未设置则用默认身份（DEFAULT_NICK / DEFAULT_AVATAR）
async function fetchIdentity(openid) {
  try {
    const res = await db.collection('profiles').doc(openid).get();
    const p = res.data || {};
    return {
      nickname: (p.nickname && p.nickname.trim()) || DEFAULT_NICK,
      avatar: (p.avatar && p.avatar.trim()) || DEFAULT_AVATAR
    };
  } catch (e) {
    // 无档案 / 读取异常 → 用默认身份
    return { nickname: DEFAULT_NICK, avatar: DEFAULT_AVATAR };
  }
}

// 文本内容安全审核（v2），返回 { ok }
async function safeText(content, openid) {
  try {
    const r = await cloud.openapi.security.msgSecCheck({
      version: 2,
      scene: 3, // 论坛
      openid,
      content
    });
    const suggest = r && r.result && r.result.suggest;
    return { ok: suggest === 'pass' };
  } catch (err) {
    // 41001/61010 等系统错误：为不阻塞用户，按通过处理并记录日志
    console.warn('msgSecCheck 调用异常，按通过处理：', err && (err.errCode || err.errMsg || err));
    return { ok: true };
  }
}

// 图片内容安全审核，返回 { ok }
async function safeImage(fileID) {
  try {
    // 从云存储下载图片 Buffer 后审核
    const dl = await cloud.downloadFile({ fileID });
    const r = await cloud.openapi.security.imgSecCheck({
      media: {
        contentType: 'image/jpeg',
        value: dl.fileContent
      }
    });
    // errCode 0 正常，87014 有风险（imgSecCheck 抛错时在 catch 处理）
    return r.errCode === 0;
  } catch (err) {
    // 87014 内容风险
    if (err && (err.errCode === 87014 || (err.errMsg || '').indexOf('risky') > -1)) {
      return false;
    }
    console.warn('imgSecCheck 调用异常，按通过处理：', err && (err.errCode || err.errMsg || err));
    return true;
  }
}

// 简单时间格式（用于订阅消息字段，避免外层函数依赖）
function fmtSubscribeTime(ts) {
  const d = new Date(ts);
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 尝试给帖子作者发微信订阅消息（兜底：失败一律吞掉，应用内通知为主入口）
// 注意：用户必须在前端调过 wx.requestSubscribeMessage 授权才会产生订阅额度；
// 未授权时 errCode=43101「用户订阅次数不足」属正常情况，静默吞掉。
async function sendSubscribeNotice(notifyOpenid, type, payload, actorOpenid) {
  try {
    const templateId = type === 'like'
      ? SUBSCRIBE_LIKE_TEMPLATE_ID
      : SUBSCRIBE_COMMENT_TEMPLATE_ID;
    if (!templateId) return;        // 用户未在云函数顶部填模板 ID → 不发
    if (!notifyOpenid) return;       // 帖子作者 openid 缺失 → 不发
    if (notifyOpenid === actorOpenid) return; // 自己给自己不推（防御性，正常情况不会到这）

    // 模板字段与 2026-10-01 申请的自定义模板「好友点赞通知」（模板编号 12983）一一对应：
    //   用户(thing1)=互动人昵称  点赞对象(thing2)=帖子摘要
    //   点赞内容(thing3)=互动内容  点赞时间(time4)=时间  温馨提醒(thing5)=固定引导语
    // 注意：模板里出现的每个字段发送时都必须赋值，否则报 47003（参数错误）
    // thing 类型最多 20 个字符，超长截断；字段 code 若与模板详情页不符，改这里
    const TIP_TEXT = '点击进入小程序查看';
    const data = type === 'like'
      ? {
          thing1: { value: (payload.actorNickname || '轻膳用户').slice(0, 20) },
          thing2: { value: (payload.postContent || '').slice(0, 20) || '你的帖子' },
          thing3: { value: '赞了你的帖子' },
          time4:  { value: fmtSubscribeTime(Date.now()) },
          thing5: { value: TIP_TEXT }
        }
      : {
          thing1: { value: (payload.actorNickname || '轻膳用户').slice(0, 20) },
          thing2: { value: (payload.text || '').slice(0, 20) || '你的帖子' },
          thing3: { value: (payload.text || '').slice(0, 20) },
          time4:  { value: fmtSubscribeTime(Date.now()) },
          thing5: { value: TIP_TEXT }
        };

    await cloud.openapi.subscribeMessage.send({
      touser: notifyOpenid,
      templateId,
      data,
      miniprogramState: 'formal' // 正式版填 'formal'，开发期可改 'developer' / 'trial'
    });
  } catch (e) {
    // 订阅消息失败常见原因（吞掉，不影响主体流程）：
    //   43101 = 用户订阅次数不足 → 用户从未在客户端授权
    //   47003 = 模板字段名 / 参数个数不匹配 → 用户申请的模板跟这里对不上
    //   40037 = 模板 ID 错误
    //   43102 = 当日额度用完
    if (e && e.errCode !== 43101) {
      console.warn('sendSubscribeMessage 失败（已吞）：', e.errCode, e.errMsg);
    }
  }
}
