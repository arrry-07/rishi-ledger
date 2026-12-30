# 日拾界面与交互设计规范（Android 原生权威版）

> **生效日期**：2026-12-29（彻底取代旧 Web/Capacitor 三主题与 CSS 规范；配套 AI 友好设计令牌真源见 [`../android-native/DESIGN.md`](../android-native/DESIGN.md)）  
> **落地状态**：已在 `android-native/core/designsystem/` 与 `feature/*` 完成 v2 → v2.3 全面东方纸韵重构与精修（含内嵌 `Newsreader` 可变数字字体、农历节气、东方五相月色、无框宣纸/暖炭四级阶梯、统一坐标 Canvas 趋势图与全屏设置子页），并在隔离 AVD `cx-journal-iso35`（API 35, 1080×2340）与华为 Android 10 真机（API 29, 1080×2400）完成浅色、深色与 `1.35x` 极端大字号全套对照实测与盲审复核（`0 P0 / 0 P1`）。
> **适用范围**：`android-native/` 全量界面与组件（对应代码单一真源 `core/designsystem/`）。  
> **设计定调**：**方案 A · 克制东方纸韵（彻底升级版）**——保留日拾微暖宣纸气韵与朱印赤品牌锚点，彻底淘汰旧版的桌面报刊折行、笨重实心剪影图标、泥浊色盘、多字体杂烩、「瑞士」第 3 主题与「拾宝」像素桌宠，打造真正原生旗舰级手感。

---

## 1. 四条反「廉价网页感」设计铁律

1. **绝不把桌面网页压扁进手机**：废除占屏 1/3 的大号左侧日期（`bigday`）、废除虚线输入框、废除顶栏塞满 6 个按钮、废除首页垂直堆叠 12 个功能块。
2. **明确前景舞台与静默画布**：浅色用微暖纸白画布托起纯净白内容卡片与 0.5dp 极细轮廓线；深色严格执行「影消层升」（暖炭明度阶梯 + 0.5dp 微光顶边，拒绝黑泥重影）。全屏品牌彩色占比控制在 **5% 以内**。
3. **双主题做到极致，零主题膨胀**：全站仅维护 **「宣纸浅色（Paper）」+「暖炭深色（Charcoal）」**，默认跟随系统自动切换，支持手动锁定浅色/深色。彻底砍掉「瑞士」主题与多档强调色下标包袱。
4. **彻底零视觉异物**：新 Android 原生端**彻底砍掉「拾宝」像素小兽**（零代码、零资源、零悬浮层、零设置开关），不遮挡数字、不与系统边缘手势抢区。

---

## 2. 双主题精确 Design Token（`core/designsystem/theme/`）

组件层禁止硬编码色值，一律从 `RishiTheme.colors` 读取。正文与主按钮对比度强制 **≥ 4.5:1**（WCAG AA），核心文字 **> 14:1**。

### 2.1 基础表面、文字与语义色

| Token 名 | 宣纸浅色（Paper） | 暖炭深色（Charcoal） | 唯一用途 |
| --- | --- | --- | --- |
| `canvas` | `#F6F1E8` | `#141311` | 底层画布、Edge-to-Edge 透明系统栏底层融色 |
| `surface` | `#FDFBF7` | `#1E1C19` | 主内容卡片、列表分组表面（4 级宣纸/暖炭阶梯） |
| `surfaceElevated` | `#FFFFFF` | `#272420` | 底部速记 Sheet、悬浮胶囊、浮焦随手记卡、二级浮层 |
| `surfaceTinted` | `#EDE6DA` | `#302C27` | 输入框填充底、未选中胶囊、进度条底槽 |
| `outlineSubtle` | `#E4DBCD`（0.5dp） | `#36312B`（0.5dp） | 卡片极细轮廓线、列表分割线 |
| `outlineStrong` | `#CFC3B1` | `#524B42` | 控件边界、计算器键盘细分隔 |
| `inkPrimary` | `#231F1B` | `#F3EEE6` | 标题、支出金额、核心正文 |
| `inkSecondary` | `#575046` | `#B0A79A` | 分类副标、账户、时间戳、辅助说明 |
| `inkTertiary` | `#6F675C` | `#968D80` | 输入占位词、金额小数弱化、次弱提示（实测浅 `4.95:1` / 深 `4.72:1` 达 AA） |
| `surfaceTopEdge` | `Transparent` | `#20F5EFE6` | 深色模式卡片与悬浮底栏 0.5dp 顶部微光细边 |
| `scrim` | `#521F1C18` | `#99000000` | 全屏透明弹窗自定义暖色遮罩（规避 Android 15 浮动 `FLAG_DIM_BEHIND` 状态栏反白） |
| `brandPrimary` | `#B83B28`（朱印赤） | `#C84632`（暖朱砂） | 唯一主操作按钮（`+`、确认记账）、激活 Tab（实测配 `#FFFFFF` 浅 `5.68:1` / 深 `4.80:1` ≥ 4.5:1） |
| `brandOnPrimary` | `#FFFFFF` | `#FFFFFF` | 主操作按钮纯白前景（≥ 4.5:1） |
| `brandInk` | `#B83B28` | `#F28B79` | 激活文字、图标、细边框（深色提亮防暗红糊字） |
| `brandWash` | `#F7E8E4` | `#38221E` | 选中分类底、轻提醒底 |
| `progressCalm` | `#5D6B5E` | `#8AA08C` | 预算低于 75% 的平静墨绿进度色 |
| `semanticIncome` | `#266F4D`（松石黛绿） | `#6BC798` | 收入金额、攒钱进度（深色实心「存入」钮 `#1F6E4A` 配白字 `6.20:1`） |
| `semanticIncomeWash` | `#E7F2EC` | `#1C3328` | 柔绿语义淡底（存入胶囊、成功条、已同步徽标） |
| `semanticDanger` | `#BD342B` | `#F27871` | 超支、左滑删除底、校验报错（深色实心删除钮 `#BA3830` 配白字 `5.68:1`） |
| `semanticDangerWash` | `#FAEAE8` | `#3B2120` | 柔红语义淡底（左滑删除、报错提示条） |
| `semanticWarning` | `#8A4E0B` | `#E8B058` | 待核对金额提示、离线/同步异常提醒（浅色对淡底 `5.91:1`） |
| `semanticWarningWash` | `#FBF1E1` | `#382C19` | 柔琥珀语义淡底（离线、AI 降级/限流提示条） |
| `toneGold / toneTeal / tonePlum` | `#A67838 / #357380 / #7E5580` | `#D9AE66 / #6FB3BE / #C194C4` | 设置页三色系图标与趋势均线标尺 |

### 2.2 八大默认分类色盘（克制低饱和东方色）

分类徽标统一采用 **「38dp 正圆 11% Alpha 淡底盘 + 20dp 精炼实色图标」**；深色模式下实色自动提亮明度约 18% 并适当降饱和防刺眼，同时兼容既有 `colorToken` 字段映射以保证云同步无损往返：

| `colorToken` / 分类 | 浅色实色 | 深色实色 | 气质参考 |
| --- | --- | --- | --- |
| `food`（餐饮） | `#B86336` | `#E59564` | 暖陶 |
| `move`（交通） | `#33738E` | `#6BB7D4` | 青黛 |
| `digital`（购物/数码） | `#546296` | `#96A3E0` | 群青 |
| `home`（居家） | `#947435` | `#D4B56A` | 茶金 |
| `fun`（娱乐） | `#835280` | `#C88EC6` | 紫藤 |
| `social`（社交） | `#A64D68` | `#E589A6` | 海棠 |
| `learn`（学习） | `#3C7357` | `#74BC96` | 竹青 |
| `other` / `stone`（其他） | `#736B60` | `#B0A89C` | 素石 |

---

## 3. 图标体系规范

- **彻底废弃旧版笨重剪影**：不再沿用 `src/components/icons.tsx` 的大块实心 `evenodd` 剪影路径。
- **导航与系统操作图标**：全部使用 **24dp 光学网格、1.75dp 等宽圆头描边（Round Cap / Round Join）** 矢量图标，编译为原生 Compose `ImageVector`（零外链图标字体）：
  - 未选中态：纯线性描边（`inkSecondary`）；
  - 选中态：描边叠加 20% `brandPrimary` 内部微填充（轻 Duotone 双色质感）。
- **分类图标**：20dp 精炼生活符号置于 38dp 11% 淡色圆底中，视觉重量轻盈统一。
- **应用图标**：延续「十记」朱印红 Adaptive Icon 原稿；双包并行验收期（`dev.rishi.ledger.next`）右下角叠一枚清晰简洁的 `NEXT` 角标以便同机区分。

---

## 4. 排版与金额数字规范

- **精简字体与等宽数字体系**（v2 彻底升级，兼顾东方纸韵与轻量包体）：
  1. **正文与列表 UI**：100% 使用 Android 系统原生无衬线，零中文字体包体负担；
  2. **中文编辑标题与每日一句**：复用系统 `FontFamily.Serif`（设备 `NotoSerifCJK`，`FontWeight.Medium` 防 Android 10 Skia 伪粗体发糊）；
  3. **日期与金额数字**：随包内嵌 SIL OFL 1.1 授权 **`Newsreader` 可变衬线字体**（`newsreader_var.ttf`，400/500/600/700 字重、`opsz=24`），强制启用 `fontFeatureSettings = "tnum, lnum"` 与 `DualWeightAmount` 双权排版（符号与小数 `0.78f` 缩放）。
- **字阶与弹性无障碍缩放**：支持 `fontScale.coerceIn(0.85f, 1.35f)`，`ModalBottomSheet` 与 `RishiDialogShell` 显式透传 `hostDensity`，QuickAdd 主金额 `32sp` 在 `1.35x` 下适度缩放至 `~1.20x` 且不挤压 46dp 键盘高度。

---

## 5. 间距、形状、原生材质与 Edge-to-Edge

- **Stage 2 深度原语与令牌真源**：`RishiSpacing`、`RishiRadius`、`RishiStroke` 一等令牌、`LocalReducedMotion`（自动尊重 `ANIMATOR_DURATION_SCALE == 0f`）、`Modifier.rishiPressScale` 按压缩放及 6 大核心原语（`RishiSectionHeader`、`RishiMetricTile`、`RishiStateBanner`、`RishiEmptyState`、`RishiDialogShell`、`RishiHairlineDivider`）详见 [`../android-native/DESIGN.md`](../android-native/DESIGN.md)。
- **4dp 严格网格**：页面左右安全留白 `16dp`；卡片间距 `12dp`；卡片内边距 `16dp`；圆角层级 `8dp < 12dp < 14dp < 16dp < 22dp < 24dp`；双主题卡片零投影（深色以 4 级暖炭明度阶梯 + `0.5dp` 顶边微光细边升层）；悬浮底栏采用实底不透字设计并辅以底部垂直渐变遮罩；所有弹窗统一经 `RishiDialogShell`（全屏透明窗口 + 自定义 `colors.scrim` + 严格 1 主按钮 + 1 中性按钮配对）。
- **原生实时毛玻璃**：Android 12+（API 31+）仅在 **悬浮底部导航栏** 与 **滚动吸顶顶栏** 启用原生 `RenderEffect` 实时背景模糊（模糊半径 `20dp` + 82% `surfaceElevated` 半透底 + 0.5dp 高光细边）；API 26–30 自动平滑降级为 95% 不透明表面 + 0.5dp 细边。
- **彻底 Edge-to-Edge**：通过 `enableEdgeToEdge()` 让画布与滚动列表无缝穿透透明状态栏与手势导航栏，彻底淘汰旧版分色 Drawable 与跨桥状态栏压暗补丁。

---

## 6. 信息架构与 4+1 导航拓扑

彻底重整旧版割裂的 6 页 + 顶栏 6 按钮 + 13 个设置碎片页，收口为极简 **4 Tab + 1 中心朱印快记按钮**，全部顶层 Tab 状态与滚动位置**严格保活（Multi-BackStack）**：

| 导航位 | 页面 | 核心职责与视觉重心 |
| --- | --- | --- |
| Tab 1 | **今日**（默认首页） | **无框东方纸韵**：① `Newsreader` 大号日期 + 衬线星期 + 独立整行农历/24 节气 + 极简箭头/搜索/切主题；② 纸面虚线下划线「给这一天写一句话」+ 纯矢量东方五相月色心情（含「很糟 / 很好」端标）；③ 2dp 朱印赤眉浮焦「随手记」卡；④ 动态待办收件箱条 + 今日分组流水 + 平静预算条（含前 2 分类预算）+ 可点 7 日柱（整数四舍五入）+ 攒钱条与每日一句。 |
| Tab 2 | **账本** | 无框 3 栏收支结余看板 + 紧凑搜索与渐隐筛选胶囊 + 无缝 `0.5dp` 纸格月历热力图（深色三阶暖珊瑚图例）+ 按日合并 `RishiGroupedCard` 流水组（3 位金额与转账账户零截断）。 |
| 中心钮 | **`+`（3 秒速记 Sheet）** | `36dp` 定高弹簧分段（「速记 / 一段话 / 拍小票 / 记事」）+ 无框 `32sp` 金额主角 + 高对比 4×2 分类网格 + 日期/备注/值得 + 独立渐隐账户行 + 像素对齐 4 列 46dp 计算器键盘（提交态锁定输入防丢草稿；解析预览支持行内编辑并拦截 0/负数金额）。 |
| Tab 3 | **洞察** | 单行顶栏（`周/月/年` 胶囊 + 年份月份 + 海报导出）+ 3 栏环比看板 + **统一坐标系单一 Canvas 日粒度趋势图**（28–31 细柱、Y 轴 `max/mid/0` 与网格线严格同源、活跃日均虚线）+ 环形图总计 `¥` 取整与排行 + 6 月收支对比 + 印章 PNG 海报。 |
| Tab 4 | **我的** | 顶栏云同步卡（含恢复码独立弹窗，锁屏态彻底卸载防泄露）+ 双快捷卡（生活回顾 / 攒钱罐）+ 三色图标单行设置索引 + 视觉双主题预览卡 + 5 个充裕全屏子页（预算管理含分类预算/分类与账户/固定收支/AI 配置/30 天回收站）；攒钱罐移除卡片外露垃圾桶，收口至「存入明细 / 管理目标」展开区并带二次确认。 |

---

## 7. 交互、手势、物理动效与 4 档原生触觉规范

### 7.1 导航返回与键盘联动
- **原生预测性返回（Predictive Back）**：支持 Android 14/15 边缘侧滑实时露底页，松手前可反悔滑回。
- **键盘逐帧跟手**：基于 `WindowInsetsAnimation` + `imePadding()`，软键盘升起/收起过程中底部提交条像素级贴着键盘上沿滑动；按返回键天然先收键盘、再关弹层、再退页面；打开一段话/编辑页可安全自动聚焦输入框。

### 7.2 核心手势仲裁
- **列表行跟手滑动（`AnchoredDraggable`）**：右滑标「值得」/ 左滑软删除，带橡皮筋阻尼与防误触阈值，触发后弹出带「撤销」的底部 Snackbar；所有手势避让屏幕左右 28dp 系统返回边缘，纵向滚动零劫持，且点击编辑仍保留完整等价入口（WCAG 2.5.7）。
- **抽屉下拉关闭（`ModalBottomSheet`）**：采用 Material 3 原生 `ModalBottomSheet(skipPartiallyExpanded = true)` 支持手势下拉关闭；自定义 `NestedScrollConnection` 越阈值触觉震动留作真机打磨可选增强。
- **页内真实翻页（`HorizontalPager`）**：今日切日、月历切月手指拖着下一天/下一个月的真实内容实时滑入。
- **看图灯箱（`SharedTransitionLayout`）**：点击缩略图无缝容器放大至全屏，支持双指捏合缩放、双击定点放大、下拉随背景透明度渐隐缩回原缩略图位置。

### 7.3 物理弹簧与无障碍静默
- `Snappy`（`stiffness = 550f, dampingRatio = 0.85f`）：Tab 指示器、胶囊切换、数字键盘回弹；
- `Expressive`（`stiffness = 380f, dampingRatio = 0.78f`）：Sheet 展开回弹、容器共享元素变形；
- `Gentle`（`stiffness = 240f, dampingRatio = 0.92f`）：月历折叠、金额滚动、提示条进退场；
- 系统开启减弱动效（`ANIMATOR_DURATION_SCALE == 0f`）时自动静默；高频记账确认与列表新增**严禁叠加逐条 stagger 拖沓动画**。
- **后续动效精修规划（未落地，不作为当前已实现能力）**：基于 8 大开源动效库筛选后的 Compose 原生升级清单（`CubicBezierEasing` 常量、逐位滚动金额、`animateItem` / `SharedTransitionLayout`、开关与三态锁宽按钮、复制态、管理页长按排序）统一登记在 [`docs/ROADMAP.md`](ROADMAP.md#21-后续体验打磨规划v10x-动效与微交互精修待真机主力稳定后排期)，参考档案见 `D:/codex/参考仓库/UI/motion-libraries-reference.md`。

### 7.4 四档原生触觉反馈（`VibrationEffect.Composition`）
| 语义档位 | Android 11+ 原语（低版本优雅回退） | 触发场景 |
| --- | --- | --- |
| `KeyTap` | `PRIMITIVE_LOW_TICK` | 数字键盘按键、切换 Tab、图表滑过柱子 |
| `Threshold` | `PRIMITIVE_TICK` | 账目行滑动/抽屉下拉越过触发阈值 |
| `Commit` | `PRIMITIVE_THUD` | 记账落笔、右滑确认自动记账、攒钱存入 |
| `Warning` | 双短震波形 | 软删除、校验失败、超支警示 |

设置页提供「触觉震动 / 轻音效」独立开关（默认开震动、关音效）。

### 7.5 加载、空态与错误态
- **冷启动零遮罩**：依靠 Baseline Profiles + Room 局部查询压进 `<300ms`，直接落入今日内容。
- **全面乐观更新（Optimistic UI）**：记账、标星、删除在 16ms 内瞬时更新 UI，写库与云端防抖同步在后台协程队列静默执行，失败才回滚并提示。
- **温暖行动空态**：空账本首页给出 3 个单行可点示例芯片（如「午饭 24 微信」），点一下即可体验记账闭环。
- **非阻断错误态**：断网、云同步冲突、智谱 429 限流只显示可恢复轻胶囊，绝不锁死本地记账与浏览。
