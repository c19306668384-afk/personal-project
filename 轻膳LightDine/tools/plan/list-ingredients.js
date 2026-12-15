// 列出 30 道菜用到的全部食材，并标出「食材库里有没有」
// 用法：node tools/plan/list-ingredients.js
const path = require('path');
const fs = require('fs');

function readJsonLines(p) {
  return fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    .map((l) => JSON.parse(l.replace(/,\s*$/, '')));
}

const base = path.resolve(__dirname, '../../lightdine-miniprogram/cloudfunctions/seed');
const recipes = readJsonLines(path.join(base, 'recipes.json'));
const ings = readJsonLines(path.join(base, 'ingredients.json'));

const known = new Set();
ings.forEach((i) => { known.add(i.name); (i.aliases || []).forEach((a) => known.add(a)); });

const map = new Map(); // name -> { units:Set, count, recipes:Set }
recipes.forEach((r) => {
  (r.ingredients || []).forEach((ing) => {
    const cur = map.get(ing.name) || { units: new Set(), count: 0, recipes: new Set() };
    cur.units.add(ing.unit || 'g');
    cur.count++;
    cur.recipes.add(r._id + ' ' + r.name);
    map.set(ing.name, cur);
  });
});

const miss = [];
const hit = [];
[...map.entries()].sort((a, b) => b[1].count - a[1].count).forEach(([name, v]) => {
  const line = `${name.padEnd(8, '　')} 单位:${[...v.units].join('/')} 用在${v.count}处  ${v.recipes.size > 3 ? '' : [...v.recipes].slice(0, 3).join('、')}`;
  (known.has(name) ? hit : miss).push(line);
});

console.log(`【食材库已有】${hit.length} 种`);
hit.forEach((l) => console.log('  ✔ ' + l));
console.log('');
console.log(`【食材库缺失】${miss.length} 种 —— 需要补进 ingredients.json`);
miss.forEach((l) => console.log('  ✘ ' + l));
console.log('');
console.log(`食材库现有 ${ings.length} 条，菜谱共用到 ${map.size} 种，覆盖率 ${(hit.length / map.size * 100).toFixed(0)}%`);
