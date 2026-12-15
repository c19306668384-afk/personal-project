# -*- coding: utf-8 -*-
# 批量去除指定编号 jpg 右下角的 AI 生成水印（cv2.inpaint TELEA）
#
# 用法：python remove-watermark-recipes.py [起始编号] [结束编号]
#   默认 31 100（历史批次）；本次主食批次用 101 120
# 注意：Windows + OpenCV 读不了中文路径，这里是纯英文路径，直接 imread 没问题
import os, sys
import cv2
import numpy as np

DEST = r'd:\project\menu_app\lightdine-miniprogram\miniprogram\images\recipes'

# 水印矩形（320x320 坐标系），略放宽
X0, Y0, X1, Y1 = 270, 290, 320, 320

LO = int(sys.argv[1]) if len(sys.argv) > 1 else 31
HI = int(sys.argv[2]) if len(sys.argv) > 2 else 100

files = [os.path.join(DEST, 'r%d.jpg' % i) for i in range(LO, HI + 1) if os.path.exists(os.path.join(DEST, 'r%d.jpg' % i))]
print('待处理', len(files), '张（r%d ~ r%d）' % (LO, HI))

for f in files:
    img = cv2.imread(f)
    if img is None:
        print('读取失败', f)
        continue
    mask = np.zeros(img.shape[:2], np.uint8)
    mask[Y0:Y1, X0:X1] = 255
    out = cv2.inpaint(img, mask, 5, cv2.INPAINT_TELEA)
    cv2.imwrite(f, out, [cv2.IMWRITE_JPEG_QUALITY, 78, cv2.IMWRITE_JPEG_OPTIMIZE, 1])

print('完成')
