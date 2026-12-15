// utils/time.js
// 相对时间格式化：社区帖子 / 评论、食谱评论统一用这一份，避免各处口径不一致。
// 规则与社区页原实现保持一致，另补「跨年显示年份」和「非法值返回空串」。

/**
 * 把时间戳转成「刚刚 / N 分钟前 / N 小时前 / N 天前 / X月X日」
 * @param {number|string} ts 毫秒时间戳（云函数里统一用 Date.now() 存）
 * @returns {string} 无时间戳返回 ''（WXML 里用 wx:if 判空，不占位）
 */
function fmtTime(ts) {
  const t = Number(ts);
  if (!t || isNaN(t)) return '';

  const diff = Date.now() - t;
  if (diff < 0) return '刚刚';            // 客户端时钟比服务端慢时兜底
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + ' 天前';

  const d = new Date(t);
  const now = new Date();
  // 跨年补上年份，否则「12月28日」会被误以为是今年
  return d.getFullYear() === now.getFullYear()
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

module.exports = { fmtTime };
