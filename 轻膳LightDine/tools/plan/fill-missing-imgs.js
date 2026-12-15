// 给 img 为空的菜谱补 img 字段：/images/recipes/{_id}.jpg（前提是本地图存在）
const fs = require('fs');
const path = require('path');

const seedFile = path.join(__dirname, '..', '..', 'lightdine-miniprogram', 'cloudfunctions', 'seed', 'recipes.json');
const imgDir = path.join(__dirname, '..', '..', 'lightdine-miniprogram', 'miniprogram', 'images', 'recipes');

const lines = fs.readFileSync(seedFile, 'utf8').trim().split(/\r?\n/).filter(Boolean);
let filled = 0, skipped = 0;

const out = lines.map((l) => {
  const r = JSON.parse(l);
  if (!r.img) {
    const f = path.join(imgDir, r._id + '.jpg');
    if (fs.existsSync(f)) {
      r.img = '/images/recipes/' + r._id + '.jpg';
      filled++;
    } else {
      skipped++;
    }
  }
  return JSON.stringify(r);
});

fs.writeFileSync(seedFile, out.join('\n') + '\n', 'utf8');
console.log('补 img 字段:', filled, '张 | 无图跳过:', skipped);

// 复核
const check = fs.readFileSync(seedFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
const noImg = check.filter((r) => !r.img);
console.log('复核: 总数', check.length, '| 仍无 img:', noImg.length);
