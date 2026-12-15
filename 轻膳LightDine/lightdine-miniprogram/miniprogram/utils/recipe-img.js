// utils/recipe-img.js
// 收藏 / 历史 列表读的是「用户当时的快照」，早期快照里 img 为空，
// 展示会退化成 🍽️ 占位图，而新快照有图 → 同列表里图片不一致。
// 这里提供前端兜底：快照缺图时，按 recipeId 从食谱库实时补齐（带缓存，只请求一次）。

let _map = null;      // 全量食谱映射缓存：{ recipeId: recipe }
let _pending = null;  // 并发去重：多个列表同时补齐时只发一次请求

// 拉取全量食谱并建立 id -> 食谱 的映射（失败返回空对象，不阻断展示）
function fetchRecipeMap() {
  if (_map) return Promise.resolve(_map);
  if (_pending) return _pending;
  if (!wx.cloud) return Promise.resolve({});

  _pending = wx.cloud.callFunction({
    name: 'getRecipes',
    data: { tool: '', minCal: 0, maxCal: 99999, keyword: '', page: 0, size: 200 }
  }).then((res) => {
    const r = (res && res.result) || {};
    const map = {};
    if (r.code === 0 && r.data) {
      r.data.forEach((item) => {
        const id = item._id || item.id;
        if (id) map[id] = item;
      });
    }
    _map = map;
    _pending = null;
    return map;
  }).catch(() => {
    _pending = null;
    return {};
  });

  return _pending;
}

function liveCalories(live) {
  return live && live.nutrition && live.nutrition.energy != null ? live.nutrition.energy : 0;
}

function liveTag(live) {
  return (live && live.tags && live.tags[0]) || '';
}

// 补齐列表项：仅当某项的字段为空时，用食谱库实时值兜底
// items: [{ id, name, img, tool, tag, calories, ... }]
function fillMissing(items) {
  const list = items || [];
  if (!list.length) return Promise.resolve(list);
  // 只要有一项缺图（或菜名为默认值）就触发补齐
  const need = list.some((it) => !it.img);
  if (!need) return Promise.resolve(list);

  return fetchRecipeMap().then((map) => list.map((it) => {
    const live = map[it.id];
    if (!live) return it;
    return {
      ...it,
      name: it.name || live.name || '菜名',
      img: it.img || live.img || '',
      tool: it.tool || live.tool || '',
      tag: it.tag || liveTag(live),
      calories: it.calories || liveCalories(live)
    };
  }));
}

module.exports = { fetchRecipeMap, fillMissing };
