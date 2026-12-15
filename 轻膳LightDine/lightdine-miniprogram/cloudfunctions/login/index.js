// 云函数入口：login（微信登录）
// 用于获取 openid / unionid，作为用户唯一标识
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();

  return {
    openid: wxContext.OPENID,
    appid: wxContext.APPID,
    unionid: wxContext.UNIONID || '',
    // 补充：返回当前时间戳，便于前端记录登录时间
    timestamp: Date.now()
  };
};
