# -*- coding: utf-8 -*-
import pandas as pd
from openpyxl import load_workbook

xlsx = '评价数据表格_标签分析.xlsx'

# 列出所有工作表
wb = load_workbook(xlsx, read_only=True)
print('=== 工作表列表 ===')
for name in wb.sheetnames:
    ws = wb[name]
    print(f'  {name}: {ws.max_row} 行 x {ws.max_column} 列')
wb.close()

# 检查评价明细分析表
print('\n=== 评价明细分析表结构 ===')
df = pd.read_excel(xlsx, sheet_name='评价明细分析')
print('总行数:', len(df))
print('列名:', df.columns.tolist())
print('\n=== 前5条有分析结果的 ===')
for i, row in df.head(5).iterrows():
    print(f'\n--- 第{i+1}条 ---')
    print('  初评内容:', str(row['初评内容'])[:80])
    print('  好评标签(初评):', row.get('好评标签(初评)'))
    print('  差评标签(初评):', row.get('差评标签(初评)'))
    print('  使用场景(初评):', row.get('使用场景(初评)'))
    print('  追评内容:', str(row['追评内容'])[:80] if pd.notna(row['追评内容']) else '(空)')
    print('  好评标签(追评):', row.get('好评标签(追评)'))
    print('  差评标签(追评):', row.get('差评标签(追评)'))
    print('  使用场景(追评):', row.get('使用场景(追评)'))

# 统计各分析列非空数量
print('\n=== 各分析列命中条数 ===')
for col in ['好评标签(初评)', '差评标签(初评)', '使用场景(初评)', '好评标签(追评)', '差评标签(追评)', '使用场景(追评)']:
    if col in df.columns:
        non_empty = df[col].apply(lambda x: bool(str(x).strip()) if pd.notna(x) else False).sum()
        print(f'  {col}: {non_empty} 条有标注')

# 检查是否有空行（初评标签全空的）
all_empty = df.apply(lambda r: not any(
    bool(str(r.get(c, '')).strip()) if pd.notna(r.get(c, '')) else False
    for c in ['好评标签(初评)', '差评标签(初评)', '使用场景(初评)']
), axis=1).sum()
print(f'\n初评三项全空条数: {all_empty} (说明这些评论未匹配到任何标签)')
