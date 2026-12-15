# 轻膳 LightDine — 完整做饭视频生成 SOP

> 适用范围：给每道食谱做一条 30~45 秒的「完整做饭流程」短视频
> 工具链：WorkBuddy 多模态生成（文生视频） + moviepy/imageio_ffmpeg（拼接压制） + 微信云开发存储
> 最后更新：2026-10-19

---

## 零、先认清工具的三条硬限制

这几条决定了整套流程必须"分镜拼接"，别想着一条生成完：

| 限制 | 实测结果 | 应对办法 |
|------|---------|---------|
| **单条固定 5 秒** | 实测 5.04s / 1920×1080 / 24fps / 12.6Mbps / 无音轨 / 7.57MB | 时长锁死，接口无参数可调 → **拆成多个 5 秒镜头再拼** |
| **只吃文字提示词** | `buddy-cloud.py video` 只有 `prompt` 参数，无时长/分辨率/首尾帧/图片入参 | 画风一致性只能靠**固定提示词前缀**保证 |
| **不支持图生视频** | `video-fx` 的 `--image` 必须是公网 URL，本地图传不进去 | 别折腾用封面图做首尾帧，直接纯文生 |

**AI 生成视频的三个经典翻车点**（规避方法要写进提示词）：

1. **手/手指必崩** → 镜头里**绝对不出现人的手**，用"食材自己动 + 镜头运动"替代（撒调料写成"胡椒粒从空中落下"，不要写"手撒胡椒"）
2. **文字必崩** → 画面里**不生成任何文字**，步骤说明一律后期加字幕
3. **火焰/液体容易糊** → 用"热气升腾""油面泛光""水微微冒泡"代替明火和沸腾特写

---

## 一、整体流程（7 步）

```
① 定规格 → ② 写分镜脚本 → ③ 加画风锚点 → ④ 批量生成镜头
                                              ↓
⑦ 上传云存储填数据 ← ⑥ 压制导出 ← ⑤ 后期合成（拼接/转场/字幕/配音）
```

| 步骤 | 产出 | 耗时（单道菜） |
|------|------|--------------|
| ① 定规格 | 时长/分辨率/码率目标 | 1 分钟 |
| ② 写分镜脚本 | 8~10 条镜头描述 | 10 分钟 |
| ③ 加画风锚点 | 拼好前缀的完整提示词 | 1 分钟（模板复用） |
| ④ 批量生成 | N 个 5 秒 mp4 片段 | 约 3 分钟/条 |
| ⑤ 后期合成 | 一条完整视频 | 5~10 分钟 |
| ⑥ 压制导出 | 720p 小体积 mp4 | 1 分钟 |
| ⑦ 上传 + 填数据 | fileID 写进 recipes | 3 分钟 |

---

## 二、步骤 ①：定规格

推荐规格（小程序场景平衡画质与流量）：

| 项目 | 建议值 | 说明 |
|------|-------|------|
| 总时长 | **30~45 秒**（6~9 个镜头） | 太短讲不完流程，太长用户没耐心 |
| 镜头数 | 8 个左右 | 每个 5 秒，正好对应"备料→烹饪→装盘" |
| 输出分辨率 | **1280×720** | 小程序里最大也就显示这么大，1080p 纯浪费流量 |
| 输出码率 | **CRF 27**（实测约 700kbps） | **实测：9 镜头 ≈ 42 秒 → 约 3MB**（黏土风画面简单，压得动） |
| 帧率 | 24fps（保持原始） | 不用改 |
| 音轨 | 可加 BGM / 可静音 | 建议加轻音乐，或先静音（静音体积更小、不扰民） |
| 字幕 | **必须后期加** | AI 画不出字 |

---

## 三、步骤 ②③：写分镜脚本 + 画风锚点

### 画风锚点（每个镜头提示词的固定前缀，一道菜内不要改）

```
3D黏土风格美食动画，低饱和柔和配色，奶白色干净背景，圆润哑光材质，
柔和暖光，治愈系，画面简洁。不要出现人物和手，不要文字，不要水印，不要 logo。
```

> 项目既有画风 = 奶白 #F4FAF1 背景 + 苹果绿 #A5D6A7 厨具 + 圆润哑光 3D 黏土，这个前缀就是把它翻译成提示词。

### 分镜结构（通用模板，换菜名和食材就能复用）

| 镜头 | 内容 | 镜头动作 |
|------|------|---------|
| 1 开场 | 成品餐盘全景 | 缓慢环绕 |
| 2 备料 | 食材整齐摆放在案板上 | 俯拍，几乎静止 |
| 3 处理 | 腌制/切配/调味 | 特写，轻微推近 |
| 4 热锅 | 锅具 + 倒油 | 俯拍，油面泛光 |
| 5 下锅 | 主料入锅 | 中景，滋滋冒泡 |
| 6 关键火候 | 翻面/变色/收汁 | 特写，热气升腾 |
| 7 配菜 | 配菜焯水/炒制 | 中景 |
| 8 装盘 | 摆盘组合 | 缓慢拉近 |
| 9 成品 | 完整餐盘 + 暖光 | 缓慢拉远收尾 |

### 实例：r1 香煎鸡胸糙米饭（9 镜头）

完整提示词见 `tools/video/storyboards/r1-chicken-brown-rice.json`，可直接照抄改菜名批量套用。

---

## 四、步骤 ④：批量生成镜头

### 单条命令（提交 → 轮询 → 下载）

```powershell
$env:PYTHONUTF8=1
$py = "e:\WorkBuddy\resources\app\extensions\genie\out\extension\builtin\buddy-multimodal-generation\scripts\buddy-cloud.py"

# 1) 提交（--no-poll 立刻返回 jobId）
python $py video "镜头提示词" --token "<token>" --no-poll

# 2) 轮询状态，拿到 result 里的视频 URL
python $py status <jobId> --type video --token "<token>"

# 3) 下载
Invoke-WebRequest -Uri "<url>" -OutFile "generated-videos/r1/shot01.mp4"
```

> token 可用环境变量 `BUDDY_CLOUD_TOKEN` 代替 `--token`，脚本里更省事。

### 提速技巧

- **并行提交**：多个 `--no-poll` 一起发出去，再统一轮询，比串行快 3~5 倍
- **一次多生成几条**：关键镜头（翻面、装盘）容易翻车，同一提示词生成 2~3 条挑最好的
- **翻车镜头补救**：实在生成不好的镜头，用静态图 + 缓慢推拉（Ken Burns 效果）顶替，观感比崩坏的动态好

---

## 五、步骤 ⑤⑥：后期合成 + 压制

### 用现成脚本（推荐）

```powershell
# 拼接目录下所有片段 → 加转场 → 压制 720p
python "d:\project\menu_app\tools\video\make_recipe_video.py" build `
  --dir "d:\project\menu_app\generated-videos\r1" `
  --out "d:\project\menu_app\generated-videos\r1-full-720p.mp4"
```

脚本做的事：按文件名排序 → 每段裁掉尾部 0.3s（AI 视频尾帧常崩）→ 0.4s 叠化转场 → 输出 1280×720 / CRF 27 / faststart。

### 手工等效命令（ffmpeg 二进制路径）

```powershell
$ff = "D:\python3.12.5\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe"

# 拼接（先写 list.txt：每行 file 'shot01.mp4'）
& $ff -f concat -safe 0 -i list.txt -c copy concat.mp4

# 压制（关键：-movflags +faststart 让小程序能边下边播）
& $ff -i concat.mp4 -vf "scale=1280:720" -c:v libx264 -crf 27 -preset veryfast `
      -pix_fmt yuv420p -movflags +faststart -an r1-final.mp4
```

> 🔴 **`-movflags +faststart` 必须有**：把索引信息挪到文件头，否则小程序 `<video>` 要等整个文件下完才播。

### 加字幕（可选，步骤说明）

```powershell
& $ff -i concat.mp4 -vf "drawtext=fontfile='C\:/Windows/Fonts/msyh.ttc':text='鸡胸肉煎至两面金黄':
   fontsize=48:fontcolor=white:borderw=3:bordercolor=black@0.5:x=(w-tw)/2:y=h-120:
   enable='between(t,20,25)'" -c:v libx264 -crf 27 -movflags +faststart sub.mp4
```

> Windows 下 `fontfile` 的冒号要转义成 `\:`，这是最容易踩的坑。
> 更省事的做法：**直接用剪映**导入拼接好的视频，加字幕/配音/BGM 一条龙，中文字体不用折腾。

### 加 BGM（可选）

```powershell
& $ff -i video.mp4 -i bgm.mp3 -c:v copy -c:a aac -b:a 96k -shortest -movflags +faststart final.mp4
```

---

## 六、步骤 ⑦：上传云存储 + 填数据

| # | 操作 |
|---|------|
| 1 | 微信开发者工具 → **云开发** → **存储** → 新建目录 `recipe-videos/` → 上传 mp4 |
| 2 | 上传完点文件名 → 复制 **fileID**（形如 `cloud://cloud1-xxx.xxx/recipe-videos/r1.mp4`） |
| 3 | 改 `cloudfunctions/seed/recipes.json` 对应菜：`"hasVideo": true`、`"videoUrl": "cloud://..."`、`"videoPoster": "/images/recipes/r1.jpg"` |
| 4 | 「我的」→ 开发工具 → seed `{"collection":"recipes","reset":true}` 重灌（或云数据库直接改这一条文档） |
| 5 | 小程序进详情页验证：**有视频显示播放器，没视频整块隐藏**（已改好的逻辑） |

> 云存储 fileID 永久有效，不像临时直链 24 小时就过期。

---

## 七、时间与成本估算

> 📌 2026-10-20 晚：食谱库已从 30 道扩到 **120 道**（新增 20 道纯主食），下表按当前规模给出估算。

| 项目 | 单道菜 | 热门 10 道 | 120 道全做 |
|------|-------|-----------|-----------|
| 写分镜 | 10 分钟 | 1.5 小时 | 18 小时（模板化后 ~7 小时） |
| 生成镜头（9 条） | ~27 分钟（并行可压到 10 分钟） | ~2 小时 | ~20 小时（服务端并发上限 2，只能排队） |
| 后期合成 + 压制 | 5 分钟 | 50 分钟 | ~10 小时 |
| 上传 + 填数据 | 3 分钟 | 30 分钟 | ~6 小时 |
| **合计** | **约 20~45 分钟** | **约 5 小时** | **约 54 小时**（挂机跑，约 2.5 天） |
| 存储体积 | ~3MB（实测 42 秒 720p） | ~30MB | ~360MB（云存储免费额度内，但注意出流量） |
| 费用 | 0（生成免费 + 云存储免费额度内） | 可忽略 | 出流量按 GB 计，120 道约 360MB/全量下载 |

**建议节奏**：先做 `hot: true` 的 8~10 道热门菜跑通全流程，**不要一上来就冲 120 道** —— 生成环节受服务端并发限制（上限 2），是整条链路的瓶颈，实测 9 镜头一批约 18 分钟。

> 💡 视频务必存**云存储**用 `cloud://` 引用。当前小程序主包已达 **1.74MB**（配图占 1.22MB，距 2MB 只剩 0.26MB），视频绝不能放进主包。

---

## 八、目录约定

```
d:\project\menu_app\
├─ generated-videos\              # 成片输出
│   └─ r1\                        # 单道菜的镜头片段（shot01.mp4 … shot09.mp4）
├─ tools\video\
│   ├─ make_recipe_video.py       # 拼接 + 压制脚本
│   └─ storyboards\               # 分镜提示词 JSON
│       └─ r1-chicken-brown-rice.json
└─ lightdine-miniprogram\cloudfunctions\seed\recipes.json   # 填 videoUrl / videoPoster
```
