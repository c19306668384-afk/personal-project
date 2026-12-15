// 导出 r31~r100 的 _id / 厨具 / 菜名 / 主要食材，用于批量生图提示词
const fs = require('fs');
const path = require('path');

const seedDir = path.join(__dirname, '..', '..', 'lightdine-miniprogram', 'cloudfunctions', 'seed');
const lines = fs.readFileSync(path.join(seedDir, 'recipes.json'), 'utf8').trim().split(/\r?\n/).filter(Boolean);
const recipes = lines.map((l) => JSON.parse(l));

// 调味料不进画面提示词
const COND = new Set(['水', '生抽', '老抽', '蚝油', '盐', '黑胡椒', '白胡椒', '橄榄油', '食用油', '香油', '料酒', '醋', '糖', '蜂蜜', '淀粉', '孜然粉', '辣椒粉', '五香粉', '咖喱粉', '番茄酱', '沙拉酱', '黑胡椒酱', '蒜香粉', '椒盐']);

const out = recipes
  .filter((r) => {
    const n = parseInt(r._id.slice(1), 10);
    return n >= 31 && n <= 100;
  })
  .map((r) => {
    const ings = (r.ingredients || [])
      .filter((i) => i.name && !COND.has(i.name))
      .map((i) => i.name)
      .slice(0, 4)
      .join('、');
    return `${r._id}\t${r.tool}\t${r.name}\t${ings}`;
  });

fs.writeFileSync(path.join(__dirname, 'missing-imgs.tsv'), '\uFEFF' + out.join('\n'), 'utf8');
console.log('导出', out.length, '条 → tools/plan/missing-imgs.tsv');
console.log(out.join('\n'));
