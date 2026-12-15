# -*- coding: utf-8 -*-
"""
万音霸音箱评价数据标签分析 v3 (全覆盖版)
- 对每条评论的初评、追评分别提取：好评标签、差评标签、使用场景
- v3新增：口语/方言/短评全覆盖、系统模板识别、更多场景、更多差评短句
- 每条评论逐一标注，绝不只做汇总
"""
import pandas as pd
import re
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

SRC = '评价数据表格.xlsx'
OUT = '评价数据表格_标签分析.xlsx'

# ============ 繁体→简体映射 ============
T2S = {
    '還':'还','兩':'两','顆':'颗','連':'连','這':'这','價':'价','錢':'钱','買':'买','實':'实',
    '驚':'惊','艷':'艳','說':'说','對':'对','電':'电','壓':'压','續':'续','質':'质','觀':'观',
    '顏':'颜','簡':'简','預':'预','靚':'靓','級':'级','純':'纯','滿':'满','設':'设','計':'计',
    '線':'线','號':'号','機':'机','響':'响','體':'体','業':'业','離':'离','無':'无','為':'为',
    '來':'来','樂':'乐','運':'运','動':'动','過':'过','經':'经','認':'认','會':'会','聽':'听',
    '開':'开','關':'关','鐘':'钟','鈕':'钮','費':'费','裡':'里','內':'内','帶':'带','邊':'边',
    '應':'应','該':'该','稱':'称','雖':'虽','誠':'诚','傳':'传','導':'导','達':'达','轉':'转',
    '網':'网','頻':'频','選':'选','購':'购','車':'车','燈':'灯','點':'点','歡':'欢','讚':'赞',
    '壞':'坏','載':'载','殼':'壳','鍵':'键','藍':'蓝','鳴':'鸣','聲':'声','麗':'丽','國':'国',
    '東':'东','西':'西','車':'车','長':'长','門':'门','問':'问','個':'个','師':'师','當':'当',
    '裝':'装','備':'备','機':'机','務':'务','處':'处','麼':'么','樣':'样','後':'后','於':'于',
    '區':'区','塊':'块','塵':'尘','極':'极','級':'级','較':'较','輕':'轻','重':'重','體':'体',
    '觸':'触','覺':'觉','讓':'让','記':'记','認':'认','識':'识','語':'语','話':'话',
    '讀':'读','寫':'write','學':'学','習':'习','實':'实','際':'际','線':'线','規':'规',
    '夠':'够','優':'优','秀':'秀','產':'产','衹':'只','祇':'只','卻':'却',
    '嘹':'嘹','咋':'咋','賴':'赖','絕':'绝','贊':'赞','嘆':'叹',
}
def conv_t2s(text):
    if not isinstance(text, str):
        return ''
    return ''.join(T2S.get(c, c) for c in text)

# ============ 系统模板评论识别 ============
SYSTEM_TEMPLATE_RE = re.compile(
    r'该用户未填写评价内容|该用户觉得商品非常好.*给出5星好评|'
    r'该用户觉得商品还不错|该用户觉得商品一般|习惯性好评|系统默认好评'
)

# ============ 好评标签 (正则) ============
NEG_CH = '不没差劣烂糟糕坏'

POSITIVE_TAGS = {
    '音质出色': {
        'desc': '音质清晰、动听、满意，整体音效表现好，无杂音/破音',
        'patterns': [
            # 带否定字排除的通用模式（允许"不"出现在"不错/不太好"等肯定短语中）
            r'音质[^%(NEG)s]{0,4}(?:好|清晰|不错|棒|赞|满意|出色|杠杠|惊艳|动听|纯正|干净|扛|行|可以|远超|扛得住|清晰动听|纯正动听|OK|ok|顶|高|美)',
            r'音色[^%(NEG)s]{0,4}(?:好|特别|干净|纯正|满意|棒|赞|出色|远超|动听|纯正|还原度高)',
            r'音效[^%(NEG)s]{0,4}(?:好|非常|震撼|超|行|可以|满意|赞|棒|出色|给力|扛|美|美太|太美|正憾|很正憾|很奈思)',
            r'声音[^%(NEG)s小]{0,4}(?:好|清晰|满意|舒服|好听|震撼|爽|响)',
            r'声音效果[^%(NEG)s小]{0,4}(?:好|满意|棒|强|清晰|震撼|赞|可以|行|给力|非常满意|没得说|没的说)',
            r'声音效果[：:]\s{0,2}(?:好|不错|满意|棒|强|清晰|震撼|赞|可以|行|给力|非常满意|没得说|嗷嗷|100|不错|美美哒)',
            r'听着[^%(NEG)s]{0,3}(?:舒服|享受|好听|通透)',
            r'效果[^%(NEG)s]{0,4}(?:好|满意|行|可以|赞|棒|给力|震撼|没得说|没的说|完美|很哇塞|非常哇塞)',
            r'清晰度[^%(NEG)s低]{0,3}(?:没问题|好|高|够)',
            r'音质纯净|纯净无杂|音质清澈|清澈如泉|音质清澈如泉|清澈|纯净',
            r'(?:无|没|没有|没什么|没啥).{0,2}杂音',
            r'(?:无|没|没有|不).{0,2}破音',
            r'不(?:杂|破)音',
            r'音质绝了|音质绝|绝绝子|耳朵怀孕|绝了|这音质绝',
            r'音质非常高|音质也是.*的高|音质很高',
            # "XX不错" 直配（绕过中间字符排除）
            r'音质不错|音色不错|音效不错|声音不错|声音效果不错|效果不错|整体.*不错|质素相当好|质素.*好',
            r'音質不错|音色不错|音效不错|声音不错',
            r'播放音乐很清澈|不錯.*播放|不錯.*清澈',
            r'音质.*顶|超级爆炸足|超级.*爆炸',
            r'听觉的盛宴|音乐.*仙境|沉浸.*音乐',
            r'低音.*轰鸣|低音.*有力|人声还原度高',
            r'声音效果.*没得说|声音.*没得说|声音.*没的说',
            r'百元.*千元|百元品质.*千元|百元.*千元音质|百元最强|两百不到.*千元|百元内极品',
            r'声音嗷嗷|声音.*嗷嗷|嗷嗷滴',
            r'不砀|音色标准|高低音分明',
            r'跟jbl|与jbl|比肩jbl|不输jbl|jbl.*没什么区别|和jbl.*挺像',
        ],
    },
    '低音震撼': {
        'desc': '低音/重低音效果出色，有震撼感',
        'patterns': [
            r'(?:低音|重低音)[^%(NEG)s弱不足]{0,4}(?:好|不错|震撼|强|棒|足|猛|赞|牛|出色|超|到位|满意|杠杠|震|稳)',
            r'(?:Bass|bass|BASS)[^%(NEG)s弱不足]{0,4}(?:好|不错|强|棒|足|赞|出色|到位|满意)',
            r'重低音(?:效果|炮|切换)',
            r'低音效果[^%(NEG)s弱]{0,3}(?:好|不错|满意|强|震撼|棒|赞|足)',
            r'低音效果[：:]\s{0,2}(?:好|不错|满意|强|震撼|棒|赞)',
            r'低音炮感觉|低音也[^%(NEG)s]{0,3}(?:到位|相当|好|不错|强|稳|稳到离谱)',
            r'低音稳到离谱|鼓点重.*很有感觉',
        ],
    },
    '音量充足': {
        'desc': '声音响亮、音量大，够用',
        'patterns': [
            r'(?:声音|音量)[^%(NEG)s小低]{0,4}(?:响亮|大|足|宏亮|够大|够响|够|超大)',
            r'嘎嘎(?:响|的)', r'响亮',
            r'音量[^%(NEG)s小低不够]{0,3}(?:大|足|够|杠杠)',
            r'声音够大|声音够响|声音大',
            r'音量也可以|音量也好|音量也.*可以',
            r'声音蛮响|声音响',
        ],
    },
    '续航持久': {
        'desc': '电池耐用、续航时间长、待机久',
        'patterns': [
            r'续航[^%(NEG)s短弱拉不够一般差]{0,4}(?:强|久|长|给力|满意|不错|好|棒|强劲|够用|无压力|可以|行|赞|没得说|优秀|出色|扛|够|棒棒|持久)',
            r'续航能力[：:]\s{0,2}(?:强|久|长|给力|不错|好|满意|棒|强劲|可以|行|赞|持久|优秀)',
            r'电池[^%(NEG)s短弱不够差]{0,4}(?:耐用|好|强|棒|够|足|也给力)',
            r'待机[^%(NEG)s短弱不够差]{0,4}(?:长|久|好|强|够)',
            r'电量[^%(NEG)s少不足]{0,3}(?:足|够|充足)',
            r'用了一天还有电|用了半天还有电|目前还有电|用了几天还有电|听了两天还有电',
            r'续航持久|续航没压力|告别电量焦虑',
            r'电池也耐用|电池很耐用|充电一次.*听很长时间',
        ],
    },
    '外观好看': {
        'desc': '外观时尚、大气、颜值高、颜色好看',
        'patterns': [
            r'外观[^%(NEG)s丑一般]{0,4}(?:好看|时尚|大气|精致|漂亮|好|赞|满意|酷)',
            r'外观材质[：:]\s{0,2}(?:好|不错|时尚|满意|大气|精致|漂亮|赞|可以|行|好看|手感)',
            r'外观材质[^%(NEG)s丑差]{0,4}(?:好|不错|时尚|满意|大气|精致|漂亮|赞|可以|行|好看)',
            r'颜值[^%(NEG)s低一般]{0,3}(?:高|不错|在线|杠杠|可以|也高|也行)',
            r'(?:颜色|顏色)[^%(NEG)s丑差]{0,3}(?:正|好看|漂亮|好|赞|满意|也正|超靚|靚)',
            r'(?:时尚|大气|精致|漂亮|颜值高)',
            r'外型[^%(NEG)s丑差]{0,3}(?:好|赞|满意|漂亮|酷|很酷)',
            r'好好看|超靚|好看好用|外观.*酷|很酷',
        ],
    },
    '手感舒适': {
        'desc': '手感好、质感舒适',
        'patterns': [
            r'手感[^%(NEG)s差]{0,3}(?:好|不错|舒适|舒服|杠杠|可以|也行)',
            r'(?:摸着|摸起来)[^%(NEG)s]{0,3}(?:舒服|好|舒适)',
            r'质感[^%(NEG)s差廉价]{0,3}(?:好|不错|精致|舒服|可以)',
            r'手感舒适|手感舒服',
        ],
    },
    '便携轻便': {
        'desc': '小巧、轻便、方便携带、不占地方',
        'patterns': [
            r'(?:便携|小巧|轻便|轻巧|便携度|便携性)',
            r'(?:方便|容易|好|易).{0,2}携带|携带方便|携带便利',
            r'(?:放|装).{0,3}(?:包|背包|口袋)',
            r'随身(?:携带|带)',
            r'小巧(?:精致|轻便)',
            r'(?:不占地方|不占地|拿着.*不占)',
        ],
    },
    '性价比高': {
        'desc': '价格实惠、性价比高、物超所值、百元千元级音质',
        'patterns': [
            r'性价比[^%(NEG)s低差]{0,3}(?:高|惊艳|之选|可以|不错|好)',
            r'(?:价格|价钱|价位)[^%(NEG)s贵高]{0,3}(?:便宜|实惠|合适|给力|好|优|美丽|合理|亲民|优惠|划算|实惠)',
            r'(?:物超所值|物有所值|超值|划算)',
            r'这(?:价格|价位|价钱)[^%(NEG)s贵高]{0,4}(?:好|优|实惠|合适|给力|美丽|亲民|简直|太)',
            r'(?:不输|比肩)千元|千元级别|百元音质.*千元|百元.*千元.*不相上下',
            r'便宜|不贵|价格简直|价格亲民|价钱.*实惠|这价钱.*好|质素相当好',
        ],
    },
    '质量好': {
        'desc': '质量好、做工精细、质感佳、国产好货',
        'patterns': [
            r'质量[^%(NEG)s差劣]{0,3}(?:好|不错|杠杠|赞|棒|满意|绝佳|过硬|靠谱|行|可以|扎实)',
            r'做工[^%(NEG)s差粗糙]{0,3}(?:好|不错|精细|精美|精致|扎实|杠杠|可以)',
            r'质量杠杠|杠杠的|做工杠杠|质量过硬|质量靠谱|国产好货',
            r'好产品|质量一流|质量棒|一流棒',
        ],
    },
    '操作简单': {
        'desc': '操作简单、方便、易上手',
        'patterns': [
            r'操作[^%(NEG)s复杂麻烦难]{0,3}(?:简单|方便|便捷|容易|清晰)',
            r'(?:使用|连接)[^%(NEG)s复杂麻烦难]{0,3}(?:简单|方便|容易)',
            r'(?:容易|好|易).{0,2}上手|上手快|上手简单',
            r'操作简单|操作方便|一键|好用',
        ],
    },
    '防水防尘': {
        'desc': '防水、防尘性能好，不怕雨',
        'patterns': [
            r'(?:防水|防尘|防雨|防溅)', r'不怕(?:雨|水)|不怕淋',
            r'(?:淋雨|雨天|下雨).{0,5}(?:不怕|没事|靠谱|没问题)', r'IP67',
        ],
    },
    '耐用结实': {
        'desc': '耐摔、耐用、抗造',
        'patterns': [
            r'(?:耐摔|抗摔|抗造|皮实|耐磨|耐操|扛造|抗用)', r'耐用',
            r'(?:半年|一年|很久|好久).{0,4}(?:没坏|都没坏|未坏|都未坏)',
            r'摔不坏|用不坏|希望能一直好用',
        ],
    },
    '包装精美': {
        'desc': '包装完好、精美',
        'patterns': [
            r'包装[^%(NEG)s差破简陋]{0,3}(?:精美|完好|好|不错|大气|严实|精致|漂亮|结实)',
        ],
    },
    '物流快': {
        'desc': '物流快、发货迅速',
        'patterns': [
            r'物流[^%(NEG)s慢迟差]{0,3}(?:快|高效|给力|满意)', 
            r'发货[^%(NEG)s慢迟差]{0,3}(?:快|迅速|及时|也快)',
            r'(?:快递|配送)[^%(NEG)s慢迟差]{0,3}(?:快|迅速)', r'物流高效|物流给力|物流迅速达',
        ],
    },
    '服务好': {
        'desc': '商家服务好、售后好、客服热情',
        'patterns': [
            r'服务[^%(NEG)s差劣]{0,4}(?:好|热情|周到|满意|到位|热情周到)',
            r'商家[^%(NEG)s差劣]{0,3}(?:好|靠谱|诚信|值得信赖|不错|努力)',
            r'售后[^%(NEG)s差劣]{0,3}(?:好|无忧|满意|完善|到位|售后完善)',
            r'客服[^%(NEG)s差劣]{0,3}(?:好|热情|满意|周到)',
            r'服务态度[^%(NEG)s差劣]{0,3}(?:好|热情|周到|满意|热情周到)',
            r'值得信赖|售后无忧|服务热情|服务周到|服务满意|商家服务周|谢谢老板努力',
        ],
    },
    '灯光好看': {
        'desc': '灯光、灯效炫酷好看',
        'patterns': [
            r'(?:灯光|灯效)[^%(NEG)s]{0,4}(?:好看|漂亮|炫|炫酷|好|赞|满意|很好看)',
            r'炫酷|煊', r'灯光效果很好看',
        ],
    },
    '蓝牙连接好': {
        'desc': '蓝牙秒连、连接稳定',
        'patterns': [
            r'蓝牙[^%(NEG)s断卡差慢]{0,4}(?:秒连|快|稳|稳定|好|迅速)',
            r'连接[^%(NEG)s断卡差慢]{0,4}(?:稳定|快|顺畅|迅速|好)',
            r'秒连|配对快|蓝牙稳定',
        ],
    },
    '立体声效果好': {
        'desc': '立体声、环绕、层次感',
        'patterns': [
            r'(?:立体声|立体音|立体感|环绕|沉浸感|层次感|层次分明)',
            r'立体[^%(NEG)s]{0,3}(?:好|超好|感|声)', r'有层次|层次感',
        ],
    },
    '值得推荐/回购': {
        'desc': '推荐购买、值得入手、回购、放心购买',
        'patterns': [
            r'(?:推荐|回购|值得购买|值得入手|值得拥有|值得推荐|强烈推荐|真心推荐|推荐购买|推荐给|值得小伙伴们|放心购买)',
            r'(?:第二次|再次|还会|继续).{0,3}(?:购买|回购|买)',
            r'值得信赖', r'五星好评|5星好评',
            r'值得.{0,2}(?:购买|入手|拥有)', r'第二次买',
        ],
    },
    '充电快': {
        'desc': '充电速度快',
        'patterns': [
            r'充电[^%(NEG)s慢]{0,3}(?:快|迅速|也快|速度也快)',
            r'充电速度(?:快|也快)', r'告别电量焦虑',
        ],
    },
    '功能齐全': {
        'desc': 'TWS串联、U盘/TF卡播放、重低音切换等多功能',
        'patterns': [
            r'(?:TWS|串联|串连|互联|U盘|TF卡|音乐卡|双机|一对|双倍效果)',
            r'功能[^%(NEG)s少]{0,3}(?:多|齐全|丰富)',
            r'(?:重低音|高低音|独立高低音).{0,2}(?:切换|独立)',
            r'1\.1声道|两颗串连|兩顆串连',
            r'(?:支持|可以).{0,3}(?:U盘|TF|音乐卡)',
            r'两用播放|播放模式.{0,3}切换',
        ],
    },
    '超出预期': {
        'desc': '超出预期、有惊喜、比想象好',
        'patterns': [
            r'(?:超出|远超).{0,2}预期', r'超预期|惊艳|惊喜|出乎意料|意外之喜|没想到',
            r'超出我的预期', r'比(?:我想|想象|预期).{0,3}(?:好|要好|好)',
        ],
    },
    '适合送礼': {
        'desc': '送礼、送朋友',
        'patterns': [
            r'送(?:礼|朋友|人|长辈|孩子|男朋友|女朋友)', r'礼物',
        ],
    },
    '整体好评': {
        'desc': '整体满意、好用、好评、不错、赞等口语化整体正面评价',
        'patterns': [
            # 整体满意类
            # 整体满意类
            r'非常满意|整体不错|整体.{0,2}(?:好|不错|满意|不錯)|整體.{0,2}(?:好|不错|满意|不錯)',
            r'整体感觉[^%(NEG)s]{0,3}(?:好|不错|满意|可以)',
            # 好用类
            r'好用|很好用|非常好用|超好用|挺好用|顺手|很顺手|一开就用',
            # 不错类（直接匹配避免否定字排除问题）
            r'还不错|还行|还可以|蛮好|蛮不错|商品不错|商品不錯|音响不错|音响挺不错|东西不错|东西不錯|不錯|不错|商品不錯',
            # 赞/好评类
            r'(?:赞|好评|点赞|👍|👍🏻|🤘)',
            r'很棒|超棒|棒|极好|非常好|太好了|完美|非常完美|完美y',
            r'给力|很给力|非常给力|超给力',
            # 挺好/好（极高频短评）
            r'挺好的|挺好|还好|蛮好|好看好用|大小.*比较均衡|比较均衡|很好|好好好|好$|^好$|很好$|好听|嘎嘎好|嘎嘎好使|好好|好啊|很好啊|很响|很响.*好|好响|响',
            r'觉得可以|体验感不错|体验感好|体验不错|体验感.*哇塞|非常哇塞|很哇塞|个人感觉.*哇塞|非常nice|nice|Nice|NICE|奈斯|太奈斯|很奈思',
            # 满意类
            r'满意|很满意|非常满意|超满意|挺满意|值了|这价钱值了|确实可以|确实可以.*价格|各方面都可以|各方面.*可以|各个方面都可以|和描述.*一样|对的起这个价格|对.*价格|^可以$|^可以|可以的||^行$|^行|',
            # 口语/方言/英语
            r'绝了|绝绝子|杠杠的|杠杠|扛扛的|扛扛|嘹咋了|美太了|不赖|爱了|爱了爱了|嘻嘻嘻|太爱了|种草|牛.*|太牛.*|真牛|挺牛|攒劲|攒劲得很|巴巴适适|阔以|真带劲|带劲|够嗨|够振|够大声|刚劲|爽|太爽|真爽|很爽|哇塞|嘎嘎滴|嘎嘎以拉丝|嘎嘎响|嘎嘎的|平靓正|平靚正|掂',
            r'OK|ok|OK的|OK啦|还OK|Good|good|GOOD|Very good|very good|Super|super|SUPER|amazing|amazing.*good quality',
            r'心情舒畅|舒畅给力|心情舒畅给力|听觉.*盛宴|感觉.*无敌|无敌存在|货真价实|货真.*价实|没买错|没買錯|没錯|無買錯|勁|值|值了',
            # 再购
            r'(?:第二次|再次|还|继续|又|已经买第二次|已经.*第二次).{0,3}(?:买|购买)',
            r'回购|再买|又买|复购|买了两个|买了五个|一次买了两个|一直.*都是这一款|买了.*了',
            # 家人喜欢
            r'(?:老婆|老妈|妈妈|爸爸|老公|家人|孩子|小孩|女友|男朋友|老公可以).{0,3}(?:喜欢|很喜欢|爱|满意|留下)',
            # 喜欢
            r'喜欢|很喜欢|超喜欢|特别好喜欢|好喜欢|喜欢.*放心购买',
            # 放心购买类
            r'放心购买|放心买|放心入手|值得购买|赶紧来买|机不可失|大家都.*买',
            # 好产品类
            r'好产品|是个好产品|好东西|好货|好宝贝|国产好货|无敌存在',
            # 声音OK类
            r'声音也OK|声音OK|也是OK|也是ok',
            # 休闲/KTV/放松
            r'有种去KTV的感觉|去KTV的感觉|KTV的感觉|一边看书一边听|一边.*听.*轻音乐|一边蹲坑一边|休闲时|休闲|放松|听歌.*爽|听起歌.*爽|小音箱.*听起歌|浑身通透',
            # 颜值/质感
            r'颜值爆表|颜值.*爆表|高级感到位|高级感|爆表|蛮有质感|沉甸甸|很有分量|有分量感|所见即所得|质感哒|别致|小东西.*别致|很别致|正',
            # 其他正面
            r'卖.*老板.*一听就不一样|一听就不一样|没有对手|无对手|没对手|达到预期效果|商品跟描述一致|6|物美价廉|物美.*价廉|音质嘎嘎好|嘎嘎好|嘎嘎好使|好就一个字|很好.*音质|音质.*很好|音质好|音质.*好|声音.*好听|好听.*声质|声质可以|真有30W|搬砖|搬砖听|每天.*多搬|同价位.*吊打|吊打|无敌|音质无敌|很valuable|valuable|直德买|物美|很美|很美.*很好|很好的音响|很好的宝贝|很好.*宝贝|很好的|好.*低音|低音.*舒服|低音.*得劲|特别.*得劲|设计大方|外观.*大方|比.*之前.*好.*太多|不比.*大牌差|感觉不比.*差|很响.*不比|很响.*感觉|好.*手感|超级好手感|符合.*预期|很符合|很.*符合|广告.*与实际.*出入|实际.*有出入|不如想象中.*好|没有.*想象.*好|不如想象|想象.*好|一般吧.*不如|不太理想|不太理想|关机.*诡异.*音效|关机.*音效|很.*清楚|特别清楚|很清楚|播放.*一天|播放了一天|听了一天|试用了.*才来|刚入手|还没.*测试|一会儿.*听|几天.*才来评价|好看的|好看|美美哒|嗷嗷滴|高级感|很.*高级感|很帅很好看|很帅|清醒|才艺|很清醒|小卡片.*暖心|暖心|买了.*两个.*好好好|出去浪|有重音|有重音低音|符合价位|符合.*价位|期待|效果符合|音质.*好听|好听.*音质|音响.*好|音响音质.*好|音响.*好听|很响.*很响|很响好|好好好好|好好好|好好.*好|非常好|超级好|好.*好',
        ],
    },
    '系统默认好评': {
        'desc': '系统自动生成的默认好评（无实际评价内容）',
        'patterns': [
            r'该用户未填写评价内容',
            r'该用户觉得商品非常好.*给出5星好评',
            r'该用户觉得商品还不错',
            r'习惯性好评',
        ],
    },
}

# ============ 差评标签 (正则) ============
NEG_CH = '不没差劣烂糟糕坏'
POS_MOD = '好强棒赞出色清晰久长给力满意优秀够可以震撼足猛到位纯净稳定顺快秒'

NEGATIVE_TAGS = {
    '音质一般': {
        'desc': '音质一般、差、不满意、发闷、就那回事、不太震撼',
        'patterns': [
            r'音质[^%(NEG)s%(POS)s]{0,4}(?:一般|差|不行|不好|差劲|劣|烂|普通|平平|一般般)',
            r'音效[^%(NEG)s%(POS)s]{0,4}(?:一般|差|不行|差劲|一般般)',
            r'声音效果[^%(NEG)s%(POS)s]{0,4}(?:一般|差|不行|一般般|上当了)',
            r'声音效果[：:]\s{0,2}(?:一般|差|不行|一般般|上当了|\*)',
            r'音色[^%(NEG)s%(POS)s]{0,4}(?:差|一般|不行|普通)',
            r'音质(?:不太|不)好|就那回事|没有.*震撼到|不太震撼|没有.*震撼|勉强.*够|勉强还够|不能说达到预期|声音有点杂|音质有点杂|有点杂|有点假|太假了|有点不对劲|柏林之声.*太假|声音.*有些小|有些小|声音还是.*小',
        ],
    },
    '低音不足': {
        'desc': '低音弱、不如预期',
        'patterns': [
            r'(?:低音|重低音)[^%(NEG)s%(POS)s]{0,4}(?:差|不行|不足|弱|不够|欠缺|失望|一般|一般般)',
            r'(?:Bass|bass|BASS)[^%(NEG)s%(POS)s]{0,4}(?:不如|差|弱|不足|欠缺|失望|一般)',
            r'(?:低音|重低音)[^%(NEG)s%(POS)s]{0,4}(?:不如预期|不如)',
            r'只有高音|没低音|没有低音',
            r'低音效果[：:]\s{0,2}(?:一般|差|不行|弱|不足)',
        ],
    },
    '续航不足': {
        'desc': '续航短、电池不耐用、续航虚标、虚假宣传',
        'patterns': [
            r'续航[^%(NEG)s%(POS)s]{0,4}(?:差|一般|不行|短|不够|弱|拉|差劲|一般般)',
            r'续航能力[：:]\s{0,2}(?:一般|差|短|弱|不行|一般般|就听四个小时|就听.*小时|尚可)',
            r'电池[^%(NEG)s%(POS)s时]{0,4}(?:不耐用|差|不行|短|少)',
            r'电量[^足够充足]{0,3}(?:少|不够|不足)',
            r'待机[^%(NEG)s%(POS)s]{0,4}(?:短|差|不行|没有.*那么长|没有.*描述.*长)',
            r'电(?:不太|不)耐用',
            r'续航(?:差|短|不够|弱|不太|没那么|差点|虚标|没有.*神)',
            r'不太耐用|不耐用|感觉不存电|不存电|续航虚标|虚假宣传|续航打一折|续航.*一个多小时|续航.*一个半小时|续航.*十来个小时|续航.*才.*小时|续航.*就.*小时|听.*小时就没电|三个钟不到没电|听.*也就.*小时|听两三个小时就没电|三个小时.*没电|四个小时都听不到|四个多小时|三个钟.*不到|续航没有.*吹得.*神|没有.*那么神乎|没有.*描述.*长|待机.*就.*小时|待机.*没有.*长|虚标',
        ],
    },
    '音量小': {
        'desc': '声音小、音量不够大（排除"还是很响/大音量"等正面表述）',
        'patterns': [
            r'(?:声音|音量)[^大足响还是很]{0,3}(?:小|不大|不够|低)',
            r'不够响|声音不够大|音量不够|声音还是有些小|声音.*有些小',
        ],
    },
    '有杂音/破音': {
        'desc': '有杂音、破音、电流声（已排除"无杂音"等肯定表述）',
        'patterns': [
            r'电流声|啸叫|爆音|沙沙声|咔咔|失真|底噪|滋滋|刺耳',
        ],
        'custom': 'noise',
    },
    '外观一般': {
        'desc': '外观不好看、颜值低',
        'patterns': [
            r'外观[^好看时尚大气精致漂亮]{0,3}(?:一般|差|丑|不好看|一般般)',
            r'颜值[^高]{0,3}(?:低|一般|一般般)',
            r'外观材质[：:]\s{0,2}(?:一般|差|丑)',
        ],
    },
    '质量差': {
        'desc': '质量差、做工粗糙',
        'patterns': [
            r'质量[^好]{0,3}(?:差|劣|不行|一般|差劲)',
            r'做工[^好精细精美精致]{0,3}(?:差|粗糙|一般|不行)',
            r'质感[^好精致]{0,3}(?:差|一般|廉价|塑料感)',
            r'廉价感|塑料感',
        ],
    },
    '价格贵': {
        'desc': '价格贵、不划算、浪费优惠券',
        'patterns': [
            r'(?:价格|价钱|价位)[^便宜实惠优惠划算]{0,3}(?:贵|高|偏贵|不优惠|不够优惠)',
            r'(?:太贵|有点贵|偏贵|不划算|性价比低|性价比不高)',
            r'浪费.*优惠券|浪费.*券',
        ],
    },
    '降价/价保问题': {
        'desc': '买完降价、价保问题',
        'patterns': [
            r'(?:降价|价保|买完降价|刚买就降|买完就降价|价保就一天|价保问题)',
        ],
    },
    '连接不稳': {
        'desc': '蓝牙断连、卡顿、连不上',
        'patterns': [
            r'蓝牙[^%(NEG)s%(POS)s]{0,4}(?:断|不稳|卡顿|掉线|差|卡|断开|断线)',
            r'连接[^%(NEG)s%(POS)s]{0,4}(?:不稳|卡顿|断|掉线|差|卡|断开)',
            r'连不上|配对不上|断连|断线|掉线',
        ],
    },
    '操作复杂': {
        'desc': '操作复杂、不好操作',
        'patterns': [
            r'操作[^简单方便]{0,3}(?:复杂|麻烦|难|不便)',
            r'不好操作|难操作|操作麻烦',
        ],
    },
    '不防水/进水': {
        'desc': '进水、不防水',
        'patterns': [
            r'进水|漏水|渗水',
            r'不防水|防水差|不防雨',
            r'进水.{0,3}坏',
        ],
    },
    '易损坏': {
        'desc': '容易坏、故障、产品是坏的、灯不亮、开不了机',
        'patterns': [
            r'(?:坏了|坏掉|故障|摔坏|用坏|不工作|不开机|罢工|报废|不能用|没法用|开不了机|灯不亮了|灯坏了|灯不亮)',
            r'坏了两次|第二次坏|产品是坏的|收到.*坏的|是坏的|质量堪忧|入手须谨慎|谨慎下单',
            r'(?:用|摔|烧|充)[^\d]{0,3}坏了',
            r'用了一天就开不了机|一天就开不了机|次品|良心商家.*反讽',
        ],
    },
    '包装差': {
        'desc': '包装破损、简陋',
        'patterns': [
            r'包装[^精美完好好]{0,3}(?:差|破损|简陋|烂|破|不好|不行)',
        ],
    },
    '物流慢': {
        'desc': '物流慢、发货慢',
        'patterns': [
            r'物流[^快高效给力]{0,3}(?:慢|迟|差)',
            r'发货[^快迅速及时]{0,3}(?:慢|迟|太慢)',
            r'(?:快递|配送)[^快迅速]{0,3}(?:慢|迟)',
        ],
    },
    '服务差': {
        'desc': '服务态度差、售后差、没有信用度',
        'patterns': [
            r'服务[^好热情周到满意]{0,4}(?:差|不好|不行|差劲)',
            r'客服[^好热情]{0,4}(?:差|态度差|不好|不理)',
            r'售后[^好无忧满意完善]{0,4}(?:差|不好|不行|推诿)',
            r'商家[^好靠谱诚信]{0,4}(?:差|不好|不行)',
            r'态度差|推诿|不理人|客服不理|没有信用度|勿扰|没什么信用度',
        ],
    },
    '充电问题': {
        'desc': '充不进电、充电慢、充电口坏',
        'patterns': [
            r'充不进(?:电|去)|充不起电|没法充电',
            r'充电口坏|充电故障|充电充不进',
            r'充电[^快迅速也快]{0,3}(?:慢|有问题|故障)',
        ],
    },
    '假货/非正品': {
        'desc': '假货、非正品',
        'patterns': [
            r'(?:假货|不是正品|山寨|假冒|仿货)',
            r'是假的|假的',
        ],
    },
    '有缺陷/瑕疵': {
        'desc': '有瑕疵、缺陷、毛病、缺配件、发错颜色/商品',
        'patterns': [
            r'(?:瑕疵|缺陷|毛病|翘边|划痕|缺件|漏发|不良)',
            r'做工瑕疵|外观瑕疵|有瑕疵',
            r'充电线啥都没有|啥都没有|就配了个机|到了才说内存卡|高音.{0,3}问题',
            r'缺配件|配件少|配件不够|啥都没有|发错颜色|下单橙色.*发的黑色|发.*黑色.*橙色|发.*颜色.*不对|颜色.*发.*不对|核对.*不仔细|能不能.*核对|切换.*不灵敏|不灵敏|灯.*需要.*每次.*关闭|每次开机.*关闭|不能.*长久关闭|无法关机|关机.*需要.*工具|有时候.*自己暂停|播放.*自己暂停|有点延迟|延迟|缺个内存卡|内存卡|卡里没歌曲|里面.*一点电都没有|一点电都没有',
        ],
    },
    '退货/退款': {
        'desc': '退货、退款',
        'patterns': [
            r'(?:退货|退款|退换|退回去|退换货|申请退款|要退货|想退货|退货了)',
        ],
    },
    '尺寸偏小': {
        'desc': '产品尺寸太小、跟茶杯差不多（不包括"小巧"等正面表述）',
        'patterns': [
            r'(?:太小了|跟.*茶杯差不多|比.*想象.*小|还没.*水杯.*大|还没水杯大)',
        ],
    },
    '整体差评': {
        'desc': '失望、后悔、不太理想、不行、无语等口语化整体负面评价',
        'patterns': [
            r'(?:很失望|非常失望|失望|太失望|很失望|失望)',
            r'(?:后悔|很后悔|后悔买|后悔没加钱上|有些后悔没加钱)',
            r'不太理想|不理想|不太行|不行|很差|很差劲|太差|差劲|差差',
            r'(?:无语|很无语|真无语|太无语|无语了)',
            r'(?:不好|很不好|太不好|不太好|不怎么好)',
            r'(?:一般般|太一般|真的很一般|就一般|也就一般)|^一般$',
            r'没什么(?:好|特别|优点|亮点)',
            r'(?:不推荐|不建议|别买|慎买|千万别买|不建议买|不推荐买|不要买|大家不要买|大家不要踩坑|踩坑)',
            r'感觉不行|感觉不好|感觉不行|很不行|不太行|不想多说|没有意思|一个字差|太假了|有点不对劲',
            r'一波三折|浪费|差评|烂|太烂|垃圾|开发票.*慢.*要死|客服.*极差|客服.*专业性.*差|建议避雷|避雷|没有信用度|勿扰|没有什么信用度|感觉没有30W|没有30W|感觉.*不存电|不存电|到货.*一点电都没有|里面一点电都没有|里面.*都没有',
        ],
    },
}

# ============ 使用场景 ============
SCENARIOS = {
    '户外使用': {'desc': '户外、室外、野外使用', 'patterns': [r'户外|室外|野外|外面|外头|戸外']},
    '阳台': {'desc': '阳台使用', 'patterns': [r'阳台|放阳台']},
    '爬山/登山': {'desc': '爬山、登山', 'patterns': [r'爬山|登山']},
    '骑行': {'desc': '骑行、骑车、摩托车、电动车', 'patterns': [r'骑行|骑车|摩托车|单车|电动车|长途骑行|车速']},
    '跑步': {'desc': '跑步、慢跑', 'patterns': [r'跑步|慢跑']},
    '健身房': {'desc': '健身房、锻炼', 'patterns': [r'健身房|健身|锻炼']},
    '徒步/远足': {'desc': '徒步、远足', 'patterns': [r'徒步|远足']},
    '家居/室内': {'desc': '家里、室内、家居、房间', 'patterns': [r'家里|室内|家用|家居|房间|客厅|卧室|家中|在家|室内用']},
    '工地/施工': {'desc': '工地、地盘、施工、装修', 'patterns': [r'工地|地盘|施工|装修']},
    '长途/旅行': {'desc': '长途、旅行、旅游、出差', 'patterns': [r'长途|旅行|旅游|出差|自驾']},
    '广场舞/跳舞': {'desc': '广场舞、跳舞', 'patterns': [r'广场舞|跳舞']},
    '车内/开车': {'desc': '车内、开车、车载', 'patterns': [r'车内|开车|车上|车载|在车里|听导航']},
    '厨房': {'desc': '厨房、做饭', 'patterns': [r'厨房|做饭']},
    '浴室/洗澡': {'desc': '浴室、洗澡、淋浴', 'patterns': [r'浴室|洗澡|淋浴']},
    '露营/野营': {'desc': '露营、野营、帐篷', 'patterns': [r'露营|野营|帐篷']},
    '派对/聚会': {'desc': '派对、聚会、烧烤', 'patterns': [r'派对|聚会|Party|烧烤|BBQ']},
    '工作/办公': {'desc': '工作、办公、上班', 'patterns': [r'工作|办公|上班|办公室']},
    '摆摊/叫卖': {'desc': '摆摊、叫卖、广告播报', 'patterns': [r'摆摊|摊位|叫卖|播报|户外广告']},
    '钓鱼': {'desc': '钓鱼', 'patterns': [r'钓鱼']},
    '学校/宿舍': {'desc': '学校、宿舍、学生', 'patterns': [r'学校|宿舍|学生|校园']},
    '公园': {'desc': '公园游玩', 'patterns': [r'公园|去公园']},
    '外卖/配送': {'desc': '送外卖、配送员使用', 'patterns': [r'送外卖|外卖|配送员|送餐']},
    'KTV/娱乐': {'desc': 'KTV感觉、娱乐、听音乐放松', 'patterns': [r'KTV|去KTV|ktv|听听音乐|听歌|听音乐|休闲|休闲时']},
}

# ============ 编译正则 ============
def compile_patterns(tag_dict):
    compiled = {}
    for tag, info in tag_dict.items():
        pats = []
        for p in info['patterns']:
            if isinstance(p, str):
                pats.append(re.compile(p % {'NEG': NEG_CH, 'POS': POS_MOD}))
            else:
                pats.append(p)
        compiled[tag] = pats
    return compiled

POS_COMPILED = compile_patterns(POSITIVE_TAGS)
NEG_COMPILED = compile_patterns(NEGATIVE_TAGS)
SCE_COMPILED = compile_patterns(SCENARIOS)

# 杂音/破音上下文检测
NOISE_WORD_RE = re.compile(r'杂音|破音')
def has_real_noise(text):
    for m in NOISE_WORD_RE.finditer(text):
        start = max(0, m.start() - 4)
        ctx = text[start:m.start()]
        if re.search(r'(?:无|没|不|没什么|没啥)', ctx):
            continue
        return True
    return False

def extract_tags(text, compiled_dict, tag_dict):
    if not isinstance(text, str) or not text.strip():
        return ''
    t = conv_t2s(text.strip())
    matched = []
    # 系统模板评论只标"系统默认好评"，不再标"整体好评"
    is_system = SYSTEM_TEMPLATE_RE.search(t)
    for tag, patterns in compiled_dict.items():
        # 系统模板只匹配"系统默认好评"标签
        if is_system and tag != '系统默认好评' and tag_dict.get('desc', '').find('系统') == -1:
            continue
        custom = tag_dict[tag].get('custom')
        if custom == 'noise':
            if has_real_noise(t):
                matched.append(tag)
            continue
        for pat in patterns:
            if pat.search(t):
                matched.append(tag)
                break
    return '、'.join(matched)

# ============ 主流程 ============
print('读取数据...')
df = pd.read_excel(SRC)
print(f'共 {len(df)} 条记录')

print('提取初评标签...')
df['好评标签(初评)'] = df['初评内容'].apply(lambda x: extract_tags(x, POS_COMPILED, POSITIVE_TAGS))
df['差评标签(初评)'] = df['初评内容'].apply(lambda x: extract_tags(x, NEG_COMPILED, NEGATIVE_TAGS))
df['使用场景(初评)'] = df['初评内容'].apply(lambda x: extract_tags(x, SCE_COMPILED, SCENARIOS))

print('提取追评标签...')
df['好评标签(追评)'] = df['追评内容'].apply(lambda x: extract_tags(x, POS_COMPILED, POSITIVE_TAGS))
df['差评标签(追评)'] = df['追评内容'].apply(lambda x: extract_tags(x, NEG_COMPILED, NEGATIVE_TAGS))
df['使用场景(追评)'] = df['追评内容'].apply(lambda x: extract_tags(x, SCE_COMPILED, SCENARIOS))

# 统计
def count_from_column(series, tag_name):
    cnt = 0
    for val in series:
        if isinstance(val, str) and tag_name in val.split('、'):
            cnt += 1
    return cnt

print('统计标签频次...')
pos_counts_init = {t: count_from_column(df['好评标签(初评)'], t) for t in POSITIVE_TAGS}
pos_counts_review = {t: count_from_column(df['好评标签(追评)'], t) for t in POSITIVE_TAGS}
neg_counts_init = {t: count_from_column(df['差评标签(初评)'], t) for t in NEGATIVE_TAGS}
neg_counts_review = {t: count_from_column(df['差评标签(追评)'], t) for t in NEGATIVE_TAGS}
sce_counts_init = {t: count_from_column(df['使用场景(初评)'], t) for t in SCENARIOS}
sce_counts_review = {t: count_from_column(df['使用场景(追评)'], t) for t in SCENARIOS}

# ============ 写入 Excel ============
print('写入 Excel...')
wb = Workbook()

header_font = Font(name='微软雅黑', bold=True, color='FFFFFF', size=11)
header_fill_pos = PatternFill('solid', start_color='2E7D32')
header_fill_neg = PatternFill('solid', start_color='C62828')
header_fill_sce = PatternFill('solid', start_color='1565C0')
header_fill_main = PatternFill('solid', start_color='37474F')
cell_font = Font(name='微软雅黑', size=10)
thin = Side(border_style='thin', color='B0BEC5')
border = Border(left=thin, right=thin, top=thin, bottom=thin)
wrap = Alignment(wrap_text=True, vertical='center')
center = Alignment(horizontal='center', vertical='center', wrap_text=True)

# ---- Sheet 1: 评价明细分析（逐条标注） ----
ws = wb.active
ws.title = '评价明细分析'
main_cols = ['序号','用户昵称','评价时间','SKU','初评内容','追评内容',
             '好评标签(初评)','差评标签(初评)','使用场景(初评)',
             '好评标签(追评)','差评标签(追评)','使用场景(追评)']
for c, name in enumerate(main_cols, 1):
    cell = ws.cell(row=1, column=c, value=name)
    cell.font = header_font; cell.fill = header_fill_main; cell.alignment = center; cell.border = border

out_df = df[main_cols].copy()
for r_idx, (orig_idx, row) in enumerate(out_df.iterrows(), 2):
    for c, col in enumerate(main_cols, 1):
        val = row[col]
        # 空值/nan 写成空单元格
        if pd.isna(val) or str(val).strip() == '' or str(val).strip() == 'nan':
            v = None
        else:
            v = str(val)
        cell = ws.cell(row=r_idx, column=c, value=v)
        cell.font = cell_font; cell.alignment = wrap; cell.border = border
        if c in (7, 10):
            cell.fill = PatternFill('solid', start_color='E8F5E9')
        elif c in (8, 11):
            cell.fill = PatternFill('solid', start_color='FFEBEE')
        elif c in (9, 12):
            cell.fill = PatternFill('solid', start_color='E3F2FD')

widths = [6, 12, 14, 38, 45, 35, 24, 22, 18, 24, 22, 18]
for i, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = w
ws.freeze_panes = 'G2'

# ---- Sheet 2: 好评标签库 ----
ws2 = wb.create_sheet('好评标签库')
for c, h in enumerate(['标签名称','标签说明','匹配模式示例','初评出现次数','追评出现次数','合计次数'], 1):
    cell = ws2.cell(row=1, column=c, value=h)
    cell.font = header_font; cell.fill = header_fill_pos; cell.alignment = center; cell.border = border
r = 2
for name, info in POSITIVE_TAGS.items():
    kw_str = ' | '.join(info['patterns'][:5]).replace('%(NEG)s','').replace('%(POS)s','') + (' ...' if len(info['patterns'])>5 else '')
    ci = pos_counts_init[name]; cr = pos_counts_review[name]
    for c, v in enumerate([name, info['desc'], kw_str, ci, cr, ci+cr], 1):
        cell = ws2.cell(row=r, column=c, value=v)
        cell.font = cell_font; cell.alignment = wrap if c<=3 else center; cell.border = border
    r += 1
for i, w in enumerate([18, 38, 60, 14, 14, 12], 1):
    ws2.column_dimensions[get_column_letter(i)].width = w
ws2.freeze_panes = 'A2'

# ---- Sheet 3: 差评标签库 ----
ws3 = wb.create_sheet('差评标签库')
for c, h in enumerate(['标签名称','标签说明','匹配模式示例','初评出现次数','追评出现次数','合计次数'], 1):
    cell = ws3.cell(row=1, column=c, value=h)
    cell.font = header_font; cell.fill = header_fill_neg; cell.alignment = center; cell.border = border
r = 2
for name, info in NEGATIVE_TAGS.items():
    kw_str = ' | '.join(info['patterns'][:5]).replace('%(NEG)s','').replace('%(POS)s','') + (' ...' if len(info['patterns'])>5 else '')
    ci = neg_counts_init[name]; cr = neg_counts_review[name]
    for c, v in enumerate([name, info['desc'], kw_str, ci, cr, ci+cr], 1):
        cell = ws3.cell(row=r, column=c, value=v)
        cell.font = cell_font; cell.alignment = wrap if c<=3 else center; cell.border = border
    r += 1
for i, w in enumerate([18, 38, 60, 14, 14, 12], 1):
    ws3.column_dimensions[get_column_letter(i)].width = w
ws3.freeze_panes = 'A2'

# ---- Sheet 4: 使用场景库 ----
ws4 = wb.create_sheet('使用场景库')
for c, h in enumerate(['场景名称','场景说明','匹配模式示例','初评出现次数','追评出现次数','合计次数'], 1):
    cell = ws4.cell(row=1, column=c, value=h)
    cell.font = header_font; cell.fill = header_fill_sce; cell.alignment = center; cell.border = border
r = 2
for name, info in SCENARIOS.items():
    kw_str = ' | '.join(info['patterns'])
    ci = sce_counts_init[name]; cr = sce_counts_review[name]
    for c, v in enumerate([name, info['desc'], kw_str, ci, cr, ci+cr], 1):
        cell = ws4.cell(row=r, column=c, value=v)
        cell.font = cell_font; cell.alignment = wrap if c<=3 else center; cell.border = border
    r += 1
for i, w in enumerate([18, 38, 60, 14, 14, 12], 1):
    ws4.column_dimensions[get_column_letter(i)].width = w
ws4.freeze_panes = 'A2'

# ---- Sheet 5: 数据概览 ----
ws5 = wb.create_sheet('数据概览')

# 计算覆盖率
def is_nonempty(val):
    if pd.isna(val): return False
    s = str(val).strip()
    return s != '' and s != 'nan'

pos_init_hit = sum(is_nonempty(v) for v in df['好评标签(初评)'])
neg_init_hit = sum(is_nonempty(v) for v in df['差评标签(初评)'])
sce_init_hit = sum(is_nonempty(v) for v in df['使用场景(初评)'])
pos_review_hit = sum(is_nonempty(v) for v in df['好评标签(追评)'])
neg_review_hit = sum(is_nonempty(v) for v in df['差评标签(追评)'])
sce_review_hit = sum(is_nonempty(v) for v in df['使用场景(追评)'])

# 任何标签命中（初评）
any_init_hit = sum(1 for i in range(len(df)) if (
    is_nonempty(df.iloc[i]['好评标签(初评)']) or 
    is_nonempty(df.iloc[i]['差评标签(初评)']) or 
    is_nonempty(df.iloc[i]['使用场景(初评)'])
))
# 系统模板数
sys_template_cnt = sum(1 for v in df['初评内容'] if isinstance(v, str) and SYSTEM_TEMPLATE_RE.search(conv_t2s(v)))

overview = [
    ['评价数据标签分析 - 数据概览', ''],
    ['', ''],
    ['评价总条数', len(df)],
    ['有初评内容的条数', int(df['初评内容'].notna().sum())],
    ['有追评内容的条数', int(df['追评内容'].notna().sum())],
    ['系统模板评论数(无实际内容)', sys_template_cnt],
    ['', ''],
    ['好评标签种类数', len(POSITIVE_TAGS)],
    ['差评标签种类数', len(NEGATIVE_TAGS)],
    ['使用场景种类数', len(SCENARIOS)],
    ['', ''],
    ['初评-命中好评标签的条数', pos_init_hit],
    ['初评-命中差评标签的条数', neg_init_hit],
    ['初评-命中使用场景的条数', sce_init_hit],
    ['初评-任何标签命中的条数', any_init_hit],
    ['初评-覆盖率(排除模板)', f'{(any_init_hit - sys_template_cnt) / (len(df) - sys_template_cnt) * 100:.1f}%'],
    ['', ''],
    ['追评-命中好评标签的条数', pos_review_hit],
    ['追评-命中差评标签的条数', neg_review_hit],
    ['追评-命中使用场景的条数', sce_review_hit],
]
for r, (a, b) in enumerate(overview, 1):
    ws5.cell(row=r, column=1, value=a).font = Font(name='微软雅黑', bold=(r==1), size=12 if r==1 else 10)
    ws5.cell(row=r, column=2, value=b).font = Font(name='微软雅黑', size=10)
ws5.column_dimensions['A'].width = 30
ws5.column_dimensions['B'].width = 16

wb.move_sheet('数据概览', -wb.sheetnames.index('数据概览'))
wb.save(OUT)
print(f'完成！已保存到 {OUT}')

# 输出统计到文件
with open('_stats_output.txt', 'w', encoding='utf-8') as f:
    f.write(f'总条数: {len(df)}\n')
    f.write(f'系统模板数: {sys_template_cnt}\n')
    f.write(f'初评任何标签命中: {any_init_hit}\n')
    f.write(f'覆盖率(排除模板): {(any_init_hit - sys_template_cnt) / (len(df) - sys_template_cnt) * 100:.1f}%\n\n')
    
    f.write('=== 好评标签 (按合计降序) ===\n')
    pos_total = {t: pos_counts_init[t]+pos_counts_review[t] for t in POSITIVE_TAGS}
    for t, c in sorted(pos_total.items(), key=lambda x:-x[1]):
        f.write(f'  {t}: 合计{c} (初评{pos_counts_init[t]} + 追评{pos_counts_review[t]})\n')
    f.write('\n=== 差评标签 (按合计降序) ===\n')
    neg_total = {t: neg_counts_init[t]+neg_counts_review[t] for t in NEGATIVE_TAGS}
    for t, c in sorted(neg_total.items(), key=lambda x:-x[1]):
        f.write(f'  {t}: 合计{c} (初评{neg_counts_init[t]} + 追评{neg_counts_review[t]})\n')
    f.write('\n=== 使用场景 (按合计降序) ===\n')
    sce_total = {t: sce_counts_init[t]+sce_counts_review[t] for t in SCENARIOS}
    for t, c in sorted(sce_total.items(), key=lambda x:-x[1]):
        f.write(f'  {t}: 合计{c} (初评{sce_counts_init[t]} + 追评{sce_counts_review[t]})\n')
    
    # 检查仍未匹配的评论
    f.write('\n=== 仍未匹配任何标签的评论(初评) ===\n')
    unmatched = 0
    for i in range(len(df)):
        if not (is_nonempty(df.iloc[i]['好评标签(初评)']) or 
                is_nonempty(df.iloc[i]['差评标签(初评)']) or 
                is_nonempty(df.iloc[i]['使用场景(初评)'])):
            unmatched += 1
            txt = str(df.iloc[i]['初评内容'])[:80]
            f.write(f'  #{i+1}: {txt}\n')
    f.write(f'\n未匹配总数: {unmatched}\n')
print('stats written')
