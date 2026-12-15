# -*- coding: utf-8 -*-
import pandas as pd

xlsx = '评价数据表格_标签分析.xlsx'
df = pd.read_excel(xlsx, sheet_name='评价明细分析')

# 找出初评三项全空的行
def is_empty_tag(val):
    if pd.isna(val):
        return True
    s = str(val).strip()
    return s == '' or s == 'nan'

empty_mask = df.apply(lambda r: all(
    is_empty_tag(r.get(c, '')) for c in ['好评标签(初评)', '差评标签(初评)', '使用场景(初评)']
), axis=1)
empty_rows = df[empty_mask]

with open('_check_empty_output.txt', 'w', encoding='utf-8') as f:
    f.write(f'未匹配标签的评论数: {len(empty_rows)}\n')
    f.write(f'初评内容非空但未匹配: {empty_rows["初评内容"].notna().sum()}\n\n')

    non_null_empty = empty_rows[empty_rows['初评内容'].notna()]
    f.write(f'=== 非空但未匹配的评论样例(80条) ===\n')
    for i, txt in enumerate(non_null_empty['初评内容'].tolist()[:80]):
        f.write(f'{i+1}. {str(txt)[:150]}\n')

    lengths = non_null_empty['初评内容'].apply(lambda x: len(str(x)))
    f.write(f'\n=== 评论长度统计 ===\n')
    f.write(f'平均长度: {lengths.mean():.1f}\n')
    f.write(f'最短: {lengths.min()}, 最长: {lengths.max()}\n')
    f.write(f'长度<=5: {(lengths<=5).sum()}\n')
    f.write(f'长度<=10: {(lengths<=10).sum()}\n')
    f.write(f'长度<=20: {(lengths<=20).sum()}\n')
    f.write(f'长度>20: {(lengths>20).sum()}\n')
