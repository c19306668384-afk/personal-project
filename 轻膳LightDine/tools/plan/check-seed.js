// seed 种子数据体检：数量 / 配图 / 营养 / 角色 / 食材覆盖 / _id 连续性
//
// 用法：node tools/plan/check-seed.js
//
// 什么时候跑：改完 seed/*.json（扩菜、改食材）之后、提交部署之前，
//             用来确认「没有 0 营养的菜」「没有指向不存在图的菜」「食材没缺条」。
//
// ⚠️ 两个容易踩的字段事实：
//   1. seed 的 json 是 JSON Lines（每行一个独立对象），不能 JSON.parse 整个文件
//   2. 单菜营养字段名是 energy / protein / carb / fat，不是 calories
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../../lightdine-miniprogram');
const base = path.join(root, 'cloudfunctions/seed');
const imgDir = path.join(root, 'miniprogram/images/recipes');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

const rs = readJsonLines(path.join(base, 'recipes.json'));
const ing = readJsonLines(path.join(base, 'ingredients.json'));
const files = fs.existsSync(imgDir) ? fs.readdirSync(imgDir) : [];

const problems = [];

console.log('=== 菜谱 ===');
console.log('总数:', rs.length, '| 食材库:', ing.length, '| 本地配图:', files.length);

// --- 配图 ---
const withImg = rs.filter((r) => r.img);
console.log('有 img:', withImg.length, '| 无 img:', rs.length - withImg.length);
const missing = withImg.filter((r) => files.indexOf(path.basename(r.img)) < 0);
if (missing.length) {
  problems.push(`${missing.length} 道菜的 img 指向本地不存在的图：${missing.slice(0, 10).map((r) => r._id).join(',')}`);
}

// --- 营养 ---
const bad = rs.filter(function (r) {
  const n = r.nutrition;
  return !n || !(n.energy || n.calories);
});
if (bad.length) {
  problems.push(`${bad.length} 道菜营养缺失/为 0：${bad.slice(0, 10).map((r) => r._id + ' ' + r.name).join(' | ')}`);
}
const cals = rs.map(function (r) { return (r.nutrition || {}).energy || (r.nutrition || {}).calories || 0; });
console.log('热量 min:', Math.min.apply(null, cals), 'max:', Math.max.apply(null, cals),
  'avg:', Math.round(cals.reduce((a, b) => a + b, 0) / cals.length));

// --- 厨具 / 角色分布 ---
const tools = {};
rs.forEach(function (r) { tools[r.tool] = (tools[r.tool] || 0) + 1; });
console.log('厨具分布:', JSON.stringify(tools));

// --- 食材覆盖 ---
const byName = {};
ing.forEach(function (i) {
  byName[i.name] = true;
  (i.aliases || []).forEach(function (a) { byName[a] = true; });
});
const notFound = new Set();
rs.forEach(function (r) {
  (r.ingredients || []).forEach(function (x) {
    if (!byName[x.name]) notFound.add(x.name);
  });
});
console.log('菜谱里查不到成分的食材:', notFound.size, notFound.size ? '→ ' + Array.from(notFound).slice(0, 20).join('、') : '');
if (notFound.size) problems.push(`${notFound.size} 种食材不在库里：${Array.from(notFound).slice(0, 20).join('、')}`);

// --- _id ---
const ids = rs.map((r) => r._id);
const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
if (dup.length) problems.push(`_id 重复：${dup.join(',')}`);
const nums = ids.map((s) => Number(String(s).replace(/^r/, ''))).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
const gaps = nums[nums.length - 1] - nums[0] + 1 - nums.length;
console.log('_id 范围: r' + nums[0] + ' ~ r' + nums[nums.length - 1], '| 缺号:', gaps);
if (gaps) problems.push(`_id 有 ${gaps} 个缺号（不影响运行，但会让编号不连续）`);

// --- 结论 ---
console.log('\n=== 结论 ===');
if (!problems.length) {
  console.log('✅ 全部检查通过' + (rs.length - withImg.length ? `（注意：${rs.length - withImg.length} 道菜无配图，前端会显示 🍽️ 占位）` : ''));
} else {
  console.log(`❌ ${problems.length} 类问题：`);
  problems.forEach((p) => console.log('  - ' + p));
}
