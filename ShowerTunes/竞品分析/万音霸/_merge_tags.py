# -*- coding: utf-8 -*-
"""
整合初评与追评的好评/差评标签：
- 好评标签(整合) = 初评好评 ∪ 追评好评（按标签去重，保留出现顺序）
- 差评标签(整合) = 初评差评 ∪ 追评差评（按标签去重，保留出现顺序）
- 使用场景(整合) = 初评场景 ∪ 追评场景（按标签去重，保留出现顺序）
在原 Excel 上新增 sheet「评价明细分析_整合」，保留原始分列，并追加整合列。
"""
import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

SRC = '评价数据表格_标签分析.xlsx'
OUT = '评价数据表格_标签分析.xlsx'  # 直接在原文件追加 sheet

def split_tags(val):
    if pd.isna(val):
        return []
    s = str(val).strip()
    if not s or s == 'nan':
        return []
    return [t for t in s.split('、') if t]

def merge_keep_order(*lists):
    seen = []
    for lst in lists:
        for t in lst:
            if t not in seen:
                seen.append(t)
    return seen

print('读取数据...')
df = pd.read_excel(SRC, sheet_name='评价明细分析')
print(f'共 {len(df)} 条记录')

# 计算整合列
df['好评标签(整合)'] = [
    '、'.join(merge_keep_order(split_tags(a), split_tags(b)))
    for a, b in zip(df['好评标签(初评)'], df['好评标签(追评)'])
]
df['差评标签(整合)'] = [
    '、'.join(merge_keep_order(split_tags(a), split_tags(b)))
    for a, b in zip(df['差评标签(初评)'], df['差评标签(追评)'])
]
df['使用场景(整合)'] = [
    '、'.join(merge_keep_order(split_tags(a), split_tags(b)))
    for a, b in zip(df['使用场景(初评)'], df['使用场景(追评)'])
]

# 统计整合后每个标签的条数（按"任一评论命中该标签"计）
def count_tag(series, tag):
    return sum(1 for v in series if tag in split_tags(v))

print('\n=== 整合后好评标签统计 ===')
for t in sorted(set(sum([split_tags(v) for v in df['好评标签(整合)']], []))):
    print(f'  {t}: {count_tag(df["好评标签(整合)"], t)}')

print('\n=== 整合后差评标签统计 ===')
for t in sorted(set(sum([split_tags(v) for v in df['差评标签(整合)']], []))):
    print(f'  {t}: {count_tag(df["差评标签(整合)"], t)}')

# ============ 写入 Excel ============
print('\n写入 Excel...')
wb = load_workbook(SRC)

# 如果 sheet 已存在则删除重建
if '评价明细分析_整合' in wb.sheetnames:
    del wb['评价明细分析_整合']
ws = wb.create_sheet('评价明细分析_整合')

# 列定义：原始信息 + 原始分列标签 + 整合标签
main_cols = [
    '序号', '用户昵称', '评价时间', 'SKU', '初评内容', '追评内容',
    '好评标签(初评)', '差评标签(初评)', '使用场景(初评)',
    '好评标签(追评)', '差评标签(追评)', '使用场景(追评)',
    '好评标签(整合)', '差评标签(整合)', '使用场景(整合)',
]

# 样式
header_font = Font(name='微软雅黑', bold=True, color='FFFFFF', size=11)
header_fill_main = PatternFill('solid', start_color='37474F')
header_fill_pos_merge = PatternFill('solid', start_color='1B5E20')  # 深绿
header_fill_neg_merge = PatternFill('solid', start_color='B71C1C')  # 深红
header_fill_sce_merge = PatternFill('solid', start_color='0D47A1')  # 深蓝
cell_font = Font(name='微软雅黑', size=10)
thin = Side(border_style='thin', color='B0BEC5')
border = Border(left=thin, right=thin, top=thin, bottom=thin)
wrap = Alignment(wrap_text=True, vertical='center')
center = Alignment(horizontal='center', vertical='center', wrap_text=True)

# 表头
for c, name in enumerate(main_cols, 1):
    cell = ws.cell(row=1, column=c, value=name)
    cell.font = header_font
    if name in ('好评标签(整合)',):
        cell.fill = header_fill_pos_merge
    elif name in ('差评标签(整合)',):
        cell.fill = header_fill_neg_merge
    elif name in ('使用场景(整合)',):
        cell.fill = header_fill_sce_merge
    elif '好评' in name:
        cell.fill = PatternFill('solid', start_color='2E7D32')
    elif '差评' in name:
        cell.fill = PatternFill('solid', start_color='C62828')
    elif '场景' in name:
        cell.fill = PatternFill('solid', start_color='1565C0')
    else:
        cell.fill = header_fill_main
    cell.alignment = center
    cell.border = border

# 数据行
for r_idx, (_, row) in enumerate(df[main_cols].iterrows(), 2):
    for c, col in enumerate(main_cols, 1):
        val = row[col]
        if pd.isna(val) or str(val).strip() in ('', 'nan'):
            v = None
        else:
            v = str(val)
        cell = ws.cell(row=r_idx, column=c, value=v)
        cell.font = cell_font
        cell.alignment = wrap
        cell.border = border
        # 整合列底色加深突出
        if col == '好评标签(整合)':
            cell.fill = PatternFill('solid', start_color='C8E6C9')
        elif col == '差评标签(整合)':
            cell.fill = PatternFill('solid', start_color='FFCDD2')
        elif col == '使用场景(整合)':
            cell.fill = PatternFill('solid', start_color='BBDEFB')
        elif c in (7, 10):
            cell.fill = PatternFill('solid', start_color='E8F5E9')
        elif c in (8, 11):
            cell.fill = PatternFill('solid', start_color='FFEBEE')
        elif c in (9, 12):
            cell.fill = PatternFill('solid', start_color='E3F2FD')

# 列宽
widths = [6, 12, 14, 38, 45, 35, 22, 20, 16, 22, 20, 16, 26, 22, 18]
for i, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = w
ws.freeze_panes = 'G2'

# ============ 追加整合标签汇总表 ============
if '整合标签汇总' in wb.sheetnames:
    del wb['整合标签汇总']
ws_sum = wb.create_sheet('整合标签汇总')

# 好评标签整合汇总
def build_summary(series, label):
    tags = []
    for v in series:
        tags.extend(split_tags(v))
    from collections import Counter
    cnt = Counter(tags)
    return [(t, c) for t, c in cnt.most_common()]

pos_summary = build_summary(df['好评标签(整合)'], '好评')
neg_summary = build_summary(df['差评标签(整合)'], '差评')

# 好评部分
ws_sum.cell(row=1, column=1, value='好评标签整合汇总').font = Font(name='微软雅黑', bold=True, size=13, color='1B5E20')
for c, h in enumerate(['标签名称', '整合后命中条数'], 1):
    cell = ws_sum.cell(row=2, column=c, value=h)
    cell.font = header_font
    cell.fill = PatternFill('solid', start_color='1B5E20')
    cell.alignment = center
    cell.border = border
r = 3
for name, cnt in pos_summary:
    ws_sum.cell(row=r, column=1, value=name).font = cell_font
    ws_sum.cell(row=r, column=1).alignment = wrap
    ws_sum.cell(row=r, column=1).border = border
    ws_sum.cell(row=r, column=2, value=cnt).font = cell_font
    ws_sum.cell(row=r, column=2).alignment = center
    ws_sum.cell(row=r, column=2).border = border
    r += 1
pos_end = r

# 空行
r += 1
# 差评部分
ws_sum.cell(row=r, column=1, value='差评标签整合汇总').font = Font(name='微软雅黑', bold=True, size=13, color='B71C1C')
r += 1
for c, h in enumerate(['标签名称', '整合后命中条数'], 1):
    cell = ws_sum.cell(row=r, column=c, value=h)
    cell.font = header_font
    cell.fill = PatternFill('solid', start_color='B71C1C')
    cell.alignment = center
    cell.border = border
r += 1
for name, cnt in neg_summary:
    ws_sum.cell(row=r, column=1, value=name).font = cell_font
    ws_sum.cell(row=r, column=1).alignment = wrap
    ws_sum.cell(row=r, column=1).border = border
    ws_sum.cell(row=r, column=2, value=cnt).font = cell_font
    ws_sum.cell(row=r, column=2).alignment = center
    ws_sum.cell(row=r, column=2).border = border
    r += 1

ws_sum.column_dimensions['A'].width = 24
ws_sum.column_dimensions['B'].width = 18
ws_sum.freeze_panes = 'A3'

wb.save(OUT)
print(f'\n完成！已保存到 {OUT}')
print(f'新增 sheet: 评价明细分析_整合, 整合标签汇总')
