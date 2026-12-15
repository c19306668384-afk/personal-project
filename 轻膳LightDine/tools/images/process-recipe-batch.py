# -*- coding: utf-8 -*-
# 把 recipes-batch 里的 70 张生成图映射到 r31~r100，统一处理成 320x320 jpg
import os, sys
from PIL import Image

BATCH = r'd:\project\menu_app\generated-images\recipes-batch'
DEST  = r'd:\project\menu_app\lightdine-miniprogram\miniprogram\images\recipes'

# 前缀（生成文件名开头）→ 菜谱 _id
MAPPING = {
    'Grilled_black_pepper_chicken_b': 'r31',
    'Air_fried_garlic_shrimp': 'r32',
    'Roasted_corn_segments': 'r33',
    'Roasted_mushrooms': 'r34',
    'A_cup_with_chicken_meatballs': 'r35',
    'Lemon_cod_fillet': 'r36',
    'Banana_oatmeal_crisps': 'r37',
    'Cumin_roasted_cauliflower_flor': 'r38',
    'Roasted_sweet_potato_cubes': 'r39',
    'Garlic_roasted_chicken_drumsti': 'r40',
    'Pumpkin_yogurt_parfait_cup': 'r41',
    'Overnight_oat_and_soy_milk_cup': 'r42',
    'Steamed_sweet_potato_halves': 'r43',
    'Spinach_egg_custard': 'r44',
    'Creamy_mashed_potatoes': 'r45',
    'Steamed_cauliflower_florets': 'r46',
    'Purple_sweet_potato_oatmeal_bo': 'r47',
    'Steamed_egg_with_shrimp': 'r48',
    'Creamy_vegetable_soup': 'r49',
    'Overnight_oats_cup_topped': 'r50',
    'Steamed_tofu_with_shrimp': 'r51',
    'Steamed_salmon_fillet_with_asp': 'r52',
    'Steamed_egg_custard_with_mushr': 'r53',
    'Steamed_pumpkin_and_chicken_bo': 'r54',
    'Steamed_corn_segments_and_carr': 'r55',
    'Purple_sweet_potato_yogurt_cup': 'r56',
    'Steamed_white_fish_fillet_with': 'r57',
    'Steamed_sliced_chicken_breast': 'r58',
    'Pumpkin_steamed_egg_custard': 'r59',
    'Steamed_shrimp_egg_dumplings': 'r60',
    'Colorful_chicken_skewers': 'r61',
    'Garlic_shrimp_with_broccoli': 'r62',
    'Tuna_and_asparagus_plate': 'r63',
    'Black_pepper_beef_cubes': 'r64',
    'Purple_sweet_potato_crisps': 'r65',
    'Roasted_chicken_breast_with_mu': 'r66',
    'Lemon_basa_fish_fillet': 'r67',
    'Whole_wheat_vegetable_flatbrea': 'r68',
    'Chicken_meatball_and_bell_pepp': 'r69',
    'Baked_apple_slices': 'r70',
    'Chicken_and_vegetable_congee': 'r71',
    'Purple_sweet_potato_rice': 'r72',
    'Shiitake_mushroom_chicken_rice': 'r73',
    'Tomato_egg_rice_bowl': 'r74',
    'Purple_sweet_potato_oatmeal_po': 'r75',
    'Carrot_and_corn_rice': 'r76',
    'Beef_and_potato_rice': 'r77',
    'Red_bean_brown_rice': 'r78',
    'Pumpkin_chicken_rice': 'r79',
    'Vegetable_egg_fried_rice': 'r80',
    'Tomato_fish_soup': 'r81',
    'Chicken_noodle_soup': 'r82',
    'Tuna_vegetable_soup': 'r83',
    'Mushroom_chicken_soup': 'r84',
    'Tomato_tofu_soup': 'r85',
    'Chicken_meatball_vegetable_sou': 'r86',
    'Pumpkin_tofu_creamy_soup': 'r87',
    'Spinach_noodle_soup': 'r88',
    'Shiitake_mushroom_soup': 'r89',
    'Seaweed_tofu_soup': 'r90',
    'Stir_fried_beef_with_onion': 'r91',
    'Pan_seared_salmon_fillet': 'r92',
    'Stir_fried_diced_chicken': 'r93',
    'Stir_fried_spinach_with_eggs': 'r94',
    'Scrambled_eggs_with_tomato': 'r95',
    'Garlic_shrimp_with_asparagus': 'r96',
    'Pan_fried_tofu_slices': 'r97',
    'Whole_wheat_egg_wrap': 'r98',
    'Tuna_corn_salad': 'r99',
    'Quinoa_chicken_bowl': 'r100',
}

pngs = sorted(f for f in os.listdir(BATCH) if f.lower().endswith('.png'))
print('生成目录 png 数:', len(pngs))

# 先做唯一性校验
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

# 统一处理
total = 0
for f in pngs:
    rid = [rid for p, rid in MAPPING.items() if f.startswith(p)][0]
    src = os.path.join(BATCH, f)
    img = Image.open(src).convert('RGB')
    img = img.resize((320, 320), Image.LANCZOS)
    out = os.path.join(DEST, rid + '.jpg')
    img.save(out, 'JPEG', quality=78, optimize=True)
    total += 1

print('已写入 %d 张 → %s' % (total, DEST))
