// 云函数入口：getRecipes（获取食谱列表）
// 支持按工具、热量范围筛选，支持分页
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const {
    tool = '',      // 工具筛选：airfryer / microwave / oven / ricecooker / steamer / pan / pot
    minCal = 0,     // 热量下限
    maxCal = 99999, // 热量上限
    keyword = '',   // 关键词（菜名/食材）
    page = 0,       // 页码
    size = 10       // 每页条数
  } = event;

  try {
    const _ = db.command;
    const conditions = [];

    // 工具筛选：前端统一传英文 key（如 pan/airfryer），recipe 数据的 toolEn 字段存英文 key
    if (tool) conditions.push({ toolEn: tool });
    // 热量范围
    conditions.push({ 'nutrition.energy': _.gte(minCal).and(_.lte(maxCal)) });
    // 注意：keyword（菜名/食材名）过滤改由前端本地完成。
    // 原因：云数据库 RegExp 对「数组内对象字段（ingredients.name）」的匹配不稳定，
    // 且 and 中嵌套 or 组合易出兼容性问题；前端 JS 的 includes 匹配 100% 可靠且数据量可控。
    // 此处只按工具/热量/分页取数，前端再对 name / ingredients.name 做关键词过滤。

    // 多个条件用 and 组合；只有一个条件时直接用该条件对象
    const query = conditions.length > 1 ? _.and(conditions) : conditions[0];

    const countRes = await db.collection('recipes').where(query).count();
    const res = await db.collection('recipes')
      .where(query)
      .skip(page * size)
      .limit(size)
      .get();

    return {
      code: 0,
      data: res.data,
      total: countRes.total,
      page,
      size
    };
  } catch (e) {
    return { code: -1, message: e.message };
  }
};
