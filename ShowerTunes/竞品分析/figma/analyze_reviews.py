import pandas as pd
import json

df = pd.read_excel("评价数据表格.xlsx")

with open("reviews_output.txt", "w", encoding="utf-8") as f:
    for i, row in df.iterrows():
        c1 = str(row["初评内容"]) if pd.notna(row["初评内容"]) else "NaN"
        c2 = str(row["追评内容"]) if pd.notna(row["追评内容"]) else "NaN"
        f.write(f"--- 第{i+1}条 ---\n")
        f.write(f"SKU: {row['SKU']}\n")
        f.write(f"初评: {c1}\n")
        f.write(f"追评: {c2}\n\n")
    f.write(f"共{len(df)}条记录\n")
print("Done")
