import pandas as pd
import re
from collections import Counter
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

df = pd.read_excel("评价数据表格.xlsx")

all_text = []
for i, row in df.iterrows():
    c1 = str(row["初评内容"]) if pd.notna(row["初评内容"]) and row["初评内容"] not in ["该用户未填写评价内容", "该用户觉得商品非常好，给出5星好评"] else ""
    c2 = str(row["追评内容"]) if pd.notna(row["追评内容"]) else ""
    combined = c1 + " " + c2
    all_text.append(combined)

# ============================================================
# 好评标签提取
# ============================================================
pos_keywords = {
    "音质优秀": ["音质好", "音质不错", "音质很好", "音质很", "音质超", "音质棒", "音质绝", "音质特别", "音质震撼", "音质清晰", "音质出众", "音质细腻", "音质惊艳", "音质挺", "音质出色", "音质意外", "音质很不错", "音质真", "音质没得说", "音质没啥", "音质非常", "音质也", "音质都", "音质完美", "音效好", "音效不错", "音效很棒", "音效绝", "音效可以", "音效很不错", "声音效果", "声音好", "声音很好", "声音不错", "声音很棒", "声音清晰", "声音清楚", "声音洪亮", "环绕声", "立体声", "立体音", "左右声道", "360°环绕", "360环绕", "HIFI", "HiFi"],
    "低音出色": ["低音", "重低音", "低音炮", "浑厚", "有爆发力", "低音澎湃", "低音有劲", "低音下沉"],
    "高音清晰": ["高音清亮", "高音清晰", "高音通透", "清晰通透", "高频", "高音也"],
    "无杂音": ["无杂音", "没有杂音", "没杂音", "不刺耳", "无噪音"],
    "小巧便携": ["小巧", "迷你", "轻便", "携带方便", "方便携带", "便携", "揣兜里", "随身带", "随身携带", "巴掌大", "好携带", "带哪里都可以", "走哪带哪", "走哪儿带哪儿", "不占地方", "不占空间", "不占地", "体积小", "个头小", "小小的", "不占背包", "不占位置", "一手掌握"],
    "颜值高/外观好看": ["颜值", "好看", "漂亮", "极简", "高级", "精致", "时尚", "可爱", "美观", "外观", "颜色好看", "颜色很正", "颜色正", "配色", "太好看了", "很搭", "百搭", "出片", "ins风", "粉粉", "奶呼呼", "好看得", "巨好看", "超级好看", "非常好看", "看到就喜欢", "一眼就", "长在审美", "氛围感", "复古", "多巴胺"],
    "磁吸功能好": ["磁吸", "吸附", "吸在", "吸力很强", "牢牢", "吸得牢", "吸得稳", "吸住", "吸盘", "磁性", "磁力", "一吸就", "贴上去", "吸到"],
    "磁吸牢固": ["磁吸很牢", "磁吸超稳", "磁吸牢固", "吸的牢", "吸得很牢", "吸得很稳", "稳稳的", "不容易掉", "不怕掉", "牢固", "吸得牢固", "不易脱落"],
    "长续航": ["续航", "充电", "待机", "电量", "用好久", "用得久", "不用充电", "一天都", "从早到晚", "好几个小时", "耐电"],
    "蓝牙连接快/稳定": ["蓝牙", "连接快", "秒连", "闪连", "连接稳定", "不断连", "不卡顿", "切换无", "无卡顿", "蓝牙连", "连蓝牙"],
    "防水性能好": ["防水", "不怕水", "不怕进水", "掉水里", "抗淋", "防水溅"],
    "手机支架功能": ["手机支架", "支架功能", "当支架", "做支架", "支架二合一", "支架音响", "手机支架音响"],
    "性价比高": ["性价比", "物有所值", "物美价廉", "百元", "价格亲民", "划算", "值得入手", "值得购买", "这个价位", "不贵", "价廉"],
    "音量足够大": ["音量大", "声音大", "声音够大", "音量足够", "音量足", "音量可以", "声音挺大", "声音不小", "声音洪亮", "音量也不小"],
    "质感做工好": ["质感", "做工精细", "做工好", "手感好", "手感很不错", "手感很好", "用料", "厚实", "做工很不错"],
    "回购/推荐/送礼": ["回购", "再买", "又入", "又买", "第二次", "推荐", "安利", "推给", "介绍给", "闺蜜", "同事看到", "朋友", "送人", "送礼", "当礼物", "生日礼物", "被安利", "被种草", "要链接", "问链接"],
    "包装好/发货快": ["包装不错", "包装很", "包装好", "发货很快", "发货速度", "物流很快", "快递很快", "包装精致"],
    "操作简单": ["操作简单", "好操作", "容易操作", "操作方便", "方便操作", "易上手"],
    "一物多用": ["一举两得", "一物多用", "又能当", "还可以当", "既能", "不仅"],
    "整体满意度高": ["很喜欢", "非常喜欢", "超喜欢", "太喜欢", "爱了", "爱惨", "满意", "惊喜", "没想到", "超出预期", "超出我想", "挺好的", "很棒", "太棒了", "绝了", "绝绝子", "yyds", "八错", "不错", "奈斯", "nice", "NICE", "赞", "真的不错", "真心不错", "真心好", "给力", "太好了"],
}

pos_tag_counts = {}
pos_tag_examples = {}

for tag, keywords in pos_keywords.items():
    count = 0
    examples = []
    for text in all_text:
        for kw in keywords:
            if kw in text:
                count += 1
                if len(examples) < 3 and text.strip():
                    short = text[:80] + ("..." if len(text) > 80 else "")
                    examples.append(short)
                break
    pos_tag_counts[tag] = count
    pos_tag_examples[tag] = examples

pos_tag_sorted = sorted(pos_tag_counts.items(), key=lambda x: x[1], reverse=True)

# ============================================================
# 差评标签提取
# ============================================================
neg_keywords = {
    "音量太小": ["声音小", "音量太小", "声音小的可怜", "声音好小", "声音还没手机大", "音量小", "不够大"],
    "续航差/电量虚标": ["耗电快", "没电了", "一个小时", "三个小时", "电量虚标", "电量流失", "放不了", "最多就", "没说能放", "不能放"],
    "磁吸不牢/吸力差": ["吸力差", "吸力不强", "吸力很差", "磁吸不牢", "吸不上", "吸不住", "吸不稳", "容易掉"],
    "产品质量差": ["喇叭坏了", "坏了", "质量差", "质量太差", "质量差劲", "不值这个价", "不值", "一次性", "质量不行", "没声音"],
    "客服服务差": ["客服敷衍", "客服态度", "不承认", "没解决", "没人理"],
    "做工粗糙/山寨感": ["山寨", "没标识", "粗糙", "粗心"],
    "发错颜色/型号": ["发错颜色", "发错", "发过来", "颜色不对", "给错"],
    "容易损坏": ["掉地上", "摔", "易碎", "不耐摔"],
}

neg_tag_counts = {}
neg_tag_examples = {}

for tag, keywords in neg_keywords.items():
    count = 0
    examples = []
    for i, text in enumerate(all_text):
        for kw in keywords:
            if kw in text:
                count += 1
                if len(examples) < 3 and text.strip():
                    short = text[:80] + ("..." if len(text) > 80 else "")
                    examples.append(short)
                break
    neg_tag_counts[tag] = count
    neg_tag_examples[tag] = examples

neg_tag_sorted = sorted(neg_tag_counts.items(), key=lambda x: x[1], reverse=True)

# ============================================================
# 使用场景提取
# ============================================================
scenario_keywords = {
    "厨房做饭": ["做饭", "做菜", "厨房", "洗碗", "收拾时有", "炒菜", "边做饭边", "煮饭"],
    "浴室洗澡": ["洗澡", "浴室", "洗漱", "卫生间", "淋浴", "泡澡", "洗手间"],
    "户外骑行": ["骑车", "骑行", "自行车", "摩托车", "骑摩托", "骑车听"],
    "户外露营/野餐": ["露营", "野餐", "野炊", "户外露营"],
    "户外爬山/徒步": ["爬山", "登山", "徒步", "户外爬山", "挂在包上"],
    "冰箱上使用": ["冰箱", "吸在冰箱", "冰箱贴", "贴在冰箱"],
    "书桌/办公桌": ["书桌", "桌面", "办公桌", "桌上", "书桌上", "工位", "办公"],
    "健身房": ["健身房", "健身", "运动"],
    "车里使用": ["车里", "车上", "开车"],
    "卧室": ["卧室", "房间", "躺椅"],
    "客厅": ["客厅"],
    "看书/学习": ["看书", "读书", "学习", "阅读", "听书", "播客"],
    "追剧/看视频": ["追剧", "看视频", "看剧", "刷剧", "看电视剧", "看电影"],
    "户外公园/广场": ["公园", "广场", "户外", "出门", "带出去", "外出", "带出门", "散步", "楼下"],
    "送人/当礼物": ["送人", "送礼", "礼物", "送朋友", "送闺蜜", "生日礼物", "送男朋友"],
    "咖啡角/吧台": ["咖啡", "吧台", "做咖啡"],
    "聚餐/朋友聚会": ["聚会", "聚餐", "朋友聚会"],
    "家务劳动": ["做家务", "干家务", "打扫", "收拾家", "收拾"],
    "听音乐放松": ["听音乐", "听歌", "听歌放松", "享受音乐"],
    "挂在门上/墙上": ["挂在门", "贴在门", "吸在门", "入户口", "墙上"],
    "游戏机": ["游戏机", "玩游戏"],
    "装饰圣诞树": ["圣诞"],
    "旅行出游": ["旅游", "旅行"],
}
scenario_counts = {}
scenario_examples = {}

for tag, keywords in scenario_keywords.items():
    count = 0
    examples = []
    for text in all_text:
        for kw in keywords:
            if kw in text:
                count += 1
                if len(examples) < 3 and text.strip():
                    short = text[:80] + ("..." if len(text) > 80 else "")
                    examples.append(short)
                break
    scenario_counts[tag] = count
    scenario_examples[tag] = examples

scenario_sorted = sorted(scenario_counts.items(), key=lambda x: x[1], reverse=True)

# ============================================================
# 生成 Excel
# ============================================================
wb = Workbook()

header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
header_fill = PatternFill("solid", fgColor="2F5496")
header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
cell_font = Font(name="Arial", size=10)
cell_align = Alignment(vertical="center", wrap_text=True)
thin_border = Border(
    left=Side(style="thin"), right=Side(style="thin"),
    top=Side(style="thin"), bottom=Side(style="thin")
)

def write_sheet(ws, title, headers, data):
    ws.title = title
    for ci, h in enumerate(headers, 1):
        c = ws.cell(row=1, column=ci, value=h)
        c.font = header_font
        c.fill = header_fill
        c.alignment = header_align
        c.border = thin_border

    for ri, row in enumerate(data, 2):
        for ci, val in enumerate(row, 1):
            c = ws.cell(row=ri, column=ci, value=val)
            c.font = cell_font
            c.alignment = cell_align
            c.border = thin_border

    ws.column_dimensions[get_column_letter(1)].width = 8
    ws.column_dimensions[get_column_letter(2)].width = 26
    ws.column_dimensions[get_column_letter(3)].width = 12
    ws.column_dimensions[get_column_letter(4)].width = 90
    ws.freeze_panes = "A2"

# --- Sheet1: 好评标签 ---
ws1 = wb.active
pos_data = []
for idx, (tag, count) in enumerate(pos_tag_sorted, 1):
    if count == 0:
        continue
    pct = f"{count/218*100:.1f}%"
    examples = "\n".join([f"• {ex}" for ex in pos_tag_examples[tag]])
    pos_data.append([idx, tag, f"{count}条 ({pct})", examples])
write_sheet(ws1, "好评标签", ["序号", "标签", "提及次数(占比)", "典型评论摘录"], pos_data)

# --- Sheet2: 差评标签 ---
ws2 = wb.create_sheet()
neg_data = []
for idx, (tag, count) in enumerate(neg_tag_sorted, 1):
    if count == 0:
        continue
    pct = f"{count/218*100:.1f}%"
    examples = "\n".join([f"• {ex}" for ex in neg_tag_examples[tag]])
    neg_data.append([idx, tag, f"{count}条 ({pct})", examples])
write_sheet(ws2, "差评标签", ["序号", "标签", "提及次数(占比)", "典型评论摘录"], neg_data)

# --- Sheet3: 使用场景 ---
ws3 = wb.create_sheet()
sc_data = []
for idx, (tag, count) in enumerate(scenario_sorted, 1):
    if count == 0:
        continue
    pct = f"{count/218*100:.1f}%"
    examples = "\n".join([f"• {ex}" for ex in scenario_examples[tag]])
    sc_data.append([idx, tag, f"{count}条 ({pct})", examples])
write_sheet(ws3, "使用场景", ["序号", "使用场景", "提及次数(占比)", "典型评论摘录"], sc_data)

wb.save("评价分析结果.xlsx")
print("Done - saved 评价分析结果.xlsx")
print(f"\n=== 好评标签 TOP10 ===")
for i, (tag, cnt) in enumerate(pos_tag_sorted[:10], 1):
    print(f"  {i}. {tag}: {cnt}条 ({cnt/218*100:.1f}%)")

print(f"\n=== 差评标签 ===")
for i, (tag, cnt) in enumerate(neg_tag_sorted, 1):
    if cnt > 0:
        print(f"  {i}. {tag}: {cnt}条 ({cnt/218*100:.1f}%)")

print(f"\n=== 使用场景 TOP10 ===")
for i, (tag, cnt) in enumerate(scenario_sorted[:10], 1):
    print(f"  {i}. {tag}: {cnt}条 ({cnt/218*100:.1f}%)")
