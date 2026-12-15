import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

df = pd.read_excel("评价数据表格.xlsx")

# 合并初评+追评为分析文本(跳过无意义的默认文本)
skip_texts = ["该用户未填写评价内容", "该用户觉得商品非常好，给出5星好评", "NaN", "nan", ""]

def get_text(row):
    parts = []
    c1 = str(row["初评内容"]) if pd.notna(row["初评内容"]) else ""
    c2 = str(row["追评内容"]) if pd.notna(row["追评内容"]) else ""
    for t in [c1, c2]:
        if t.strip() and t.strip() not in skip_texts:
            parts.append(t.strip())
    return " ".join(parts)

def match_keyword(text, kw):
    """带否定检测的关键词匹配"""
    idx = text.find(kw)
    if idx == -1:
        return False
    # 检查前面是否有否定词(往前取3个字符)
    prefix = text[max(0, idx-3):idx]
    neg_words = ["没", "不", "还没", "没有", "不是", "无"]
    for nw in neg_words:
        if prefix.endswith(nw):
            return False
    # 特殊: 如果是"声音大", 检查前面是否有"手机" (手机声音大=贬义)
    if kw == "声音大":
        before = text[max(0, idx-4):idx]
        if "手机" in before or "还没" in before:
            return False
    return True

# ============================================================
# 好评标签定义
# ============================================================
pos_tags_rules = [
    ("音质优秀", ["音质好", "音质不错", "音质很好", "音质很", "音质超", "音质棒", "音质绝", "音质特别", "音质震撼", "音质清晰", "音质出众", "音质细腻", "音质惊艳", "音质挺", "音质出色", "音质意外", "音质很不错", "音质真", "音质没得说", "音质没啥", "音质非常", "音质也", "音质都", "音质完美", "音效好", "音效不错", "音效很棒", "音效绝", "音效可以", "音效很不错", "声音效果", "声音好", "声音很好", "声音不错", "声音很棒", "声音清晰", "声音清楚", "声音洪亮", "环绕声", "立体声", "立体音", "左右声道", "360°环绕", "360环绕", "HIFI", "HiFi"]),
    ("低音出色", ["低音", "重低音", "低音炮", "浑厚", "有爆发力", "低音澎湃", "低音有劲", "低音下沉"]),
    ("高音清晰", ["高音清亮", "高音清晰", "高音通透", "清晰通透", "高频", "高音也"]),
    ("无杂音", ["无杂音", "没有杂音", "没杂音", "不刺耳", "无噪音"]),
    ("小巧便携", ["小巧", "迷你", "轻便", "携带方便", "方便携带", "便携", "揣兜里", "随身带", "随身携带", "巴掌大", "好携带", "带哪里都可以", "走哪带哪", "走哪儿带哪儿", "不占地方", "不占空间", "不占地", "体积小", "个头小", "小小的", "不占背包", "不占位置", "一手掌握"]),
    ("颜值外观好", ["颜值", "好看", "漂亮", "极简", "高级", "精致", "时尚", "可爱", "美观", "外观", "颜色好看", "颜色很正", "颜色正", "配色", "太好看了", "很搭", "百搭", "出片", "ins风", "粉粉", "奶呼呼", "好看得", "巨好看", "超级好看", "非常好看", "看到就喜欢", "一眼就", "长在审美", "氛围感", "复古", "多巴胺"]),
    ("磁吸功能好", ["磁吸", "吸附", "吸在", "吸力很强", "牢牢", "吸得牢", "吸得稳", "吸住", "吸盘", "磁性", "磁力", "一吸就", "贴上去", "吸到"]),
    ("磁吸牢固", ["磁吸很牢", "磁吸超稳", "磁吸牢固", "吸的牢", "吸得很牢", "吸得很稳", "稳稳的", "不容易掉", "不怕掉", "牢固", "吸得牢固", "不易脱落"]),
    ("长续航", ["续航", "充电", "待机", "电量", "用好久", "用得久", "不用充电", "一天都", "从早到晚", "好几个小时", "耐电"]),
    ("蓝牙连接快稳", ["蓝牙", "连接快", "秒连", "闪连", "连接稳定", "不断连", "不卡顿", "切换无", "无卡顿", "蓝牙连", "连蓝牙"]),
    ("防水", ["防水", "不怕水", "不怕进水", "掉水里", "抗淋", "防水溅"]),
    ("手机支架", ["手机支架", "支架功能", "当支架", "做支架", "支架二合一", "支架音响", "手机支架音响"]),
    ("性价比高", ["性价比", "物有所值", "物美价廉", "百元", "价格亲民", "划算", "值得入手", "值得购买", "这个价位", "不贵", "价廉"]),
    ("音量大", ["音量大", "声音大", "声音够大", "音量足够", "音量足", "音量可以", "声音挺大", "声音不小", "声音洪亮", "音量也不小"]),
    ("质感做工好", ["质感", "做工精细", "做工好", "手感好", "手感很不错", "手感很好", "用料", "厚实", "做工很不错"]),
    ("回购推荐送礼", ["回购", "再买", "又入", "又买", "第二次", "推荐", "安利", "推给", "介绍给", "闺蜜", "同事看到", "朋友", "送人", "送礼", "当礼物", "生日礼物", "被安利", "被种草", "要链接", "问链接"]),
    ("包装发货好", ["包装不错", "包装很", "包装好", "发货很快", "发货速度", "物流很快", "快递很快", "包装精致"]),
    ("操作简单", ["操作简单", "好操作", "容易操作", "操作方便", "方便操作", "易上手"]),
    ("一物多用", ["一举两得", "一物多用", "又能当", "还可以当", "既能", "不仅"]),
]

# ============================================================
# 差评标签定义
# ============================================================
neg_tags_rules = [
    ("音量太小", ["声音小", "音量太小", "声音小的可怜", "声音好小", "声音还没手机大", "音量小", "不够大"]),
    ("续航差/电量虚标", ["耗电快", "没电了", "一个小时", "三个小时", "电量虚标", "电量流失", "放不了", "最多就", "没说能放"]),
    ("磁吸不牢/吸力差", ["吸力差", "吸力不强", "吸力很差", "磁吸不牢", "吸不上", "吸不住", "吸不稳", "容易掉"]),
    ("产品质量差", ["喇叭坏了", "坏了", "质量差", "质量太差", "质量差劲", "不值这个价", "不值", "一次性", "质量不行", "没声音"]),
    ("客服服务差", ["客服敷衍", "客服态度", "不承认", "没解决", "没人理", "非常敷衍"]),
    ("做工粗糙/山寨感", ["山寨", "没标识", "粗糙", "粗心"]),
    ("发错颜色/型号", ["发错颜色", "发错", "给错"]),
    ("容易损坏", ["掉地上", "摔", "易碎", "不耐摔"]),
]

# ============================================================
# 使用场景定义
# ============================================================
scene_rules = [
    ("厨房做饭", ["做饭", "做菜", "厨房", "洗碗", "收拾时有", "炒菜", "边做饭边", "煮饭"]),
    ("浴室洗澡", ["洗澡", "浴室", "洗漱", "卫生间", "淋浴", "泡澡", "洗手间"]),
    ("户外骑行", ["骑车", "骑行", "自行车", "摩托车", "骑摩托", "骑车听"]),
    ("户外露营野餐", ["露营", "野餐", "野炊", "户外露营"]),
    ("户外爬山徒步", ["爬山", "登山", "徒步", "户外爬山", "挂在包上"]),
    ("冰箱上使用", ["冰箱", "吸在冰箱", "冰箱贴", "贴在冰箱"]),
    ("书桌办公桌", ["书桌", "桌面", "办公桌", "桌上", "书桌上", "工位", "办公"]),
    ("健身房运动", ["健身房", "健身", "运动"]),
    ("车里使用", ["车里", "车上", "开车"]),
    ("卧室", ["卧室", "房间", "躺椅"]),
    ("客厅", ["客厅"]),
    ("看书听书学习", ["看书", "读书", "学习", "阅读", "听书", "播客"]),
    ("追剧看视频", ["追剧", "看视频", "看剧", "刷剧", "看电视剧", "看电影"]),
    ("户外公园广场散步", ["公园", "广场", "户外", "出门", "带出去", "外出", "带出门", "散步", "楼下"]),
    ("送人当礼物", ["送人", "送礼", "礼物", "送朋友", "送闺蜜", "生日礼物", "送男朋友"]),
    ("咖啡角吧台", ["咖啡", "吧台", "做咖啡"]),
    ("朋友聚会聚餐", ["聚会", "聚餐", "朋友聚会"]),
    ("家务劳动", ["做家务", "干家务", "打扫", "收拾家", "收拾"]),
    ("听音乐放松", ["听音乐", "听歌", "听歌放松", "享受音乐"]),
    ("挂在门上墙上", ["挂在门", "贴在门", "吸在门", "入户口", "墙上"]),
    ("吸在手机上", ["吸在手机", "吸附在手机", "贴在手机", "贴手机", "手机背后"]),
]

# ============================================================
# 逐条分析
# ============================================================
pos_col = []
neg_col = []
scene_col = []

for idx, row in df.iterrows():
    text = get_text(row)

    # 好评标签
    pos_tags = []
    for tag, keywords in pos_tags_rules:
        for kw in keywords:
            if match_keyword(text, kw):
                pos_tags.append(tag)
                break
    pos_col.append("、".join(pos_tags) if pos_tags else "（无明显好评关键词）")

    # 差评标签
    neg_tags = []
    for tag, keywords in neg_tags_rules:
        for kw in keywords:
            if match_keyword(text, kw):
                neg_tags.append(tag)
                break
    neg_col.append("、".join(neg_tags) if neg_tags else "-")

    # 使用场景
    scenes = []
    for tag, keywords in scene_rules:
        for kw in keywords:
            if match_keyword(text, kw):
                scenes.append(tag)
                break
    if not scenes:
       # 不对没有填写内容的做特别标记
       if text.strip():
           scene_texts = ["日常居家", "日常使用"]
           if "喜欢" in text or "满意" in text:
               scenes = ["日常居家"]
           else:
               scenes = ["未明确提及"]
    scene_col.append("、".join(scenes) if scenes else "未明确提及")

df["好评标签"] = pos_col
df["差评标签"] = neg_col
df["使用场景"] = scene_col

# ============================================================
# 输出 Excel
# ============================================================
output_path = "评价数据表格_逐条分析.xlsx"
from openpyxl import Workbook
wb = Workbook()
ws = wb.active

# 写入表头
for ci, col_name in enumerate(df.columns, 1):
    ws.cell(row=1, column=ci, value=col_name)

# 写入数据
for ri, (_, row) in enumerate(df.iterrows()):
    for ci, col_name in enumerate(df.columns):
        val = row[col_name]
        if pd.isna(val):
            val = ""
        ws.cell(row=ri+2, column=ci+1, value=val)

# 格式化
ws.title = "评价分析"

header_font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
header_fill = PatternFill("solid", fgColor="2F5496")
header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
cell_font = Font(name="Arial", size=9)
cell_align = Alignment(vertical="center", wrap_text=True)
thin_border = Border(
    left=Side(style="thin"), right=Side(style="thin"),
    top=Side(style="thin"), bottom=Side(style="thin")
)

# 列宽
widths = {"A":6, "B":14, "C":14, "D":30, "E":40, "F":30, "G":28, "H":22, "I":20}
for col_letter, w in widths.items():
    ws.column_dimensions[col_letter].width = w

pos_fill = PatternFill("solid", fgColor="E8F5E9")  # 浅绿
neg_fill = PatternFill("solid", fgColor="FFEBEE")  # 浅红
scene_fill = PatternFill("solid", fgColor="E3F2FD")  # 浅蓝

for row in ws.iter_rows(min_row=1, max_row=1):
    for c in row:
        c.font = header_font
        c.fill = header_fill
        c.alignment = header_align
        c.border = thin_border

for row in ws.iter_rows(min_row=2, max_row=ws.max_row, min_col=1, max_col=9):
    for c in row:
        c.font = cell_font
        c.alignment = cell_align
        c.border = thin_border
        col_idx = c.column
        if col_idx in [7, 8, 9]:
            continue
    # 好评标签着色
    g_cell = row[6] if len(row) >= 7 else None
    if g_cell and g_cell.value and "无明显好评" not in str(g_cell.value):
        g_cell.fill = pos_fill
    # 差评标签着色
    h_cell = row[7] if len(row) >= 8 else None
    if h_cell and h_cell.value and h_cell.value != "-":
        h_cell.fill = neg_fill
    # 使用场景着色
    i_cell = row[8] if len(row) >= 9 else None
    if i_cell and i_cell.value:
        i_cell.fill = scene_fill

ws.freeze_panes = "A2"
ws.auto_filter.ref = f"A1:I{ws.max_row}"

wb.save(output_path)
print("Done - 逐条分析完成，保存到 评价数据表格.xlsx 的「评价分析」Sheet")
print(f"共分析 {len(df)} 条评论")
