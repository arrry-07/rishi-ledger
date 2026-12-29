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
| `canvas` | `#F6F3EC` | `#121110` | 底层画布与 Edge-to-Edge 透明系统栏底色 |
| `surface` | `#FFFFFF` | `#1C1A18` | 前景主卡片、列表行、输入容器 |
| `surfaceElevated` | `#FCFBF8` | `#25221F` | 底部速记 Sheet、悬浮导航栏、弹窗 |
| `surfaceTinted` | `#EFECE4` | `#2A2622` | 未选中胶囊、进度底槽、分段轨道 |
| `outlineSubtle` | `#E6E0D4` | `#2E2A25` | 0.5dp 极细轮廓线与列表分隔线 |
| `outlineStrong` | `#CFC6B8` | `#464039` | 强控件边界、图表准星 |
| `surfaceTopEdge` | `Transparent` | `#14F3EFE8` | 深色模式卡片与导航栏 0.5dp 顶部微光细边 |
| `scrim` | `#521F1C18` | `#88000000` | 弹层背景遮罩 |
| `inkPrimary` | `#1F1C18` | `#F3EFE8` | 标题、核心金额、主文案 |
| `inkSecondary` | `#635D54` | `#A69E92` | 副标、账户与日期、次级文字 |
| `inkTertiary` | `#8C8478` | `#7E756A` | 占位符、辅助说明、弱刻度 |

### 2.2 品牌与语义色对（主色与语义色严格解耦）

| Token | Paper 浅色 | Charcoal 深色 | 配对淡底 Wash（浅 / 深） | 用途 |
| --- | --- | --- | --- | --- |
| `brandPrimary` | `#B83B28` | `#C84632` | `#F9EBE8` / `#34201C` | 唯一主 CTA（`+`、记一笔、确认）、当前 Tab（实测白字对比度浅 `5.68:1` / 深 `4.80:1`，均达 WCAG AA） |
| `semanticIncome` | `#1C7C54` | `#62C393` | `#E8F5EE` / `#1B3126` | 收入、攒钱进度、已同步徽标 |
| `semanticDanger` | `#C62828` | `#F06A64` | `#FCEAEA` / `#381F1E` | 超支、删除底、错误条（必配文字） |
| `semanticWarning` | `#B86E14` | `#E5A94C` | `#FDF3E3` / `#352A18` | 离线、AI 降级/限流、待处理提示 |

### 2.3 八大分类低饱和东方色

仅用于分类淡底圆标（`38dp` 11% alpha + `20dp` 线性图标）与洞察图表，**严禁染上主按钮**：
`food` 暖陶 `#C46835` / `#DE8857` · `move` 青黛 `#2B7A9B` / `#56A7C8` · `digital` 群青 `#5663A8` / `#8390D4` · `home` 茶金 `#9C7A2F` / `#C7A658` · `fun` 紫藤 `#8C4E8A` / `#B87BB6` · `social` 海棠 `#B54B6B` / `#DC7896` · `learn` 竹青 `#3D7A5A` / `#69AC88` · `other` 素石 `#787166` / `#A29B90`。

## 3. Typography Rules

- **字体策略**：100% 系统原生无衬线（zero webfont / zero CJK bundle bloat），所有金融数字强制启用 `fontFeatureSettings = "tnum, lnum"` 与 `DualWeightAmount` 双权排版。
- **字阶与负字距**：
  - `displayAmount`：`32sp Bold`，`lineHeight = 38sp`，`letterSpacing = -0.6sp`，`tnum, lnum`
  - `pageTitle`：`22sp SemiBold`，`lineHeight = 28sp`，`letterSpacing = -0.3sp`
  - `sectionEyebrow`：`12sp SemiBold`，`lineHeight = 16sp`，`letterSpacing = 0.4sp`（安静分组标题）
  - `itemTitle`：`15.5sp Medium`，`lineHeight = 21sp`
  - `bodyMeta`：`13sp Regular`，`lineHeight = 18sp`
  - `numericItem`：`15.5sp SemiBold`，`tnum, lnum`
  - `numericMeta`：`12sp Medium`，`tnum, lnum`
  - `caption`：`11.5sp Medium`，`tnum, lnum`
- **字体缩放**：`fontScale.coerceIn(0.85f, 1.35f)`。`DualWeightAmount` 强制 `maxLines = 1, softWrap = false, overflow = Ellipsis`；今日概览 3 指标在 `fontScale >= 1.2f` 自动切为 2+1 布局。

## 4. Layout & Spacing Tokens

真源对象：`RishiSpacing`、`RishiRadius`、`RishiStroke`（位于 `RishiTheme.kt`）。

- **间距网格**：`xxs = 4dp`、`xs = 8dp`、`sm = 12dp`、`md = 16dp`、`lg = 20dp`、`xl = 24dp`、`touchMin = 48dp`。
- **圆角层级**：`xs = 8dp`（热力格）< `control = 12dp`（按键/提示条）< `input = 14dp`（输入框/分段）< `card = 16dp`（卡片/流水行）< `nav = 22dp`（悬浮底栏）< `sheet = 24dp`（Bottom Sheet/弹窗）< `pill = 999dp`（胶囊）。
- **描边粗细**：`hairline = 0.5dp`、`standard = 1dp`、`focus = 1.5dp`。

## 5. Elevation & Depth

- **双主题卡片零投影（`shadowElevation = 0.dp`）**：
  - 浅色通过「微暖宣纸底 `#F6F3EC` + 纯净白卡 `#FFFFFF` + `0.5dp` 细线 `#E6E0D4`」区分前景舞台；
  - 深色严格执行「影消层升」：4 级暖炭明度阶梯（`#121110 → #1C1A18 → #25221F → #2A2622`）+ `0.5dp` 垂直渐变顶部微光细边（`surfaceTopEdge → outlineSubtle`）。
- **悬浮导航栏**：仅浅色允许极轻 `4dp` 投影，深色 `0dp` + 顶部微光细边，底端辅以垂直渐变遮罩避免列表内容硬切露底。

## 6. Core Primitives（`core/designsystem/components/RishiComponents.kt`）

- `RishiCard`：统一零投影卡片壳（深色自动带微光顶边）。
- `DualWeightAmount`：双权等宽金额（符号与小数 0.62x 缩档降权）。
- `RishiSectionHeader`：安静 `sectionEyebrow` 分区头 + 可选次级数字/文字动作。
- `RishiMetricTile`：紧致双权指标块（今日/本月收支）。
- `RishiStateBanner`：统一非阻断状态条（`INFO` / `INCOME` / `WARNING` / `DANGER`）。
- `RishiEmptyState`：温和行动空态卡（带清晰下一步引导）。
- `RishiDialogShell`：统一 24dp 圆角弹窗壳（内置 `SyncDialogSystemBars()`、严格 1 主按钮 + 1 中性按钮配对）。
- `RishiHairlineDivider`：统一 `0.5dp` 分割线。
- `SwipeableTransactionRow`：右滑标「值得」回弹 / 左滑软删带撤销 / 点击编辑。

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
- 交付前必须在隔离 AVD API 35 实测 **宣纸浅色 / 暖炭深色 / `1.35x` 极端大字号** 全套截图、真 App UI ↔ 本地 Cloudflare Worker 闭环、5,000 条压测与零崩溃 logcat 扫描。
