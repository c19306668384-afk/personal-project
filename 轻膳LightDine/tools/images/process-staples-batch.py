# -*- coding: utf-8 -*-
# 把 staples-batch 里的 20 张主食新图映射到 r101~r120，统一处理成 320x320 jpg
# 与 process-recipe-batch.py 同规格：320x320 / quality 78 / optimize
import os, sys
from PIL import Image

BATCH = r'd:\project\menu_app\generated-images\staples-batch'
DEST  = r'd:\project\menu_app\lightdine-miniprogram\miniprogram\images\recipes'

# 前缀（生成文件名开头）→ 菜谱 _id
MAPPING = {
    'Plain_white_rice_bowl':   'r101',  # 电饭煲白米饭
    'Brown_rice_bowl':         'r102',  # 电饭煲糙米饭
    'Quinoa_rice_bowl':        'r103',  # 电饭煲藜麦米饭
    'Red_bean_rice_bowl':      'r104',  # 电饭煲红豆米饭
    'Clear_soup_noodles':      'r105',  # 电煮锅清汤面
    'Soy_sauce_noodles':       'r106',  # 电煮锅阳春面
    'Tomato_noodle_soup':      'r107',  # 电煮锅番茄挂面
    'Steamed_wheat_bun':       'r108',  # 蒸锅全麦馒头
    'Steamed_potato_cubes':    'r109',  # 蒸锅土豆块
    'Steamed_purple_potato':   'r110',  # 蒸锅紫薯
    'White_rice_bowl':         'r111',  # 微波炉白米饭
    'Oat_porridge_bowl':       'r112',  # 微波炉燕麦粥
    'Baked_sweet_potato':      'r113',  # 微波炉烤红薯
    'Toasted_wheat_bread':     'r114',  # 烤箱全麦面包片
    'Roasted_potato_wedges':   'r115',  # 烤箱香草土豆角
    'Baked_wheat_bun_slices':  'r116',  # 烤箱全麦馒头片
    'Fried_sweet_potato_fries':'r117',  # 空气炸锅红薯条
    'Cumin_potato_cubes':      'r118',  # 空气炸锅孜然土豆块
    'Scallion_oil_noodle':     'r119',  # 平底锅葱油拌面
    'Wheat_flatbread':         'r120',  # 平底锅全麦薄饼
}

pngs = sorted(f for f in os.listdir(BATCH) if f.lower().endswith('.png'))
print('生成目录 png 数:', len(pngs))

# 唯一性校验：每个文件只能命中一个前缀，每个 _id 只能被一张图占用
used = {}
errors = []
for f in pngs:
    matches = [rid for p, rid in MAPPING.items() if f.startswith(p)]
    if len(matches) == 1:
        rid = matches[0]
        if rid in used:
            errors.append('重复映射 %s: %s 与 %s' % (rid, used[rid], f))
        else:
            used[rid] = f
    elif len(matches) == 0:
        errors.append('无匹配: ' + f)
    else:
        errors.append('多匹配 %s: %s' % (f, matches))

missing = sorted(set(MAPPING.values()) - set(used.keys()))
if errors or missing:
    print('!! 校验失败')
    for e in errors:
        print('  -', e)
    if missing:
        print('  - 缺:', missing)
    sys.exit(1)
print('映射唯一性校验通过，共', len(used), '张')

sizes = []
for f in pngs:
    rid = [rid for p, rid in MAPPING.items() if f.startswith(p)][0]
    src = os.path.join(BATCH, f)
    img = Image.open(src).convert('RGB')
    img = img.resize((320, 320), Image.LANCZOS)
    out = os.path.join(DEST, rid + '.jpg')
    img.save(out, 'JPEG', quality=78, optimize=True)
    sizes.append(os.path.getsize(out))

print('已写入 %d 张 → %s' % (len(pngs), DEST))
print('平均体积 %.1f KB，合计 %.0f KB' % (sum(sizes) / len(sizes) / 1024, sum(sizes) / 1024))
