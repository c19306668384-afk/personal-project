# -*- coding: utf-8 -*-
"""快速测试：为什么"音质很好"没匹配到音质出色"""
import re

NEG_CH = '不没差劣烂糟糕坏'

# 当前pattern
p1 = r'音质[^%(NEG)s]{0,4}(?:清晰|棒|赞|满意|出色|杠杠|惊艳|动听|纯正|干净|扛|行|可以|远超|扛得住|清晰动听|纯正动听|OK|ok|顶|高|美)'
pat1 = re.compile(p1 % {'NEG': NEG_CH})

test_cases = [
    '音质很好', '音质好', '音质不错', '声音好听',
    '很好', '好', '好听', '可以', '行',
    '音质嘎嘎好', '嘎嘎好使', '好听声质可以真好听',
]

print('=== 测试当前音质出色pattern ===')
for t in test_cases:
    print(f'  "{t}" → {pat1.search(t) is not None}')

# 问题：结果词中没有"好"和"不错"！
print('\n=== 修正后pattern(恢复好/不错) ===')
p2 = r'音质[^%(NEG)s]{0,4}(?:好|清晰|不错|棒|赞|满意|出色|杠杠|惊艳|动听|纯正|干净|扛|行|可以|远超|扛得住|清晰动听|纯正动听|OK|ok|顶|高|美)'
pat2 = re.compile(p2 % {'NEG': NEG_CH})
for t in test_cases[:4]:
    print(f'  "{t}" → {pat2.search(t) is not None}')

# "很好"和"好"的整体好评匹配
print('\n=== 测试整体好评短词 ===')
p3 = re.compile(r'很好|好听|可以|行|^好$|嘎嘎好|嘎嘎好使|声质可以真好听')
for t in test_cases[3:]:
    print(f'  "{t}" → {p3.search(t) is not None}')
