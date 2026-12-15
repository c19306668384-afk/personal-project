# -*- coding: utf-8 -*-
"""美化标签分析Excel文件"""
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

file_path = "评价数据表格_标签分析.xlsx"
wb = load_workbook(file_path)

# 颜色定义
HEADER_FILL_EVAL = PatternFill("solid", start_color="1F4E79")  # 深蓝
HEADER_FILL_POS = PatternFill("solid", start_color="2E7D32")   # 深绿
HEADER_FILL_NEG = PatternFill("solid", start_color="C62828")   # 深红
HEADER_FILL_SCENE = PatternFill("solid", start_color="6A1B9A") # 深紫
HEADER_FONT = Font(name="微软雅黑", bold=True, color="FFFFFF", size=11)
BODY_FONT = Font(name="微软雅黑", size=10)
NEG_FONT = Font(name="微软雅黑", size=10, color="C62828")  # 差评红色
POS_FONT = Font(name="微软雅黑", size=10, color="2E7D32")  # 好评绿色

thin_border = Border(
    left=Side(style="thin", color="BFBFBF"),
    right=Side(style="thin", color="BFBFBF"),
    top=Side(style="thin", color="BFBFBF"),
    bottom=Side(style="thin", color="BFBFBF"),
)

# ========== Sheet1: 评价数据 ==========
ws = wb["评价数据"]
headers = [cell.value for cell in ws[1]]
print("评价数据列:", headers)

# 列宽设置
col_widths = {
    "序号": 6,
    "用户昵称": 12,
    "评价时间": 12,
    "SKU": 32,
    "初评内容": 55,
    "追评内容": 40,
    "好评标签": 32,
    "差评标签": 28,
    "使用场景": 22,
}
for idx, h in enumerate(headers, start=1):
    ws.column_dimensions[get_column_letter(idx)].width = col_widths.get(h, 15)

# 表头格式
for cell in ws[1]:
    cell.fill = HEADER_FILL_EVAL
    cell.font = HEADER_FONT
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = thin_border

# 数据行格式
max_row = ws.max_row
max_col = ws.max_column
for row in range(2, max_row + 1):
    for col in range(1, max_col + 1):
        cell = ws.cell(row=row, column=col)
        cell.font = BODY_FONT
        cell.border = thin_border
        h = headers[col - 1]
        if h in ("初评内容", "追评内容"):
            cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        elif h == "好评标签":
            cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
            val = str(cell.value or "")
            if val and val not in ("无实质内容", "整体好评（无具体标签）"):
                cell.font = POS_FONT
        elif h == "差评标签":
            cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
            val = str(cell.value or "")
            if val and val not in ("无实质内容", "无"):
                cell.font = NEG_FONT
        elif h == "使用场景":
            cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
        elif h == "序号":
            cell.alignment = Alignment(horizontal="center", vertical="center")
        else:
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

# 冻结首行
ws.freeze_panes = "A2"
# 行高
ws.row_dimensions[1].height = 28
for row in range(2, min(max_row + 1, 100)):
    ws.row_dimensions[row].height = 45

# ========== Sheet2: 好评标签 ==========
ws2 = wb["好评标签"]
headers2 = [cell.value for cell in ws2[1]]
print("好评标签列:", headers2)
widths2 = [12, 18, 22, 45, 10]
for idx, w in enumerate(widths2, start=1):
    ws2.column_dimensions[get_column_letter(idx)].width = w
for cell in ws2[1]:
    cell.fill = HEADER_FILL_POS
    cell.font = HEADER_FONT
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = thin_border
for row in range(2, ws2.max_row + 1):
    for col in range(1, ws2.max_column + 1):
        cell = ws2.cell(row=row, column=col)
        cell.font = BODY_FONT
        cell.border = thin_border
        if col in (4,):
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        else:
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
ws2.freeze_panes = "A2"
ws2.row_dimensions[1].height = 28

# ========== Sheet3: 差评标签 ==========
ws3 = wb["差评标签"]
headers3 = [cell.value for cell in ws3[1]]
print("差评标签列:", headers3)
widths3 = [14, 20, 24, 48, 10]
for idx, w in enumerate(widths3, start=1):
    ws3.column_dimensions[get_column_letter(idx)].width = w
for cell in ws3[1]:
    cell.fill = HEADER_FILL_NEG
    cell.font = HEADER_FONT
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = thin_border
for row in range(2, ws3.max_row + 1):
    for col in range(1, ws3.max_column + 1):
        cell = ws3.cell(row=row, column=col)
        cell.font = BODY_FONT
        cell.border = thin_border
        if col in (4,):
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        else:
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
ws3.freeze_panes = "A2"
ws3.row_dimensions[1].height = 28

# ========== Sheet4: 使用场景 ==========
ws4 = wb["使用场景"]
headers4 = [cell.value for cell in ws4[1]]
print("使用场景列:", headers4)
widths4 = [20, 50, 10]
for idx, w in enumerate(widths4, start=1):
    ws4.column_dimensions[get_column_letter(idx)].width = w
for cell in ws4[1]:
    cell.fill = HEADER_FILL_SCENE
    cell.font = HEADER_FONT
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = thin_border
for row in range(2, ws4.max_row + 1):
    for col in range(1, ws4.max_column + 1):
        cell = ws4.cell(row=row, column=col)
        cell.font = BODY_FONT
        cell.border = thin_border
        if col == 2:
            cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        else:
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
ws4.freeze_panes = "A2"
ws4.row_dimensions[1].height = 28

wb.save(file_path)
print(f"\n格式化完成: {file_path}")
print(f"评价数据行数: {ws.max_row}")
print(f"好评标签行数: {ws2.max_row}")
print(f"差评标签行数: {ws3.max_row}")
print(f"使用场景行数: {ws4.max_row}")
