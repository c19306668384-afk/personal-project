# -*- coding: utf-8 -*-
"""最终验证：检查典型评论的标注准确性"""
import pandas as pd

xlsx = '评价数据表格_标签分析.xlsx'
df = pd.read_excel(xlsx, sheet_name='评价明细分析')

# 选取之前验证中出问题的评论行进行二次检查
test_rows = [
    # 行号(从1开始的序号列), 期望好评标签, 期望差评标签
    (1, ['音质出色', '性价比高', '功能齐全'], []),  # "可以兩顆串連 音效還行"
    (2, ['音质出色', '外观好看', '手感舒适', '便携轻便', '操作简单', '包装精美', '值得推荐/回购'], []),  # "包装精美完好..."
    (3, ['音质出色', '续航持久', '外观好看', '手感舒适', '防水防尘'], []),  # "买来放阳台..."
    (5, ['音质出色', '物流快', '服务好'], []),  # "音质超乎想象..."
    # 短评验证
    # "该用户未填写评价内容" -> 系统默认好评
    # "音质很好" -> 音质出色 + 整体好评
    # "不错" -> 整体好评
    # "好" -> 整体好评
    # "一般" -> 整体差评
]

with open('_final_verify.txt', 'w', encoding='utf-8') as f:
    f.write('=== 逐行验证(随机20条) ===\n\n')
    # 随机抽样验证
    sample = df.sample(n=20, random_state=42)
    for i, row in sample.iterrows():
        init_txt = str(row['初评内容'])[:80] if pd.notna(row['初评内容']) else '(空)'
        f.write(f'#{row["序号"]} 初评: {init_txt}\n')
        for col in ['好评标签(初评)', '差评标签(初评)', '使用场景(初评)']:
            val = str(row[col]) if pd.notna(row[col]) else '(空)'
            f.write(f'  {col}: {val}\n')
        f.write('\n')
    
    # 特别验证系统模板评论
    f.write('\n=== 系统模板评论验证 ===\n')
    sys_rows = df[df['初评内容'].astype(str).str.contains('该用户未填写', na=False)]
    for i, row in sys_rows.head(3).iterrows():
        f.write(f'#{row["序号"]} 初评: {str(row["初评内容"])[:60]}\n')
        f.write(f'  好评标签(初评): {row["好评标签(初评)"]}\n')
        f.write(f'  差评标签(初评): {row["差评标签(初评)"]}\n\n')
    
    # 特别验证差评
    f.write('\n=== 有差评标签的评论(5条) ===\n')
    neg_rows = df[df['差评标签(初评)'].notna() & (df['差评标签(初评)'].astype(str) != '') & (df['差评标签(初评)'].astype(str) != 'nan')]
    for i, row in neg_rows.head(5).iterrows():
        f.write(f'#{row["序号"]} 初评: {str(row["初评内容"])[:80]}\n')
        f.write(f'  差评标签(初评): {row["差评标签(初评)"]}\n\n')
    
    # 特别验证场景
    f.write('\n=== 有场景标签的评论(5条) ===\n')
    sce_rows = df[df['使用场景(初评)'].notna() & (df['使用场景(初评)'].astype(str) != '') & (df['使用场景(初评)'].astype(str) != 'nan')]
    for i, row in sce_rows.head(5).iterrows():
        f.write(f'#{row["序号"]} 初评: {str(row["初评内容"])[:80]}\n')
        f.write(f'  使用场景(初评): {row["使用场景(初评)"]}\n\n')
    
    # 统计
    f.write('\n=== 总体统计 ===\n')
    f.write(f'总条数: {len(df)}\n')
    
    def is_nonempty(val):
        if pd.isna(val): return False
        s = str(val).strip()
        return s != '' and s != 'nan'
    
    f.write(f'初评-好评标签非空: {sum(is_nonempty(v) for v in df["好评标签(初评)"])}\n')
    f.write(f'初评-差评标签非空: {sum(is_nonempty(v) for v in df["差评标签(初评)"])}\n')
    f.write(f'初评-使用场景非空: {sum(is_nonempty(v) for v in df["使用场景(初评)"])}\n')
    f.write(f'初评-任何标签命中: {sum(1 for i in range(len(df)) if is_nonempty(df.iloc[i]["好评标签(初评)"]) or is_nonempty(df.iloc[i]["差评标签(初评)"]) or is_nonempty(df.iloc[i]["使用场景(初评)"]))}\n')
