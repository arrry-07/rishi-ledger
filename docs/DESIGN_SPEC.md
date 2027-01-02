# 日拾界面与交互设计规范（Android 原生权威版）

> **生效日期**：2027-01-01（v4 旗舰级布局/色彩/字体超级重构定稿「霜瓷松曜」，全面取代旧版宣纸米色、v3 晴瓷冷蓝灰、`Manrope`/`Newsreader` 及 Web/Capacitor 三主题规范；配套 AI 友好设计令牌真源见 [`../android-native/DESIGN.md`](../android-native/DESIGN.md)）  
> **落地状态**：已在 `android-native/core/designsystem/`、`app/`、`widget/` 与全部 6 大 `feature/*` 模块全量落地，并通过隔离 AVD `cx-journal-iso35`（API 35, 1080×2340）两轮 36 屏浅色、炭曜暗色（系统自动切换）与 `1.35x` 极端大字号实屏视觉验收、`visual-diff` v3 vs v4 / R1 vs R2 多屏对照拼盘（`alignment.warning=false`）及正式跨厂商 L2 独审 `PASS`（0 P0 / 0 P1 / 0 崩溃）。  
> **适用范围**：`android-native/` 全量界面、弹层、小组件与启动资源（对应代码单一真源 `core/designsystem/`）。  
> **设计定调**：**「霜瓷松曜 · Alabaster & Carbon Spruce」**——对标 Apple（iOS 26 开放式数字主角与纯正中性色阶）、Google Material 3 Expressive（分离式悬浮底栏+独立圆形 `+` FAB、Bento 布局、强字阶反差）、Telegram（内嵌分组列表与纯净线性图标）与 Claude（极微暖中性底与低疲劳暖墨）；仅保留 **「霜瓷浅色」+「炭曜暗色」（默认跟随系统自动切换）**，零「瑞士」第 3 主题、零「拾宝」像素桌宠。

---

## 1. 四条反「平庸模板与换皮感」设计铁律

1. **彻底重构移动信息架构，绝不换皮不换骨**：废除首屏上半页被空输入框占满的旧骨架、废除所有页面雷同的全宽矩形白框堆砌、废除密集网格考勤表式月历、废除带灰框的扁平网格键盘与硬分割线后台顶栏。
2. **开放式主角脉冲 + 极净画布 + 柔和焦点**：霜瓷浅色以微暖霜瓷 `#F5F5F2` + 顶部轻柔矿雾 `#E4EEEA` 托起纯白 `24dp` 大圆角卡片；炭曜暗色采用纯正中性 OLED 炭黑四阶梯 `#0C0C0E → #161618 → #1F1F23 → #27272C` + `0.5dp` 顶边微光细边；今日首页直接将 `42sp Inter` 雕塑级月度财务脉冲立于氛围光幕之上，洞察与攒钱罐则使用柔和松雾 `RishiHeroCard` 替代突兀黑砖。
3. **单一高级点睛色与唯一主 CTA 契约**：彻底告别 B2B 电工蓝 `#3451E8` 与彩虹糖果噪音；全站核心主 CTA 统一收敛为**深岭松青 `#0E6B5C`（浅）/ 荧玉松绿 `#4CD1B4`（暗）**，双主题默认跟随系统自动切换，零第 3 主题包袱。
4. **彻底零视觉异物**：新 Android 原生端**彻底砍掉「拾宝」像素小兽**（零代码、零资源、零悬浮层、零设置开关），不遮挡数字、不与系统边缘手势抢区。

---

## 2. 双主题精确 Design Token（`core/designsystem/theme/`）

组件层与全部业务页禁止硬编码 `Color(0x`，一律从 `RishiTheme.colors` 读取，全部对比度矩阵纳入 `RishiThemeContrastAndAliasTest` 纯 JVM 机测门禁（正文与主按钮 ≥ 4.5:1，非文本图标/圆点 ≥ 3.0:1）。

### 2.1 基础表面、文字与语义色

| Token 名 | 霜瓷浅色（Alabaster） | 炭曜暗色（Carbon） | 唯一用途 |
| --- | --- | --- | --- |
| `canvas` | `#F5F5F2` | `#0C0C0E` | 底层画布、Edge-to-Edge 透明系统栏底层融色 |
| `atmosphereTop / Glow` | `#E4EEEA / #F6EEDC` | `#102420 / #1B2320` | 主屏顶部氛围光幕（仅作用于背景层） |
| `surface` | `#FFFFFF` | `#161618` | 主内容卡片、Bento 卡片、内嵌分组容器 |
| `surfaceElevated` | `#FFFFFF` | `#1F1F23` | 底部速记 Sheet、弹窗与浮层表面 |
| `navSurface` | `#FAFCFCFA` | `#FA18181C` | 分离式悬浮底栏高不透度表层（98% 防透字） |
| `surfaceTinted` | `#EEEDE8` | `#27272C` | 未选中胶囊、进度条底槽、分段轨道 |
| `surfaceControl / Muted / Key` | `#F3F2EE / #E7E5DE / #F4F3EF` | `#212126 / #2D2D33 / #232328` | 输入框/分类圆标柔底、运算键、无边框数字触感键面 |
| `outlineSubtle / Strong` | `#E8E6E0 / #CFCBC2` | `#26262B / #3B3B42` | `0.5dp` 卡片极细线与 `66dp` 缩进分割线、输入框默认描边与图表准星 |
| `surfaceTopEdge` | `#E6FFFFFF` | `#22FFFFFF` | 卡片与悬浮底栏 `0.5dp` 顶部微光细边 |
| `scrim` | `#52141412` | `#A8050507` | 全屏透明弹窗与 Sheet 统一暖炭遮罩（保浅色状态栏高对比） |
| `inkPrimary` | `#161614` | `#F3F3EF` | 标题、支出金额、核心正文（浅 `18.1:1` / 深 `16.2:1`） |
| `inkSecondary` | `#5C5A54` | `#A2A09A` | 分类副标、账户、时间戳、辅助说明（双主题 `6.9:1`） |
| `inkTertiary` | `#6C6962` | `#8F8D86` | 占位词、小数弱化、弱刻度与环图「其余项」（全过 AA） |
| `brandAccent / OnAccent` | `#0E6B5C / #FFFFFF` | `#4CD1B4 / #0A1C18` | 全站唯一核心主 CTA（独立 `+` FAB、记一笔、确认、存入、+新目标、保存、选图、登录）与趋势峰柱 |
| `brandInk / brandWash` | `#0D6658 / #E7F4F0` | `#56D8BC / #142D28` | 激活文字/图标、输入框聚焦描边、选中态与空态柔底 |
| `brandPrimary / OnPrimary` | `#181816 / #FFFFFF` | `#F3F3EF / #141412` | 高对比筛选激活胶囊与今日日期圆标 |
| `onSolidLight` | `#FFFFFF` | `#FFFFFF` | 恒定纯白前景（实心语义删除钮、暗色开关滑块、暗黑灯箱控件） |
| `heroSurface → End / Border` | `#E9F4F0 → #F5FAF8 / #C9E2DA` | `#132622 → #0F1D1A / #274B42` | 柔和松雾焦点主卡（洞察总支出主角卡、攒钱总览卡） |
| `semanticIncome / Solid` | `#16754A / #137248` | `#4AD696 / #167D50` | 收入金额、近六月收入柱、攒钱进度与暗色开关开启轨 |
| `semanticDanger / Solid` | `#C42E2E / #BF2626` | `#F57A7A / #C93030` | 超支、左滑删除与报错；实心删除钮配 `onSolidLight` 白字 |
| `semanticWarning` | `#9A5708` | `#F2BE58` | 离线、AI 降级/限流、待处理（配柔琥珀淡底） |
| `toneGold / toneTeal / tonePlum` | `#8F5B12 / #0E6B5C / #6C4B8E` | `#E6B55C / #56D8BC / #B992E6` | 记事状态点与均线参考色（不用于设置列表彩虹方块） |
| `heatTier1..4` | `#EAF4F1 / #CDE7DF / #A6D7CA / #156E5D` | `#12231F / #193730 / #1F4E43 / #1E6B59` | 无格线月历四阶矿青热力色盘（全 1–4 阶文字与收入/记事双点经单测校验达标） |

### 2.2 八大默认分类色盘（莫兰迪矿物八色）

列表与速记分类徽标采用 **「36dp 圆形矿物柔底（浅 10% / 深 16% Alpha）+ 18dp 线性图标」**；设置页改用无彩底 `20dp` 纯净线性图标；完整兼容既有 6 枚旧 `colorToken` 别名（`coral/clay/slate/sand/ochre/pine`）：

| `colorToken` / 分类 | 浅色实色 | 深色实色 | 气质参考 |
| --- | --- | --- | --- |
| `food`（餐饮） | `#B35836` | `#E59473` | 暖陶土（兼作近六月支出柱色） |
| `move`（交通） | `#2D6F96` | `#6CB4DB` | 雾青蓝 |
| `digital`（购物/数码） | `#5658A8` | `#979AE8` | 暮靛紫 |
| `home`（居家） | `#237A67` | `#5CC7AE` | 苍松青 |
| `fun`（娱乐） | `#854D8E` | `#C48FD0` | 藕荷紫 |
| `social`（社交） | `#B84A62` | `#E8879C` | 茜草玫 |
| `learn`（学习） | `#467836` | `#86C473` | 苔原绿 |
| `other` / `stone`（其他） | `#64635E` | `#A2A09A` | 暖岩灰 |

---

## 3. 图标体系与品牌启动资源规范

- **彻底废弃旧版笨重剪影与彩虹方块**：导航与操作图标全部为 **24dp 光学网格、`1.75dp` 圆头描边**原生 Compose `ImageVector`（零外链图标字体、零 Unicode 符号兜底）；设置分组统一无彩底线性图标。
- **应用图标与 Android 12+ 启动印章**：Adaptive Icon 背景对齐丝绒炭 `#161614`，`dev.rishi.ledger.next` 双包验收变体的 `NEXT` 徽章采用深岭松青 `#0E6B5C` 收纳于 `66/108` 安全圆内（零裁切）；独立 `ic_splash_seal`（`180dp`）采用丝绒炭方圆章 + 荧玉松绿 `#4CD1B4` 点睛圆点，匹配霜瓷浅（`#F5F5F2`）与炭曜暗（`#0C0C0E`）启动底色。

---

## 4. 排版与金额数字规范

- **合规真多字重双字体体系**：
  1. **中文正文与大标题（`RishiUiFont`）**：随包内嵌华为官方原版未修改 **`HarmonyOS Sans SC`** 三静态字重（`Regular 400` / `Medium 500` / `Bold 700`，许可 [`LICENSE-HarmonyOS-Sans.txt`](../android-native/core/designsystem/LICENSE-HarmonyOS-Sans.txt) 自动随 APK 打包至 `assets/licenses/`，设置页页脚显式鸣谢并支持点击查看完整条款），全机零伪粗体发糊；
  2. **日期、金额与图表数字（`RishiHeroNumFont` / `RishiDisplayNumFont`）**：随包内嵌官方 SIL OFL 1.1 **`Inter[opsz,wght].ttf`** 可变光学字号无衬线字体（`inter_var.ttf`，876 KB，API 26+ 支持 `opsz=18..32` 与 `400/500/600/700` 字重，强制 `tnum, lnum, cv05, ss01`，许可 [`LICENSE-Inter-OFL.txt`](../android-native/core/designsystem/LICENSE-Inter-OFL.txt) 自动随 APK 打包至 `assets/licenses/`）。
- **大字号与大额防裁切纪律**：支持 `fontScale.coerceIn(0.85f, 1.35f)`，`ModalBottomSheet` 与 `RishiDialogShell` 透传 `hostDensity`；月历格在 `fontScale > 1.15f` 时自动切紧凑字阶并放宽日期圆标确保 10–31 两位日期永不裁切；账本与洞察汇总指标统一经 `Money.boardMetricFontSizeSp` 严格单调自适应。

---

## 5. 间距、形状、悬浮场域与 Edge-to-Edge

- **一等令牌真源**：`RishiSpacing`、`RishiRadius`（`10/14/16/22/24/28/30/999dp`）、`RishiStroke`、`LocalReducedMotion`、`Modifier.rishiPressScale` 详见 [`../android-native/DESIGN.md`](../android-native/DESIGN.md)。
- **分离式双件悬浮底栏与顶部柔雾过渡**：
  - 底部升级为 **左 `60dp` 高不透度（98%）4-Tab 胶囊（弹簧柔底滑块）+ 右 `12dp` 分离 `58dp` 独立圆形松青 `+` FAB**；底层叠加 **`108dp` 丝滑底部羽化遮罩 + `navigationBarsPadding()` 实底**，顶缘叠加 `14dp` 状态栏轻羽化层，各主 Tab 底部留足 `148dp`（今日页 `contentBottomPadding + 36dp`）滚动安全区，彻底消除底栏透字、狭缝残字与末卡遮挡；
  - 所有二级独立子页（「拾光集」与设置 5 子页）统一隐藏悬浮底栏并采用无分割线通透顶栏，底部叠加渐隐护城河。
- **彻底 Edge-to-Edge**：通过 `enableEdgeToEdge()` 无缝穿透透明状态栏与手势导航栏；弹窗统一经 `RishiDialogShell`（全屏透明窗口 + 自定义暖炭 `scrim` 保浅色状态栏高对比）。

---

## 6. 信息架构与 4+1 分离导航拓扑

保留简洁 **4 Tab + 1 独立圆形松青 `+` FAB**，全部顶层 Tab 状态与滚动位置经 `SaveableStateHolder` **严格保活（Multi-BackStack）**：

| 导航位 | 页面 | 核心职责与 v4 布局跃迁 |
| --- | --- | --- |
| Tab 1 | **今日**（默认首页） | ① 透明顶栏集成 `< 12月27日 · 周日 >` 日期胶囊（下附农历/节气）+ 2 枚圆形工具盘按钮（搜索/切主题）；② **首屏开放式主角财务脉冲**直接立于矿雾画布（`42sp Inter Medium` 剩余/超支大数 + 建筑感 `7dp` 进度带与节奏刻度）；③ **双栏 Bento 脉搏行**（左：今日支出与笔数；右：今日一念 + 东方五相月色，一触开启合并弹窗）；④ 3 枚轻盈快捷记录胶囊（一句话 / 拍小票 / 写记事）+ 本周活页周刊卡片；⑤ `66dp` 缩进细线内嵌分组今日账单 + 折下分类预算、非线性可见最近七天松青柱图、攒钱速览与无框每日一句。 |
| Tab 2 | **账本** | `27sp` 大标题月份头 → **两层非对称月度概览卡**（突出本月支出大数 + 右侧结余胶囊，下栏展示收入与活跃天数）→ 胶囊搜索框 + 丝绒炭高对比筛选条 → **无格线 `10dp` 浮块四阶矿青热力月历**（1.35x 两位日期零裁切，收入/记事双语义点居中不撞日期圆）→ `animateItem()` 内嵌分组流水流。 |
| 右侧独立 FAB | **`+`（3 秒速记 Sheet）** | `30dp` 顶圆角抽屉 + 胶囊模式分段（「速记 / 一段话 / 拍小票 / 记事」）+ 胶囊流向切换 + `36sp Inter` 零延迟双权金额 + 无边框圆形 4×2 分类网格 + 账户横滑（1.35x 紧凑芯片四账户完整）与「连记」解耦 + **无边框 `16dp` 圆角触感键盘**与松青确认键；拍小票补充说明置主 CTA 上方；记事日期/高光/照片与 6 枚心情分双行零裁切。 |
| Tab 3 | **洞察** | `28sp` 大标题 + 导出海报 + 周期胶囊分段 → **柔和松雾 `RishiHeroCard` 本期总支出主角卡 + 2 列 Bento 副卡（总收入 / 净结余）** → 胶囊日粒度趋势图（`6dp` 非零保底圆帽 + 均线标签按 `focusedBarIndex ?: peakIdx` 动态左右避让）→ 矿物色精雕环图与排行 → **收入森绿 vs 支出暖陶土解耦的近六月双柱对照** → `01–05` 序号 Top 5 分组卡 + v4 同源 `Inter`+`HarmonyOS Sans SC` PNG 报告海报。 |
| Tab 4 | **我的** | `28sp` 大标题 + 圆形云端图标同步卡 + 双栏 `96dp` 纵向 Bento 入口直达 **「拾光集」**（生活回顾时间轴末项收口 / 攒钱罐柔和松雾 `RishiHeroCard` + 统一松青 `+ 新目标`/`存入`/`确认存入` + 自动聚焦小数键盘弹窗 / 光学居中照片墙与灯箱）+ **零彩虹方块纯净线性图标内嵌分组设置** + 「跟随系统 / 霜瓷浅色 / 炭曜暗色」预览卡 + 页脚「字体鸣谢：HarmonyOS Sans SC · Inter」+ 5 个无分割线通透顶栏全屏子页（预算管理按 `cat-transfer` 精确过滤且区分脏态「保存」/「已存」）。 |

---

## 7. 交互、手势、物理动效与 4 档原生触觉规范

### 7.1 导航返回与键盘联动
- **原生预测性返回（Predictive Back）**：支持 Android 14/15 边缘侧滑实时露底页。
- **键盘逐帧跟手**：基于 `WindowInsetsAnimation` + `imePadding()`，软键盘升起/收起过程中弹窗与底部提交条贴合键盘上沿无遮挡；存入弹窗自动聚焦金额框并调起 `KeyboardType.Decimal` 数字键盘。

### 7.2 核心手势仲裁
- **列表行跟手滑动（`AnchoredDraggable`）**：右滑标「值得」/ 左滑软删除带撤销，避让屏幕左右 28dp 系统返回边缘，点击编辑保留完整等价入口（WCAG 2.5.7）。
- **抽屉下拉关闭（`ModalBottomSheet`）**：采用 Material 3 原生 `ModalBottomSheet(skipPartiallyExpanded = true)` 支持手势下拉关闭。
- **页内真实翻页与看图灯箱**：支持今日切日/月历切月滑动，缩略图灯箱支持双指缩放、双击定点放大与未放大态垂直下滑缩放退场。

### 7.3 物理弹簧与无障碍静默
- 三档弹簧：`Snappy`（550/0.85）、`Expressive`（380/0.78）、`Gentle`（240/0.92）；
- 命名贝塞尔曲线：`StandardPaper` `(.20,.70,.20,1)`、`EmphasizedDecel` `(.23,1,.32,1)`、`ExitAccel` `(.40,0,1,1)`、`DrawerEase` `(.32,.72,0,1)`，全站高频过渡 `≤ 260ms` 且退场快于进场；
- 系统开启减弱动效（`ANIMATOR_DURATION_SCALE == 0f`）时全部动画自动静默；高频记账与列表新增严禁叠加逐条 stagger 拖沓动画。

### 7.4 四档原生触觉反馈（`VibrationEffect.Composition`）
| 语义档位 | Android 11+ 原语（低版本优雅回退） | 触发场景 |
| --- | --- | --- |
| `KeyTap` | `PRIMITIVE_LOW_TICK` | 数字键盘按键、切换 Tab、图表滑过柱子 |
| `Threshold` | `PRIMITIVE_TICK` | 账目行滑动/抽屉下拉越过触发阈值 |
| `Commit` | `PRIMITIVE_THUD` | 记账落笔、右滑确认自动记账、攒钱存入 |
| `Warning` | 双短震波形 | 软删除、校验失败、超支警示 |

### 7.5 加载、空态与错误态
- **冷启动零遮罩**：依靠 Baseline Profiles + Room 局部查询直接落入今日内容；
- **全面乐观更新（Optimistic UI）**：记账、标星、删除瞬时更新 UI，后台协程静默写库与防抖同步；
- **光学居中空态与非阻断错误态**：全站空态采用居中 `52dp` 松雾圆徽卡；断网、云同步冲突、AI 429 限流仅展示可恢复轻提示条，绝不锁死本地记账。
