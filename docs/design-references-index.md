# 日拾设计方法论参考索引（Android 原生「霜瓷松曜」适用版）

> **更新日期**：2027-01-01（已同步 v4 旗舰级布局/色彩/字体重构「霜瓷松曜 · Alabaster & Carbon Spruce」实查参考来源与合规双字体依据；已移除旧版宣纸/晴瓷蓝灰/Manrope/WebView/三主题/拾宝专用条文）  
> **边界声明**：本索引仅记录外部视觉、交互与字体方法论的只读核查与吸收边界；项目唯一权威视觉与交互规范为 [`docs/DESIGN_SPEC.md`](DESIGN_SPEC.md) 与 [`android-native/DESIGN.md`](../android-native/DESIGN.md)。所有本地参考仓保存在项目外目录 `D:/codex/参考仓库/`，零外部脚本盲装、零照搬第三方设计文件。

---

## 一、大厂设计系统与移动端真机风格库实查吸收清单（2027-01-01 v4 定稿）

| 来源参考 | 存放位置 / 访问方式 | 本轮实际核查与吸收内容 | 明确不采用项 |
| --- | --- | --- | --- |
| **Apple iOS 26 / Google M3 Expressive / Telegram / Claude 旗舰设计原则** | 本机 `awesome-design-md` 对应规范与公开移动设计秩序 | 融合收敛为「霜瓷松曜」单一光学秩序：① **Apple + Claude**：极微暖霜瓷画布 `#F5F5F2` + 柔和顶部矿雾 + 纯正中性 OLED 炭黑四阶梯 `#0C0C0E → #161618 → #1F1F23 → #27272C` 与首屏开放式大数字主角；② **Google M3 Expressive**：分离式双件悬浮底栏（左 4-Tab 胶囊 + 右独立圆形松青 `+` FAB）、非对称 Bento 卡片行、强字号反差（`42sp` vs `13.5sp`）与无边框 `16dp` 圆角触感键盘；③ **Telegram**：`24dp` 大圆角内嵌分组列表（`66dp` 缩进细线）、设置页彻底去除彩虹方块噪音改用纯净 `20dp` 线性图标。 | 严禁照搬单一厂商私有品牌蓝或拼贴多套视觉体系；不写华为私有 ROM 适配分支，面向通用 Android 旗舰标准（含 vivo OriginOS）。 |
| **VoltAgent `awesome-design-md`（134 套大厂 `DESIGN.md`）** | 本机 `D:/codex/参考仓库/design-systems/awesome-design-md/design-md/`（MIT 根许可，实测 134 套完整可读） | v4 精读 16 套标杆（`apple`、`claude`、`anthropic`、`gemini`、`revolut`、`wise`、`linear.app`、`airbnb`、`mercury`、`arc`、`oura`、`stripe`、`notion`、`threads`、`todoist`、`superhuman`），提炼低疲劳暖中性表面、单点高雅深岭松青/荧玉松绿点睛、柔和松雾焦点卡（淘汰黑砖块）与莫兰迪矿物分类色盘。 | 舍弃冷蓝灰 B2B SaaS 后台风、博彩/高频交易暗霓虹与重型 ERP 表单模板。 |
| **Stringers 移动端真机风格库（452 套 iOS 风格）** | 线上零登录 `https://stringers.io/styles/`（本机 `stringers` 技能） | 通读 `native`、`porcelain-deck`、`stance-harbor`、`warm-folio`、`baize-hinge` 等 5 份真机风格卡，校准移动端开放式财务首屏呼吸感、无边框触感数字键盘、无格线浮块月历与光学居中空态比例。 | 不照搬 iOS 平台特有导航交互或第三方静态页面代码。 |
| **合规双字体体系** | `android-native/core/designsystem/src/main/res/font/` | **中文 UI & 标题**：华为官方原版未修改 **`HarmonyOS Sans SC`**（`Regular 400` / `Medium 500` / `Bold 700`，遵守 `LICENSE-HarmonyOS-Sans.txt` 原版未改与设置页鸣谢）；**数字/日期/图表**：官方 SIL OFL 1.1 **`Inter[opsz,wght].ttf`** 可变光学字号无衬线字体（`inter_var.ttf`，876 KB，`LICENSE-Inter-OFL.txt`，API 26+ 支持 `opsz=18..32`、`tnum, lnum, cv05, ss01`）。彻底替换偏宽厚的 `Manrope` 与旧 `Newsreader` 衬线。 | 不使用商业受限闭源字体、不私改字体文件，不混用多套衬线/无衬线破坏统一感。 |

---

## 二、跨端交互、反 AI 味与动效方法论参考

| 来源参考 | 存放位置 | 在 Android 原生版中持续贯彻的方法论 | 明确不采用项 |
| --- | --- | --- | --- |
| **Impeccable & UI UX Pro Max** | 本机技能库 `~/.gemini/config/skills/{impeccable,ui-ux-pro-max}/` | `Operate` 高频工具模式准则、强字阶与留白呼吸比例、零套娃卡片、全色对（含合成光幕/热力 1–4 阶双点）WCAG 机测门禁、触控热区 ≥ 48dp 与滑动手势保留单击等价入口（WCAG 2.5.7）。 | 不采用 CSS 模板脚本或营销落地页样式。 |
| **No Slop UI & No Slop Design** | `D:/codex/参考仓库/UI/{no-slop-ui,no-slop-design}/` | 「先减法再改写」审校法、高扫读密度账目行、纯移动信息架构重做、PASS/BLOCK 实屏证据审计与反 AI 模板纪律。 | 不照搬 Web 表格细则。 |
| **Emil Design Eng & Choreograph** | 本机技能库 `~/.gemini/config/skills/{emil-design-eng,choreograph}/` & `D:/codex/参考仓库/UI/emil-skills/` | 高频记账零延迟法则、单容器单一入场（高频列表零 stagger 拖沓）、按钮加载态锁宽防跳动、`tnum` 数字对齐与极端大字/大额/5,000 条压测。 | 不引入 React Native / Framer Motion / Web 动效依赖。 |
| **8 大开源 UI 动效库参考（Compose 原生映射）** | `D:/codex/参考仓库/UI/motion-libraries-reference.md` | 仅提取交互机制并以 **Jetpack Compose 原生 API** 落地：`RollingDigitAmount`（`NumberFlow`）、命名 `CubicBezierEasing`、`Modifier.animateItem()` 与灯箱下滑退场（`Motion`）、`RishiActionButton` / `RishiSwitch`（`Animate UI`）、`RishiCopyButton` 与跨阈值色变（`Magic UI`）。 | 绝不引入 JS/React 依赖；明确拒绝动态底图与入场逐字 stagger。 |
| **视觉尺子（`visual-diff`）** | 本机技能库 `~/.gemini/config/skills/visual-diff/` | 本地 OpenCV 定量对齐核查（`alignment.warning=false`）、v3 vs v4 及 R1 vs R2 返工多屏拼盘（`sheet`）与防退化验证，叠加 36 屏全量高清目视复核。 | 指标仅作尺子，不替代逐屏目视终验。 |
