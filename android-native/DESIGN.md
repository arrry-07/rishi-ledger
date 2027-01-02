# 日拾 Android 原生设计系统（DESIGN.md）

> **定位**：`android-native/` 的原创设计系统真源与 AI 协作指南。与 [`../docs/DESIGN_SPEC.md`](../docs/DESIGN_SPEC.md) 保持一致，代码单一真源位于 `core/designsystem/`。  
> **设计方向**（2027-01-01 v4 旗舰重构定稿）：**「霜瓷松曜 · Alabaster & Carbon Spruce」**——对标 Apple（iOS 26 开放式数字主角与纯正中性色阶）、Google Material 3 Expressive（分离式悬浮底栏+独立圆形主 FAB、Bento 卡片、强字号反差）、Telegram（清爽内嵌分组列表与极净图标）与 Claude（低疲劳极微暖中性底与暖墨），彻底告别 v2 泛黄米色调（`#F6F1E8`）与 v3 冷蓝灰 B2B 模板感（`#F3F5F8` / `#3451E8` / 蓝黑暗泥）；仅保留 **「霜瓷浅色」+「炭曜暗色」（默认跟随系统自动切换）**，零「瑞士」第 3 主题、零「拾宝」像素桌宠、零冗余装饰噪音。

---

## 1. Visual Theme & Atmosphere

- **气质关键词**：清净、柔和、建筑感数字秩序、低疲劳、一手直达。
- **单一光学秩序（非拼贴）**：
  - **画布与空气感（Apple + Claude + iOS Native）**：霜瓷浅色以极微暖霜瓷白 `#F5F5F2` 为底层画布，顶部铺设柔和矿雾氛围光幕（`#E4EEEA` + 右上暖丝微光 `#F6EEDC`），托起纯白 `#FFFFFF` `24dp` 大圆角卡片；炭曜暗色（Apple / Linear / Revolut）采用纯正中性 OLED 炭黑四阶梯 `#0C0C0E → #161618 → #1F1F23 → #27272C` + 顶缘松烟微雾 `#102420` 与 `0.5dp` 顶部微光细边 `#22FFFFFF`，彻底消除泥浊蓝黑。
  - **单一高级点睛与严格 CTA 契约**：全站确认、提交、新建、速记 `+` FAB、存入、保存等**唯一核心主 CTA**统一采用**深岭松青 Alpine Spruce** `brandAccent`（浅色 `#0E6B5C` 配纯白字 `6.41:1` / 深色荧玉松绿 `#4CD1B4` 配深松墨 `#0A1C18` `9.30:1`）；丝绒炭/霜白 `brandPrimary`（浅 `#181816` / 深 `#F3F3EF`）专司高对比筛选态与今日锚点圆标；收入森绿与超支砖红严格解耦。
  - **柔和松雾焦点主卡（取代突兀黑砖）**：`RishiHeroCard` 浅色为丝雾浅松渐变 `#E9F4F0 → #F5FAF8` 配深松墨 `#112A25`（`>12.5:1`），深色为深曜松岩渐变 `#132622 → #0F1D1A` 配霜白 `#F3F6F5`（`>14:1`），`28dp` 圆角，仅用于洞察本期总支出主角卡与攒钱罐总览卡。
- **反 AI 模板纪律**：拒绝电工蓝/霓虹紫、卡片套卡片、设置页彩虹糖果方块、硬分割线后台顶栏与机械感全大写英文口号。

## 2. Color Palette & Roles

组件层与全部功能模块禁止硬编码 `Color(0x`，一律从 `RishiTheme.colors` 读取（历史别名 `PorcelainColors`/`ObsidianColors`/`PaperColors`/`CharcoalColors` 保留兼容并指向 `AlabasterColors`/`CarbonColors`；`RishiThemeContrastAndAliasTest` 在纯 JVM 单测中逐项校验含合成渐变的全部 WCAG AA 矩阵）。

### 2.1 表面与文字阶梯

| Token | 霜瓷浅色（Alabaster） | 炭曜暗色（Carbon） | 用途 |
| --- | --- | --- | --- |
| `canvas` | `#F5F5F2` | `#0C0C0E` | 底层画布与 Edge-to-Edge 透明系统栏底色 |
| `atmosphereTop / Glow` | `#E4EEEA / #F6EEDC` | `#102420 / #1B2320` | 主屏顶部柔和氛围光幕（仅用于 `RishiAtmosphereBackdrop` 背景层） |
| `surface` | `#FFFFFF` | `#161618` | 前景主卡片、内嵌分组容器、Bento 卡片 |
| `surfaceElevated` | `#FFFFFF` | `#1F1F23` | 底部速记 Sheet、弹窗、浮层容器 |
| `navSurface` | `#FAFCFCFA` | `#FA18181C` | 分离式悬浮底栏高不透度磨砂感表层 |
| `surfaceTinted` | `#EEEDE8` | `#27272C` | 未选中胶囊、进度底槽、分段轨道 |
| `surfaceControl / Muted / Key` | `#F3F2EE / #E7E5DE / #F4F3EF` | `#212126 / #2D2D33 / #232328` | 输入框/分类圆标柔底、运算键、无边框数字触感键面 |
| `surfaceSwitchTrackOff / ThumbOff` | `#D4D2CA / #FFFFFF` | `#35353C / #E2E1DC` | 自绘高对比开关关闭态轨道与滑块（暗色开启态为深绿轨配纯白滑块消除黑洞感） |
| `outlineSubtle / Strong` | `#E8E6E0 / #CFCBC2` | `#26262B / #3B3B42` | `0.5dp` 极细轮廓线/缩进分割线、输入框默认描边与图表准星 |
| `surfaceTopEdge` | `#E6FFFFFF` | `#22FFFFFF` | 卡片与悬浮导航栏 `0.5dp` 顶部微光细边 |
| `scrim / scrimDark` | `#52141412 / #F20A0A0C` | `#A8050507 / #F5050507` | 全屏弹窗/Sheet 统一暖炭遮罩（`useCustomScrim` 保浅色状态栏高对比）与看图灯箱黑幕 |
| `heroSurface → End / Border` | `#E9F4F0 → #F5FAF8 / #C9E2DA` | `#132622 → #0F1D1A / #274B42` | 柔和松雾焦点主卡（洞察总支出卡、攒钱罐总览卡） |
| `navPillSelected` | `#E7F4F0` | `#15302A` | 分离式底栏弹簧滑动柔底选中滑块 |
| `disabledContainer / Content` | `#E6EFEA / #4F6B64` | `#1B2825 / #7D9A92` | 低饱和浅松青禁用主按钮（与中性灰二级胶囊清晰区分） |
| `snackbarContainer / Content / Action` | `#1C1C1A / #F6F5F2 / #5CE0C4` | `#242429 / #F3F3EF / #56D8BC` | 底部反馈浮条与撤销按钮 |
| `inkPrimary` | `#161614` | `#F3F3EF` | 标题、核心金额、主文案（浅 `18.1:1` / 深 `16.2:1`） |
| `inkSecondary` | `#5C5A54` | `#A2A09A` | 副标、账户与日期、次级文字（浅 `6.9:1` / 深 `6.9:1`） |
| `inkTertiary` | `#6C6962` | `#8F8D86` | 占位符、辅助说明、弱刻度与环图「其余项」（全过 AA） |

### 2.2 主操作点睛、语义色与四阶矿青热力色盘

| Token | 霜瓷浅色 | 炭曜暗色 | 配对淡底 Wash（浅 / 深） | 用途 |
| --- | --- | --- | --- | --- |
| `brandAccent / OnAccent` | `#0E6B5C / #FFFFFF` | `#4CD1B4 / #0A1C18` | `#E7F4F0` / `#142D28` | 全站唯一核心主 CTA（独立 `+` FAB、记一笔、确认、存入、+新目标、保存、选图、登录）与峰值柱 |
| `brandInk` | `#0D6658` | `#56D8BC` | — | 激活文字、图标、细边框与输入框聚焦描边 |
| `brandPrimary / OnPrimary` | `#181816 / #FFFFFF` | `#F3F3EF / #141412` | — | 高对比筛选激活胶囊与今日日期实心圆标 |
| `onSolidLight` | `#FFFFFF` | `#FFFFFF` | — | 恒定纯白前景（实心语义危险删除钮、暗色开关滑块、看图灯箱控件） |
| `progressCalm` | `#0E6B5C` | `#4CD1B4` | — | 预算低于 75% 时的沉静松青进度色 |
| `semanticIncome / Solid` | `#16754A / #137248` | `#4AD696 / #167D50` | `#E7F5ED` / `#112A21` | 收入金额、近六月收入柱与暗色开关开启轨 |
| `semanticDanger / Solid` | `#C42E2E / #BF2626` | `#F57A7A / #C93030` | `#FCEFEE` / `#33181B` | 超支、左滑删除底与报错；实心删除钮配 `onSolidLight` 白字 |
| `semanticWarning` | `#9A5708` | `#F2BE58` | `#FBF3E4` / `#2E2414` | 离线、AI 降级/限流、待处理 |
| `toneGold / toneTeal / tonePlum` | `#8F5B12 / #0E6B5C / #6C4B8E` | `#E6B55C / #56D8BC / #B992E6` | — | 记事状态点、日均线参考色与轻量语义点缀（不用于设置列表彩虹方块） |
| `heatTier1..4` | `#EAF4F1 / #CDE7DF / #A6D7CA / #156E5D` | `#12231F / #193730 / #1F4E43 / #1E6B59` | — | 账本无格线浮块月历四阶矿青热力色盘；通过 `heatIncomeDot(level)` / `heatJournalDot(level)` 保证 1–4 阶双语义点与文字全过 WCAG 对比度 |

### 2.3 八大分类莫兰迪矿物色盘

列表与速记仅使用克制圆形柔底徽标（`CategoryBadge`：`36dp` 圆形、浅 10% / 深 16% alpha + `18dp` 线性图标），**设置页全部改用无彩底 `20dp` 纯净线性图标**；同时完整兼容历史 6 枚旧分类标识（`coral/clay/slate/sand/ochre/pine`）：
`food` 暖陶土 `#B35836` / `#E59473`（兼作近六月支出柱色） · `move` 雾青蓝 `#2D6F96` / `#6CB4DB` · `digital` 暮靛 `#5658A8` / `#979AE8` · `home` 苍松青 `#237A67` / `#5CC7AE` · `fun` 藕荷紫 `#854D8E` / `#C48FD0` · `social` 茜草玫 `#B84A62` / `#E8879C` · `learn` 苔原绿 `#467836` / `#86C473` · `other` 暖岩灰 `#64635E` / `#A2A09A`。

## 3. Typography Rules

- **合规真多字重双字体策略**：
  - **中文 UI & 标题（`RishiUiFont`）**：随包内嵌华为官方原版未修改 **`HarmonyOS Sans SC`** 三静态字重（`harmonyos_sans_sc_regular.ttf` 400 / `medium.ttf` 500 / `bold.ttf` 700），许可原件留存于 [`core/designsystem/LICENSE-HarmonyOS-Sans.txt`](core/designsystem/LICENSE-HarmonyOS-Sans.txt) 并随 APK 自动打包至 `assets/licenses/`，设置页页脚显式展示「字体鸣谢：HarmonyOS Sans SC · Inter · 查看许可」且支持点击阅读完整条款；
  - **数字 / 日期 / 图表（`RishiDisplayNumFont` & `RishiHeroNumFont`）**：升级内嵌官方 SIL OFL 1.1 **`Inter[opsz,wght].ttf`**（`inter_var.ttf`，876 KB，API 26+ 原生支持可变光学字号 `opsz=18..32` 与字重 `400/500/600/700`，强制启用 `tnum, lnum, cv05, ss01`），许可原件留存于 [`core/designsystem/LICENSE-Inter-OFL.txt`](core/designsystem/LICENSE-Inter-OFL.txt) 并随 APK 自动打包至 `assets/licenses/`，彻底替代偏宽厚的 `Manrope`。
- **旗舰字阶反差（Hero-to-Body 达 3.0×+）**：
  - `heroFigure`：`42sp Medium`，`Inter Display (opsz=32)`，`lineHeight = 50sp`，`letterSpacing = -1.2sp`（克制 Medium 取代笨重 Bold；货币 `¥` 与小数 0.56×/0.62× 降级对齐）
  - `heroDateNumber`：`36sp Medium`，`Inter Display`，`lineHeight = 42sp`
  - `displayAmount`：`32sp SemiBold`，`Inter`，`lineHeight = 38sp`
  - `bentoMetric`：`22sp SemiBold`，`Inter`，`lineHeight = 27sp`
  - `pageTitle`：`28sp Bold`，`HarmonyOS Sans SC`，`lineHeight = 35sp`，`letterSpacing = -0.6sp`
  - `dialogTitle`：`20sp Bold`，`HarmonyOS Sans SC`，`lineHeight = 26sp`
  - `sectionTitle`：`16sp Medium`，`HarmonyOS Sans SC`，`lineHeight = 22sp`
  - `itemTitle`：`15.5sp Medium`，`lineHeight = 21.5sp` · `bodyMeta`：`13.5sp Regular` · `caption`：`11.5sp Regular`
- **字体缩放与大额保护**：`fontScale.coerceIn(0.85f, 1.35f)`。`ModalBottomSheet` 与 `RishiDialogShell` 显式透传 `hostDensity`；月历格在 `fontScale > 1.15f` 时自动切紧凑字号与扩宽圆标确保 10–31 两位日期永不裁切；汇总看板统一走 `Money.boardMetricFontSizeSp` 严格单调防撞线。

## 4. Layout & Spacing Tokens

真源对象：`RishiSpacing`、`RishiRadius`、`RishiStroke`（位于 `RishiTheme.kt`）。

- **间距网格**：`xxs = 4dp`、`xs = 8dp`、`sm = 12dp`、`md = 16dp`、`lg = 20dp`、`xl = 24dp`、`touchMin = 48dp`。
- **圆角层级**：`xs = 10dp`（浮块月历日格）< `control = 14dp`（控件/按键）< `input = 16dp`（输入框/无边框数字键）< `tile = 22dp`（Bento 卡片）< `card = 24dp`（主卡/内嵌分组容器）< `hero = 28dp`（柔和松雾焦点主卡）< `sheet = 30dp`（Bottom Sheet/弹窗）< `nav/pill = 999dp`（分离式悬浮底栏与胶囊）。
- **描边粗细**：`hairline = 0.5dp`、`standard = 1dp`、`focus = 1.5dp`。

## 5. Elevation, Atmosphere & Floating Chrome

- **主屏氛围光幕与常规卡片零重影**：`RishiAtmosphereBackdrop` 为主壳铺设柔和顶部矿雾光幕；浅色卡片依托霜瓷画布 `#F5F5F2` + 纯白 `24dp` 卡片 + 极柔 `0.5dp` 暖灰细线分层；深色采用纯中性 OLED 炭黑四阶梯 + `0.5dp` 顶部微光细边。
- **分离式双件悬浮底栏（Google M3 Expressive + Apple iOS 26）**：
  - 左侧为 `60dp` 高不透度（98%）`4-Tab` 胶囊（内嵌弹簧滑动柔底选中滑块，采用 `.offset { IntOffset(...) }` Lambda 偏移零重组）；右侧间距 `12dp` 为独立 `58dp` 圆形松青主 FAB `+`（短按速记 / 长按一段话）；
  - 底层叠加 **`108dp` 丝滑底部羽化遮罩 + `navigationBarsPadding()` 实底**，顶缘叠加 `14dp` 状态栏柔和渐隐，各主 Tab 列表底部留足 `148dp`（今日页 `contentBottomPadding + 36dp`）安全滚动区，彻底杜绝透字重影、狭缝残字与末卡遮挡；
  - 所有二级子页（「拾光集」与设置 5 大子页）统一采用无分割线通透顶栏（圆形返回钮 + `22sp` 标题直接落于氛围画布）并隐藏悬浮底栏，`SubpageScaffold` 底缘叠加渐变护城河。

## 6. Core Primitives（`core/designsystem/components/`）

- `RishiAtmosphereBackdrop` / `RishiCard` / `RishiHeroCard` / `RishiGroupedCard`：主屏顶部氛围光幕、零硬影大圆角白/炭卡、柔和松雾焦点主卡、Telegram/Apple 风格 `66dp` 缩进细线内嵌分组容器。
- `DualWeightAmount` / `RollingDigitAmount`：基于 `Inter` 可变光学字号的等宽双权/逐位滚动金额（速记键盘实时输入禁滚）。
- `RishiIconButton`（默认 `48dp` 触控热区）/ `RishiActionButton`（默认松青主 CTA + 浅松青禁用态 + 三态锁宽）/ `RishiCopyButton`。
- `RishiSegmentedControl` / `RishiSwitch`（暗色开启态白圆滑块）/ `RishiTextField`（轻描边可见边界 + 聚焦松青描边）/ `RishiPill`（支持 `solidSelected` 与 `accentSelected` + `semantics.selected`）。
- `MoonMoodSelector` / `MoonPhaseIcon`（增强五相轮廓与阶梯辨识度）/ `RishiEmptyState`（光学居中 `52dp` 松雾圆徽空态）/ `RishiDialogShell` / `CategoryBadge`（圆形矿物柔标）/ `SwipeableTransactionRow`（28dp 边缘返回避让）/ `SyncDialogSystemBars`。

## 7. Motion & Haptics

- **减弱动效尊重**：自动读取 `ANIMATOR_DURATION_SCALE == 0f` 并注入 `LocalReducedMotion`，全部动画自动退化为 `snap()` / `EnterTransition.None`。
- **三档弹簧 + 命名贝塞尔缓动**：`Snappy`（550/0.85）、`Expressive`（380/0.78）、`Gentle`（240/0.92）；`StandardPaper` / `EmphasizedDecel` / `ExitAccel` / `DrawerEase`，高频过渡 `≤ 260ms` 且退场快于进场。
- **四档原生触觉**：`KEY_TAP` / `THRESHOLD` / `COMMIT` / `WARNING`，设置页支持总开关。

## 8. Do's and Don'ts

- **Do**：全站主 CTA 一律统一 `brandAccent / brandOnAccent`（深岭松青 / 荧玉松绿）；实心危险删除按钮前景一律用 `onSolidLight`；预算 75%/100% 阈值走 `Money.isAtLeastRatio` 精确 `BigInteger` 整分判断；预算分类管理按精确 `id != "cat-transfer"` 排除内部转账且保留合法消费类目；生物识别锁严格 `fail-closed`。
- **Don't**：不要在 `feature/`/`app/`/`components/` 硬编码 `Color(0x`；不要退回泛黄米色、电工蓝或蓝黑模板暗色；不要在设置列表挂满彩虹方块；不要使用 `AlertDialog` 裸写弹窗。

## 9. Accessibility & Quality Gate

- `RishiThemeContrastAndAliasTest` 在纯 JVM 单测中逐项校验浅/暗双主题全部表面、顶部氛围光幕合成色、导航胶囊、焦点主卡、八大分类圆标及 1–4 阶热力双语义点的 WCAG 对比度与 6 枚旧分类别名兼容；
- 状态提示永远配文字 + 图标/语义双色，不靠单一色相区分；
- 交付前必须在真机 / 隔离 AVD 实测 **霜瓷浅色 / 炭曜暗色（系统自动切换） / `1.35x` 极端大字号** 全套截图、`visual-diff` v3 vs v4 与返工对照拼盘、零崩溃 logcat 扫描与正式跨厂商 L2 独审 `PASS`。
