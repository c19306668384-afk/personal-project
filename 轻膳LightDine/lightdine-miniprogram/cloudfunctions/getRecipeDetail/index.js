// 云函数入口：getRecipeDetail（获取单个食谱详情）
// 入参：event.id 食谱 _id（如 "r1"）
// 返回：{ code: 0, data: recipe } 或 { code: -1, message }
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const { id = '' } = event;
  if (!id) {
    return { code: -1, message: '缺少食谱 id' };
  }

  try {
    const res = await db.collection('recipes').doc(id).get();
    return { code: 0, data: res.data };
  } catch (e) {
    return { code: -1, message: e.message };
  }
};
