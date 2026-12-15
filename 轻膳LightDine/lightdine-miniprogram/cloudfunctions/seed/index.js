// 云函数入口：seed（数据初始化）
// 用途：把 seed 目录下 categories.json / ingredients.json / recipes.json 的数据
//       以「云函数程序化写入」的方式插入云数据库，
//       彻底绕开「云开发控制台→数据库→导入」这条不稳定通道（常见报错 ECONNRESET）。
//
// 调用方式（前端 wx.cloud.callFunction 或云开发控制台「云端测试」）：
//   wx.cloud.callFunction({
//     name: 'seed',
//     data: { collection: 'ingredients' }   // 可选：categories | ingredients | recipes | community | 'all'
//   });
//
// 注意：
//   - 默认 collection = 'all'，会依次插入 categories、ingredients、recipes、community。
//   - 默认不删除已有数据，只做「插入」。若需先清空，传 { reset: true }。
//     ⚠️ reset:true 会清空整个集合，谨慎使用。
//   - 集合必须已存在（请在云开发控制台先手动创建 categories / ingredients / recipes / community-posts）。

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

// 读取并解析同目录下的 JSON Lines 文件（每行一个独立 JSON 对象）
function loadJsonLines(fileName) {
  const fs = require('fs');
  const path = require('path');
  const filePath = path.join(__dirname, fileName);
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const docs = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue; // 跳过空行
    docs.push(JSON.parse(trimmed));
  }
  return docs;
}

// 批量写入，每次 add 一批（云数据库单次 add 上限一般支持一次性多文档）
async function insertCollection(collectionName, docs, reset) {
  const col = db.collection(collectionName);
  if (reset) {
    // 清空整个集合（危险操作，仅当显式 reset:true 才执行）
    const countRes = await col.count();
    const total = countRes.total;
    // 云数据库单次 remove 默认一次删 100 条，需要循环删
    const BATCH = 100;
    let removed = 0;
    while (removed < total) {
      const res = await col.where({ _id: db.command.exists(true) }).limit(BATCH).remove();
      removed += res.stats.removed || 0;
      if (!res.stats.removed) break;
    }
  }
  let inserted = 0;
  // 云数据库 collection.add() 单次只接收一个文档对象，多文档需逐条 add。
  // 为保证速度且不触发并发限制，按小批次并发写入。
  const CONCURRENCY = 20;
  for (let i = 0; i < docs.length; i += CONCURRENCY) {
    const chunk = docs.slice(i, i + CONCURRENCY);
    const tasks = chunk.map((doc) => col.add({ data: doc }));
    const res = await Promise.all(tasks);
    inserted += res.length;
  }
  return inserted;
}

exports.main = async (event) => {
  const target = (event && event.collection) || 'all';
  const reset = !!(event && event.reset);
  const result = { success: true, collections: {} };

  const CATEGORIES = 'categories';
  const INGREDIENTS = 'ingredients';
  const RECIPES = 'recipes';
  const COMMUNITY = 'community';

  const categoriesDocs = loadJsonLines('categories.json');
  const ingredientsDocs = loadJsonLines('ingredients.json');
  const recipesDocs = loadJsonLines('recipes.json');
  const communityDocs = buildCommunitySeed();

  if (target === 'all' || target === CATEGORIES) {
    const n = await insertCollection(CATEGORIES, categoriesDocs, reset);
    result.collections[CATEGORIES] = { inserted: n };
  }

  if (target === 'all' || target === INGREDIENTS) {
    const n = await insertCollection(INGREDIENTS, ingredientsDocs, reset);
    result.collections[INGREDIENTS] = { inserted: n };
  }

  if (target === 'all' || target === RECIPES) {
    const n = await insertCollection(RECIPES, recipesDocs, reset);
    result.collections[RECIPES] = { inserted: n };
  }

  if (target === 'all' || target === COMMUNITY) {
    // 写入 community-posts 集合
    const n = await insertCollection('community-posts', communityDocs, reset);
    result.collections['community-posts'] = { inserted: n };
  }

  return result;
};

// 构建社区官方种子帖（isOfficial=true 标记，供前端识别）
function buildCommunitySeed() {
  const now = Date.now();
  const seeds = [
    {
      openid: 'official',
      nickname: '轻膳小助手',
      avatar: '🌱',
      content: '欢迎来到轻膳社区！这里可以分享你的减脂餐作品、交流食谱心得、记录每天的小进步。发帖请遵守社区规范，违规内容将被删除。',
      images: [],
      likeCount: 88,
      commentCount: 6,
      isOfficial: true,
      createdAt: now - 86400000 * 3
    },
    {
      openid: 'official',
      nickname: '轻膳小助手',
      avatar: '🌱',
      content: '【减脂小贴士】蛋白质是减脂期的关键，每公斤体重建议摄入 1.2~1.6g 蛋白质。鸡胸肉、鸡蛋、豆腐、希腊酸奶都是优质来源，搭配蔬菜和粗粮更扛饿。',
      images: [],
      likeCount: 156,
      commentCount: 12,
      isOfficial: true,
      createdAt: now - 86400000 * 2
    },
    {
      openid: 'official',
      nickname: '轻膳小助手',
      avatar: '🌱',
      content: '【工具推荐】空气炸锅真的是减脂神器！无油也能做出酥脆口感，鸡米花、烤蔬菜、烤鱼排都超方便。你最爱用哪个工具做减脂餐？',
      images: [],
      likeCount: 94,
      commentCount: 18,
      isOfficial: true,
      createdAt: now - 86400000
    },
    {
      openid: 'official',
      nickname: '轻膳小助手',
      avatar: '🌱',
      content: '【本周话题】你的「作弊餐」会选择什么？适度放松有助于长期坚持，但记得控制份量哦~ 欢迎在评论区分享你的小确幸。',
      images: [],
      likeCount: 67,
      commentCount: 23,
      isOfficial: true,
      createdAt: now - 3600000 * 6
    }
  ];
  return seeds;
}
