// 合并新菜谱到主种子：recipes.json + recipes.new.json → recipes.json
//
// 用法：
//   node tools/plan/merge-recipes.js          只校验，不写
//   node tools/plan/merge-recipes.js --write  校验通过后合并回写（自动备份）
//
// 为什么单独一个脚本：
//   扩库时新菜的 nutrition 一律填 0，由 calc-recipe-nutrition.js 统一算，
//   所以「写新菜」和「算营养」必须解耦，否则容易把没算过的 0 当成真值灌进云端。
const path = require('path');
const fs = require('fs');

const base = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed');
const mainFile = path.join(base, 'recipes.json');
const newFile = path.join(base, 'recipes.new.json');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    .map((l) => JSON.parse(l.replace(/,\s*$/, '')));
}

const main = readJsonLines(mainFile);
const ingList = readJsonLines(path.join(base, 'ingredients.json'));
const byName = {};
ingList.forEach((i) => {
  byName[i.name] = i;
  (i.aliases || []).forEach((a) => { byName[a] = i; });
});

let added = [];
if (fs.existsSync(newFile)) {
  added = readJsonLines(newFile);
} else {
  console.log('（没有 recipes.new.json，无需合并）');
  process.exit(0);
}

// ===== 校验 =====
const problems = [];
const seen = {};
main.concat(added).forEach((r) => {
  if (seen[r._id]) problems.push(`_id 重复：${r._id}（${seen[r._id]} 与 ${r.name}）`);
  else seen[r._id] = r.name;
});

['name', 'tool', 'toolEn', 'time', 'description', 'ingredients', 'steps', 'tags'].forEach((f) => {
  added.forEach((r) => {
    if (!r[f] || (Array.isArray(r[f]) && !r[f].length)) problems.push(`${r._id} ${r.name}：缺字段 ${f}`);
  });
});

const mainNames = {};
main.forEach((r) => { mainNames[r.name] = r._id; });
added.forEach((r) => {
  if (mainNames[r.name]) problems.push(`菜名重复：${r.name}（${mainNames[r.name]} 与 ${r._id}）`);
});

// 单位合法性：个/张 必须在 PIECE_G 表里，否则换算成 0 克
const PIECE_G = { '鸡蛋': 50, '柠檬': 60, '全麦饼': 40 };
added.forEach((r) => {
  (r.ingredients || []).forEach((ing) => {
    const u = (ing.unit || 'g').trim();
    if (!byName[ing.name]) problems.push(`${r._id} ${r.name}：食材不在库里「${ing.name}」`);
    if (u === '个' || u === '张') {
      if (!PIECE_G[ing.name]) problems.push(`${r._id} ${r.name}：${ing.name} 用「${u}」但没有克重换算表，会算成 0 克`);
    }
  });
});

// 概览
const byTool = {};
added.forEach((r) => { byTool[r.toolEn] = (byTool[r.toolEn] || 0) + 1; });
console.log(`现有 ${main.length} 道 + 新增 ${added.length} 道 = ${main.length + added.length} 道`);
console.log('新增按厨具分布：' + Object.entries(byTool).map(([k, v]) => `${k} ${v}`).join(' / '));
console.log(`带图 ${main.filter((r) => r.img).length + added.filter((r) => r.img).length} 道，无图（走 🍽️ 占位）${added.filter((r) => !r.img).length} 道`);

if (problems.length) {
  console.log(`\n❌ 发现 ${problems.length} 个问题，未写入：`);
  problems.forEach((p) => console.log('  - ' + p));
  process.exit(1);
}
console.log('\n✅ 校验通过');

if (!process.argv.includes('--write')) {
  console.log('（只读模式。加 --write 合并回 recipes.json）');
  process.exit(0);
}

// ===== 回写 =====
const merged = {};
main.concat(added).forEach((r) => { merged[r._id] = r; });
const list = Object.keys(merged)
  .map((k) => Number(k.replace(/^r/, '')))
  .filter((n) => Number.isFinite(n))
  .sort((a, b) => a - b)
  .map((n) => merged['r' + n]);

const backup = mainFile.replace(/\.json$/, '.premerge.json');
fs.copyFileSync(mainFile, backup);
fs.writeFileSync(mainFile, list.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`\n已合并回写 ${list.length} 道菜。合并前备份：${path.basename(backup)}`);
console.log('下一步：node tools/plan/calc-recipe-nutrition.js --write  重算营养值');