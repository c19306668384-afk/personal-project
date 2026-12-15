// 把菜谱食材量归一到「一人一餐」的合理范围
//   只读报告：node tools/plan/normalize-servings.js
//   回写种子：node tools/plan/normalize-servings.js --write（自动备份）
//
// 为什么要做这一步：
//   补库后按「克数×成分表」重算，腊肠焖饭算出 1096 千卡 —— 不是算法错了，是菜谱里
//   大米 150g + 腊肠 100g 本来就是 2~3 人份，而旧的 nutrition 却写的是一人份 520。
//   只改营养值不改份量，数据仍旧自相矛盾，而且单道菜 1096 千卡会直接撑爆算法的热量窗口。
//
// 规则：同一类食材合计超上限 → 该类内等比例缩到上限（保持菜谱自己的配比关系）
const path = require('path');
const fs = require('fs');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    .map((l) => JSON.parse(l.replace(/,\s*$/, '')));
}

const base = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed');
const recipeFile = path.join(base, 'recipes.json');
const recipes = readJsonLines(recipeFile);
const ingLib = readJsonLines(path.join(base, 'ingredients.json'));

// 食材库里是「调味品类」的不参与缩量：盐/酱油/孜然是味道，不是份量，跟着缩会把菜谱改淡
const condimentNames = new Set();
ingLib.forEach((i) => { if (i.category === 'condiment') condimentNames.add(i.name); });

// 一人一餐份量上限（克，生重/可食部）
const LIMIT = {
  grainDry: 80,     // 米、面、燕麦、藜麦、杂豆、面粉等干重主食
  tuber: 250,       // 土豆、红薯、紫薯、南瓜
  meat: 150,        // 禽畜肉、水产（减肥餐一餐 120~150g 足够）
  processed: 60,    // 腊肠等加工肉：高脂高钠，只能当配角
  tofu: 200,        // 豆腐
  veg: 300,         // 蔬菜
  oil: 8            // 烹调油
};

const GRAIN_DRY = ['大米', '糙米', '藜麦', '挂面', '全麦面粉', '燕麦片', '红豆', '全麦饼', '玉米粒'];
const TUBER = ['土豆', '红薯', '紫薯', '南瓜'];
const TOFU = ['老豆腐', '嫩豆腐', '豆腐'];
const OIL = ['橄榄油', '香油', '花生油'];
const PROCESSED = ['腊肠', '香肠', '培根', '火腿'];

function groupOf(name) {
  if (PROCESSED.includes(name)) return 'processed';
  if (OIL.includes(name)) return 'oil';
  if (TOFU.includes(name)) return 'tofu';
  if (TUBER.includes(name)) return 'tuber';
  if (GRAIN_DRY.includes(name)) return 'grainDry';
  return 'veg'; // 蔬菜、肉、水产在下面二次判断
}

const changed = [];
const next = recipes.map((r) => {
  const ings = (r.ingredients || []).map((i) => ({ ...i }));
  // 先把肉/水产挑出来（category 判断更准，但这里没有库引用，用黑名单法：非蔬菜非主食即蛋白类）
  const bucket = {};
  ings.forEach((i) => {
    if (i.unit === '个' || i.unit === '张') return; // 蛋、饼按个计，不参与重量归一
    if (condimentNames.has(i.name)) return;        // 调味料保持原量
    const g = groupOf(i.name);
    const key = (g === 'veg' && isProteinName(i.name)) ? 'meat' : g;
    // 存对象引用而不是下标：后面要直接改 amount，存下标会把数字当对象用（踩过）
    (bucket[key] = bucket[key] || []).push(i);
  });

  const notes = [];
  Object.keys(LIMIT).forEach((key) => {
    const idxs = bucket[key] || [];
    if (!idxs.length) return;
    const total = idxs.reduce((s, i) => s + Number(i.amount || 0), 0);
    if (total <= LIMIT[key]) return;
    const scale = LIMIT[key] / total;
    idxs.forEach((i) => {
      const old = i.amount;
      i.amount = Math.round(old * scale);
      notes.push(`${i.name} ${old}→${i.amount}g`);
    });
  });

  if (notes.length) changed.push({ _id: r._id, name: r.name, notes });
  return { ...r, ingredients: ings };
});

function isProteinName(n) {
  return ['鸡胸肉', '鸡腿', '鸡腿肉', '鸡翅', '鸡翅中', '牛腩', '牛肉', '瘦牛肉', '瘦猪肉', '瘦羊肉',
    '腊肠', '三文鱼', '鳕鱼', '龙利鱼', '虾仁', '虾', '金枪鱼'].includes(n);
}

console.log('需要缩量的菜：');
changed.forEach((c) => console.log(`  ${c._id} ${c.name}：${c.notes.join('、')}`));
console.log(`\n共 ${changed.length} / ${recipes.length} 道菜需要调整`);

if (!process.argv.includes('--write')) {
  console.log('（只读模式，未修改任何文件。确认后加 --write）');
  process.exit(0);
}

const backup = recipeFile.replace(/\.json$/, '.bak.json');
fs.copyFileSync(recipeFile, backup);
fs.writeFileSync(recipeFile, next.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`已回写食材量，备份在 ${path.basename(backup)}`);
