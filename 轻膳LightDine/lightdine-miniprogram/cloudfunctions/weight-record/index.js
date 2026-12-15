// 云函数入口：weight-record（用户体重记录读写）
// 按 openid + 日期记录，每天一条，重复记录同一天则覆盖当天体重
// 集合：weight-records（_id = openid__date）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

function docId(openid, date) {
  return openid + '__' + date;
}

exports.main = async (event, context) => {
  const { action, date, weight } = event;

  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  if (!openid) return { code: -1, msg: '缺少 openid' };

  try {
    // 记录/覆盖某一天的体重
    if (action === 'add') {
      if (!date) return { code: -1, msg: '缺少 date' };
      const w = Number(weight);
      if (!(w > 20 && w < 300)) {
        return { code: -1, msg: '体重需在 20~300 kg 之间' };
      }
      await db.collection('weight-records').doc(docId(openid, date)).set({
        data: {
          openid,
          date,
          weight: Math.round(w * 10) / 10, // 保留 1 位小数
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
      });
      return { code: 0, msg: 'saved' };
    }

    // 列出全部体重记录（按日期倒序，最新在前）
    if (action === 'list') {
      const res = await db.collection('weight-records')
        .where({ openid })
        .orderBy('date', 'desc')
        .limit(1000)
        .get();
      return { code: 0, data: res.data || [] };
    }

    // 删除某一天记录
    if (action === 'remove') {
      if (!date) return { code: -1, msg: '缺少 date' };
      try {
        await db.collection('weight-records').doc(docId(openid, date)).remove();
      } catch (e) { /* 不存在也视为成功 */ }
      return { code: 0, msg: 'removed' };
    }

    return { code: -3, msg: '未知 action' };
  } catch (err) {
    console.error('weight-record 云函数错误：', err);
    return { code: -9, msg: err && err.errMsg ? err.errMsg : '服务器错误' };
  }
};
