# 轻膳 LightDine — 微信小程序项目

> 版本：v0.1 ｜ 日期：2026-08-13 ｜ 状态：项目骨架已搭建，可运行
> 品牌：清新自然系（浅绿+白） ｜ 导航：5 Tab（首页 / 食谱库 / 计划 / 社区 / 我的）
> AppID：`wxc0f8a3d7fdc75bcf`（新注册个人小程序号）
> 云开发环境 ID：`cloud1-d2g8mbxln7845243f`（已填入 miniprogram/app.js）

---

## 一、项目结构

```
lightdine-miniprogram/
├── project.config.json          # 项目配置（已填 AppID）
├── .gitignore
├── miniprogram/                 # 小程序前端代码
│   ├── app.js                   # 全局逻辑（云开发初始化）
│   ├── app.json                 # 全局配置（5 Tab + 页面路由）
│   ├── app.wxss                 # 全局样式（品牌色板）
│   ├── sitemap.json             # 索引配置
│   └── pages/
│       ├── index/               # Tab1 首页·推荐
│       ├── recipes/             # Tab2 食谱库·浏览
│       ├── plan/                # Tab3 计划·健康管理
│       ├── community/           # Tab4 社区·互动
│       ├── profile/             # Tab5 我的·个人中心
│       ├── detail/              # 食谱详情页（核心）
│       ├── search/              # 搜索页
│       ├── tools/               # 工具分类页
│       ├── profile-setup/       # 身体档案设置页
│       └── dev/seed/            # 开发用·数据初始化工具页
└── cloudfunctions/              # 云开发云函数
    ├── login/                   # 微信登录（获取 openid）
    ├── getRecipes/              # 食谱列表查询（工具/热量/关键词筛选 + 分页）
    ├── getRecipeDetail/         # 食谱详情查询（按 id）
    ├── seed/                    # 数据初始化（index.js + categories/ingredients/recipes.json）
    └── config.json              # 云函数权限配置
```

---

## 二、页面清单（对应线框图）

| # | 页面 | 类型 | 所属 Tab | 状态 |
|---|------|------|---------|------|
| 1 | 首页·推荐 | Tab 1 | 首页 | ✅ 骨架完成 |
| 2 | 食谱库·浏览 | Tab 2 | 食谱库 | ✅ 骨架完成 |
| 3 | 食谱详情页 | 独立页 | 各Tab落地 | ✅ 骨架完成（核心） |
| 4 | 计划·健康管理 | Tab 3 | 计划 | ✅ 骨架完成 |
| 5 | 我的·个人中心 | Tab 5 | 我的 | ✅ 骨架完成 |
| 6 | 社区·互动 | Tab 4 | 社区 | ✅ 骨架完成 |
| 7 | 身体档案设置 | 独立页 | 计划/我的 | ✅ 骨架完成 |
| 8 | 搜索页 | 独立页 | 全局 | ✅ 骨架完成 |
| 9 | 工具分类页 | 独立页 | 首页入口 | ✅ 骨架完成 |

> ⚠️ 食谱库、详情页、首页、工具分类页、搜索页均已接入云数据库（真实数据）；计划页、社区页、我的页仍为前端占位数据，等待后续接入。

---

## 三、如何运行

### 前置条件
1. 安装 **微信开发者工具**（[下载地址](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)）
2. 使用你的微信扫码登录（需已绑定 `wxc0f8a3d7fdc75bcf` 这个 AppID）

### 导入步骤
1. 打开微信开发者工具 → **导入项目**
2. 目录选择：`D:\project\menu_app\lightdine-miniprogram`
3. AppID 选择：**使用小程序 AppID**（`wxc0f8a3d7fdc75bcf` 已填入 project.config.json）
4. 点击导入，等待编译完成即可预览

---

## 四、开通微信云开发（B2 决策）

1. 在微信开发者工具顶部工具栏，点击 **云开发** 按钮
2. 首次进入会提示开通，按引导创建一个云环境（免费额度可用）
3. 环境创建后，会得到一个 **环境 ID**（形如 `lightdine-xxxxxxx`）
4. 将环境 ID 填入 `miniprogram/app.js` 中的 `cloudEnvId` 字段
5. 在云开发控制台，创建数据库集合（**每个集合的权限**）：
   - `recipes`（食谱表）→ 所有用户可读，仅创建者可读写
   - `ingredients`（食材表）→ 所有用户可读，仅创建者可读写
   - `categories`（分类表）→ 所有用户可读，仅创建者可读写
   - `users`（用户表）→ 仅创建者可读写
   - `comments`（评论表）→ 仅创建者可读写
6. 部署云函数：在开发者工具中依次右键 `cloudfunctions/login`、`cloudfunctions/getRecipes`、`cloudfunctions/getRecipeDetail`、`cloudfunctions/seed` → **创建并部署：云端安装依赖**
7. **导入初始数据（推荐用 seed 云函数，绕开控制台导入的网络问题）**：
   - 在开发者工具右键 `cloudfunctions/seed` → **创建并部署：云端安装依赖**
   - 在模拟器中打开页面 `pages/dev/seed`（开发用数据初始化工具），点击「写入全部数据」即可自动把 categories（12 类）+ ingredients（80 种）+ recipes（120 道菜）写入数据库
   - 或：云开发控制台 → 云函数 → seed → 云端测试，参数填 `{}` 后运行
   - 若之前用控制台导入失败（`ECONNRESET`）导致只导入了部分数据，可在 dev/seed 页用「重置后再写入」清理重导
   - **备选**：云开发控制台 → 数据库 → 对应集合 → 导入（`cloudfunctions/seed/categories.json` / `ingredients.json` / `recipes.json`）
   - ⚠️ 控制台导入**数据文件必须是 JSON Lines 格式**（每行一个独立 JSON 对象，不能用 JSON 数组），否则报错「导入数据格式不正确」；若报 `read ECONNRESET` 是**网络连接中断**，非格式问题，请改用 seed 云函数方式写入
8. **联调验证**：部署完成后，在模拟器打开「食谱库」Tab，应能看到 120 道真实食谱；点任意一道进入详情页，能看到营养数据、食材、步骤（均来自云数据库，非 mock 数据）

> 💡 云数据库集合字段结构参考 `轻膳LightDine-食材库v0.1.md`；导入数据文件见 `cloudfunctions/seed/` 目录。

---

## 五、当前已实现 / 待接入

### ✅ 已实现（前端骨架 + 已接入云开发）
- 5 Tab 导航（首页/食谱库/计划/社区/我的）
- **首页：搜索框、今日目标、今日推荐、按工具找食谱、热门食谱（已接入 getRecipes 云函数，真实数据；今日推荐取低卡 4 道，热门取 hot 标记 4 道）**
- **工具分类页：按工具筛选 + 排序（热量/时长）（已接入 getRecipes 云函数，按 toolEn 拉取该工具下真实食谱）**
- **食谱库：工具筛选 + 热量筛选（已接入 getRecipes 云函数，真实数据）**
- **食谱详情页：封面 → 营养数据 → 食材 → 步骤 → 定时器 → 视频 → 评论 → 加入计划（已接入 getRecipeDetail 云函数，真实数据）**
- **搜索页：关键词搜索（菜名/工具/热量三重匹配）+ 历史记录（已接入 getRecipes 云函数）**
- 计划页：热量进度条、三餐列表、打卡（占位）
- 社区页：帖子瀑布流、投稿入口（占位）
- 我的页：微信授权登录、收藏/历史/档案入口（登录待接入）
- 身体档案：Mifflin-St Jeor 公式计算每日热量目标（本地计算）

### ⏳ 待接入（云开发）
- [x] 云数据库接入：recipes / ingredients / categories（已导入 12 类 + 80 种食材 + 120 道菜）
- [x] 食谱真实数据（含营养、食材、步骤）—— 120 道，覆盖 7 大厨具（平底锅/空气炸锅/微波炉/蒸锅/烤箱/电饭煲/电煮锅）各 16~18 道，早中晚加餐全覆盖，每道均配封面图
- [ ] 微信登录云函数对接（`cloudfunctions/login`）
- [x] 首页推荐、工具分类页、搜索页 接入真实数据（已全部接入 getRecipes 云函数）
- [ ] 收藏 / 历史记录持久化
- [ ] 三餐计划生成
- [ ] 购物清单
- [ ] 社区 UGC + 内容安全审核
- [ ] 云存储图片 / 视频
- [x] 食谱批量扩充（30 道 → 100 道 → **120 道**（2026-10-20 补 20 道纯主食治蛋白偏差）；正式版可继续扩到 200 道，扩前需先把配图迁云存储）

---

## 六、开发约定

### 品牌色板
| 变量 | 值 | 用途 |
|------|-----|------|
| `--primary` | `#4CAF50` | 主绿（按钮、选中态） |
| `--primary-light` | `#A5D6A7` | 浅绿 |
| `--primary-bg` | `#F5F9F2` | 页面背景 |
| `--text-main` | `#2D3A2D` | 主文字 |
| `--text-sub` | `#9BA89B` | 次要文字 |
| `--accent-orange` | `#FFB74D` | 点缀暖橙 |

### 数据规范
- 食谱 `calories` 单位：千卡（kcal）
- 食材 `amount` 单位：克（g），标注一人份
- 营养字段：`energy`（千卡）/ `protein` / `carb` / `fat`

### 页面开发顺序建议（对接云数据）
1. 先做 `cloudfunctions/getRecipes` 联调（食谱库 + 工具分类页）
2. 再做详情页 `getRecipeDetail`
3. 最后做登录 + 收藏

---

## 七、踩坑提示

| 坑点 | 说明 | 解决方案 |
|------|------|---------|
| **AppID 不匹配** | 若导入时提示 AppID 无效，可能是未绑定 | 在小程序后台 `wxc0f8a3d7fdc75bcf` 添加开发者为你的微信 |
| **云开发未开通** | 前端调用 `wx.cloud` 报错 | 必须先在工具里开通云开发，并填入 `cloudEnvId` |
| **tabBar 不显示** | 5 个 Tab 页面路径必须在 `app.json.pages` 首 5 位之一 | 当前已满足 |
| **组件样式不生效** | 用了 `--primary` 自定义属性 | 需基础库 ≥ 2.11.0，且写在 `page{}` 或 `:root` |
| **定时器页面关闭仍在走** | 详情页定时器在 onUnload 未清理会泄漏 | 已用 `onUnload` 清理 |
| **控制台导入报 `read ECONNRESET`** | 云开发控制台「数据库→导入」上传时 TCP 连接被重置（网络不稳/代理/VPN） | **非数据格式问题**。改用 `seed` 云函数程序化写入：部署 `cloudfunctions/seed` → 打开 `pages/dev/seed` 页点「写入全部数据」 |
| **控制台导入报「JSON Lines 格式」** | 用了标准 JSON 数组 `[{...}]` | 必须每行一个独立 JSON 对象，无逗号、无外层数组；当前 seed 文件已是正确格式 |

---

## 八、下一步（按优先级）

1. **开通云开发 + 建集合 + 部署 login 云函数**（动手第一步）
2. 用食材库 v0.1 数据初始化 `ingredients` 集合
3. 接入 `getRecipes` 到食谱库 + 工具分类页
4. 接入详情页数据 + 收藏
5. 继续按需求文档 P0→P1 推进

---

**一句话总结**：这是一个可运行的「轻膳 LightDine」微信小程序骨架，5 Tab + 核心详情页 + 云开发双目录结构已搭好并填入 AppID，你只需用微信开发者工具导入项目、开通云开发并部署 login 云函数即可开始联调。
