# 日拾 Android 原生设计系统（DESIGN.md）

> **定位**：`android-native/` 的原创设计系统真源与 AI 协作指南。与 [`../docs/DESIGN_SPEC.md`](../docs/DESIGN_SPEC.md) 保持一致，代码单一真源位于 `core/designsystem/`。  
> **设计方向**：方案 A「克制东方纸韵 · 升级版」——宣纸浅色（Paper）与暖炭深色（Charcoal）双主题默认跟随系统自动切换；零「瑞士」第 3 主题、零「拾宝」像素桌宠、零冗余阴影与装饰噪音。

---

## 1. Visual Theme & Atmosphere

- **气质关键词**：安静、可信、暖纸、账簿感、手边随手可记。
- **反 AI 模板纪律**：
  - 拒绝紫蓝/霓虹渐变、发光边框、卡片套卡片（Cardocalypse）、装饰性小红点与多字体混排；
  - 每一屏品牌朱印赤面积严格控制在 **≤ 5%**，只用于唯一主操作 CTA、激活态与关键锚点；
  - 不使用全大写英文口号眉题，不使用开发术语充当普通用户文案。
- **设计参考来源说明**：结构与细节纪律参考自公开原则（暖纸墨阶与单一主色纪律、金融 `tnum` 与零阴影细线层次、暗色四级明度与顶边微光、减弱动效与按压反馈），所有色值、比例、命名与文案均为日拾原创，未照搬任何第三方设计文件。

## 2. Color Palette & Roles

组件层禁止硬编码色值，一律从 `RishiTheme.colors` 读取。

### 2.1 表面与文字阶梯

| Token | Paper 宣纸浅色 | Charcoal 暖炭深色 | 用途 |
| --- | --- | --- | --- |
| `canvas` | `#F6F1E8` | `#141311` | 底层画布与 Edge-to-Edge 透明系统栏底色 |
| `surface` | `#FDFBF7` | `#1E1C19` | 前景主卡片、列表行、输入容器（4 级宣纸阶梯） |
| `surfaceElevated` | `#FFFFFF` | `#272420` | 底部速记 Sheet、悬浮导航栏、弹窗、浮焦随手记卡 |
| `surfaceTinted` | `#EDE6DA` | `#302C27` | 未选中胶囊、进度底槽、浅色分段轨道 |
| `outlineSubtle` | `#E4DBCD` | `#36312B` | 0.5dp 极细轮廓线与列表分隔线 |
| `outlineStrong` | `#CFC3B1` | `#524B42` | 强控件边界、图表准星 |
| `surfaceTopEdge` | `Transparent` | `#20F5EFE6` | 深色模式卡片与导航栏 0.5dp 顶部微光细边 |
| `scrim` | `#521F1C18` | `#99000000` | 全屏透明弹层自定义暖色遮罩 |
| `inkPrimary` | `#231F1B` | `#F3EEE6` | 标题、核心金额、主文案 |
| `inkSecondary` | `#575046` | `#B0A79A` | 副标、账户与日期、次级文字 |
| `inkTertiary` | `#6F675C` | `#968D80` | 占位符、辅助说明、弱刻度（实测浅 `4.95:1` / 深 `4.72:1` 达 AA） |

### 2.2 品牌与语义色对（主色与语义色严格解耦）

| Token | Paper 浅色 | Charcoal 深色 | 配对淡底 Wash（浅 / 深） | 用途 |
| --- | --- | --- | --- | --- |
| `brandPrimary` | `#B83B28` | `#C84632` | `#F7E8E4` / `#38221E` | 唯一主 CTA（`+`、记一笔、确认，白字浅 `5.68:1` / 深 `4.80:1`） |
| `brandInk` | `#B83B28` | `#F28B79` | — | 激活态文字、图标、细边框（深色提亮防暗红糊字） |
| `progressCalm` | `#5D6B5E` | `#8AA08C` | — | 预算低于 75% 时的平静墨绿进度色 |
| `semanticIncome` | `#266F4D` | `#6BC798` | `#E7F2EC` / `#1C3328` | 收入、攒钱进度（深色实心「存入」钮用 `#1F6E4A` 配白字 `6.20:1`） |
| `semanticDanger` | `#BD342B` | `#F27871` | `#FAEAE8` / `#3B2120` | 超支、删除底、错误条（深色实心删除钮用 `#BA3830` 配白字 `5.68:1`） |
| `semanticWarning` | `#8A4E0B` | `#E8B058` | `#FBF1E1` / `#382C19` | 离线、AI 降级/限流、待处理（浅色对淡底实测 `5.91:1`） |
| `toneGold / toneTeal / tonePlum` | `#A67838 / #357380 / #7E5580` | `#D9AE66 / #6FB3BE / #C194C4` | — | 设置页三色系温润引导图标与趋势均线标尺 |

### 2.3 八大分类低饱和东方色

仅用于分类淡底圆标（`38dp` 11% alpha + `20dp` 线性图标）与洞察图表，**严禁染上主按钮**：
`food` 暖陶 `#B86336` / `#E59564` · `move` 青黛 `#33738E` / `#6BB7D4` · `digital` 群青 `#546296` / `#96A3E0` · `home` 茶金 `#947435` / `#D4B56A` · `fun` 紫藤 `#835280` / `#C88EC6` · `social` 海棠 `#A64D68` / `#E589A6` · `learn` 竹青 `#3C7357` / `#74BC96` · `other` 素石 `#736B60` / `#B0A89C`。

## 3. Typography Rules

- **字体策略**：数字与日期采用随包内嵌 SIL OFL 1.1 授权 **`Newsreader` 可变衬线字体**（`core/designsystem/src/main/res/font/newsreader_var.ttf`，许可 [`LICENSE-Newsreader-OFL.txt`](core/designsystem/LICENSE-Newsreader-OFL.txt)，API 26+ 支持 400/500/600/700 字重与 `opsz=24`）；中文编辑标题与每日一句复用系统 **`FontFamily.Serif`**（设备 `NotoSerifCJK`，**`editorialTitle`/`pageTitle` 固定 `FontWeight.Medium` 防 Android 10 Skia 伪粗体发糊**）；列表与 UI 正文使用系统原生无衬线（零中文字体包体负担）。所有金融数字强制启用 `fontFeatureSettings = "tnum, lnum"` 与 `DualWeightAmount` 双权排版。
- **字阶与负字距**：
  - `heroDateNumber`：`44sp Medium`，`Newsreader`，`tnum, lnum`
  - `displayAmount`：`30sp SemiBold`（QuickAdd 主角 `32sp`，`1.35x` 适度突破非线缩放封顶至 `~1.20x`），`Newsreader`，`tnum, lnum`
  - `editorialTitle`：`20sp Medium`，`FontFamily.Serif`，`lineHeight = 27sp`
  - `pageTitle`：`19sp Medium`，`FontFamily.Serif`，`lineHeight = 25sp`
  - `editorialQuote`：`14sp Regular`，`FontFamily.Serif`，`lineHeight = 22sp`
  - `sectionEyebrow`：`12sp Medium`，`lineHeight = 16sp`，`letterSpacing = 0.2sp`
  - `itemTitle`：`14.5sp Medium`，`lineHeight = 20sp`
  - `bodyMeta`：`12.5sp Regular`，`lineHeight = 18sp`
  - `numericItem`：`15sp SemiBold`，`Newsreader`，`tnum, lnum`
  - `numericMeta`：`12sp Medium`，`Newsreader`，`tnum, lnum`
  - `caption`：`11sp Regular`，`tnum, lnum`
- **字体缩放**：`fontScale.coerceIn(0.85f, 1.35f)`。`ModalBottomSheet` 与 `RishiDialogShell` 显式透传 `hostDensity`；`DualWeightAmount` 强制 `maxLines = 1, softWrap = false, overflow = Ellipsis`。

## 4. Layout & Spacing Tokens

真源对象：`RishiSpacing`、`RishiRadius`、`RishiStroke`（位于 `RishiTheme.kt`）。

- **间距网格**：`xxs = 4dp`、`xs = 8dp`、`sm = 12dp`、`md = 16dp`、`lg = 20dp`、`xl = 24dp`、`touchMin = 48dp`。
- **圆角层级**：`xs = 6dp`（热力格）< `control = 10dp`（按键/提示条）< `input = 12dp`（输入框/分段）< `card = 14dp`（卡片/流水行）< `sheet = 24dp`（Bottom Sheet/弹窗）< `nav/pill = 999dp`（真胶囊悬浮底栏与胶囊按钮）。
- **描边粗细**：`hairline = 0.5dp`、`standard = 1dp`、`focus = 1.5dp`。

## 5. Elevation & Depth

- **双主题卡片零投影（`shadowElevation = 0.dp`）**：
  - 浅色通过「四级宣纸阶梯（`#F6F1E8 → #FDFBF7 → #FFFFFF → #EDE6DA`）+ `0.5dp` 细线 `#E4DBCD`」区分前景舞台，纯 `#FFFFFF` 仅留给悬浮底栏、速记浮卡与弹层；
  - 深色严格执行「影消层升」：4 级暖炭明度阶梯（`#141311 → #1E1C19 → #272420 → #302C27`）+ `0.5dp` 垂直渐变顶部微光细边（`surfaceTopEdge → outlineSubtle`）。
- **真胶囊悬浮导航栏**：仅浅色允许极轻投影，深色 `0dp` + 顶部微光细边；底部叠加 **104dp 两段式封底渐变遮罩 + `navigationBarsPadding()` 实底**，彻底杜绝底角与圆角缝隙透字。

## 6. Core Primitives（`core/designsystem/components/`）

- `RishiCard` / `RishiGroupedCard`：统一零投影卡片与纸页分组容器（深色自动带微光顶边）。
- `DualWeightAmount`：双权等宽金额（符号与小数 `0.78f` 缩档降权）。
- `RishiSegmentedControl`：定高弹簧滑块分段控件（按 `fontScale` 适度增高，深色轨道 `#1E1C19` / 浮起滑块 `#38332D`）。
- `RishiSwitch`：自绘高对比开关（内置 `Role.Switch` `toggleable` 语义）。
- `RishiTextField`：紧凑纸面输入框。
- `MoonMoodSelector` / `MoonPhaseIcon`：纯矢量东方五相月色心情选择器（含「很糟 / 很好」端标与 `selected` 语义，取消传 `-1` 兼容 Web 端）。
- `RishiSectionHeader` / `RishiStateBanner` / `RishiEmptyState` / `RishiDialogShell` / `RishiHairlineDivider` / `RishiPill` / `CategoryBadge`。
- `SwipeableTransactionRow`：右滑标「值得」回弹 / 左滑软删带撤销 / 点击编辑（限幅 ±96dp，单 `Text` `buildAnnotatedString`）。
- `Modifier.horizontalFadingEdge` / `Modifier.rishiHorizontalPageSwipe`：横向滚动渐隐提示与页内切日手势。

## 7. Motion & Haptics

- **减弱动效尊重**：`RishiAppTheme` 与 `ProvideRishiHaptics` 自动读取系统 `ANIMATOR_DURATION_SCALE == 0f` 并注入 `LocalReducedMotion`，所有弹簧动画在减弱动效下立即退化为 `snap()`。
- **三档弹簧**：`Snappy`（550 / 0.85）、`Expressive`（380 / 0.78）、`Gentle`（240 / 0.92）。
- **按压反馈**：仅主操作 `+` 与计算器键盘等高频控件使用 `Modifier.rishiPressScale`（0.94–0.96f），普通卡片严禁悬浮弹跳。
- **四档原生触觉**：`KEY_TAP` / `THRESHOLD` / `COMMIT` / `WARNING`，设置页支持总开关。

## 8. Do's and Don'ts

- **Do**：每张卡片与弹窗只放 **1 个** 主色操作按钮；顶部模式分段使用中性表面抬升（如速记 Sheet 4 模式 Tab），把朱印赤留给唯一确认按钮；「值得」列表金额保持 `inkPrimary` 仅以 13dp 星标点缀；所有图标按钮与箭头保持 `≥ 44–48dp` 触控热区；生物识别锁严格 `fail-closed`。
- **Don't**：不要硬编码颜色或字号；不要用 `AlertDialog` 裸写不一致弹窗；不要把彩色圆标染上主按钮；不要在无真实实时流时放闪烁指示点；不要使用纯 `#000000` 深色背景；不要把技术协议名直接堆进日常用户文案。

## 9. Accessibility & Quality Gate

- 正文与主按钮对比度 ≥ 4.5:1，核心数字 > 14:1；
- 状态提示（超支、同步异常、删除）永远配明确文字 + 图标，不靠单一红绿区分；
- 交付前必须在真机 / 隔离 AVD 实测 **宣纸浅色 / 暖炭深色 / `1.35x` 极端大字号** 全套截图、真 App UI ↔ 本地 Cloudflare Worker 闭环、5,000 条压测、零崩溃 logcat 扫描与跨厂商 L2 独审（含锁屏卸载防弹窗泄露）。
