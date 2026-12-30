# 日拾设计方法论参考索引（Android 原生「克制东方纸韵」适用版）

> **更新日期**：2026-12-29（已同步 Stage 2 深度设计融合、`VoltAgent/awesome-design-md` 精选吸收与 `@guanmo_ai` 补充参考边界；已移除旧 Web/CSS/WebView/三主题/拾宝专用条文）  
> **边界声明**：本索引仅作为外部视觉与交互方法论参考；项目唯一权威视觉与交互规范为 [`docs/DESIGN_SPEC.md`](DESIGN_SPEC.md) 与 [`android-native/DESIGN.md`](../android-native/DESIGN.md)。所有外部参考仓均经只读核查许可证后保存在项目外目录 `D:/codex/参考仓库/`（总索引见 `D:/codex/参考仓库/INDEX.md`），零外部脚本盲装、零混入交付产物。

---

## 一、面向 Android 原生「克制东方纸韵」的核心吸收准则

| 来源参考 | 存放位置 | 在新 Android 原生版中继续吸收的方法论 | 明确不采用项 |
| --- | --- | --- | --- |
| **Impeccable** | 本机技能库 `~/.gemini/config/skills/impeccable/` | `Operate` 高频工具模式准则：拒绝「粗框+弥散阴影」模板卡、禁止彩色粗竖条、清晰层级留白比例（标题上方留白大于下方）、零套娃卡片。 | 不采用其 CSS 检测脚本或营销页展示模板。 |
| **No Slop UI** | `D:/codex/参考仓库/UI/no-slop-ui/` | 「先减法再改写」审校法（砍掉重复副标题、多余包裹层与顶栏噪声）、高扫读密度账目行、把手机端当作纯移动信息架构重做而非桌面压扁、PASS/REVISE 证据审计。 | 不照搬 Web 表格样式细则。 |
| **Emil Skills** | `D:/codex/参考仓库/UI/emil-skills/` | **高频动作零延迟法则**（每日记账零阻塞瞬时响应）、**单容器单一入场法则**（高频列表零 stagger 拖沓）、**防布局跳动（Layout Shift）**（按钮加载态锁宽、等宽数字 `tnum` 对齐）、**极端数据压测**（超长备注、超大金额 `¥999,999.99`、空账本、5,000+ 流水）。 | 不采用 React Native / Framer Motion / Sonner。 |
| **Frontend Design** | 本机技能库 `~/.gemini/config/skills/frontend-design/` | 「克制与一处大胆」（每页唯一视觉主角，品牌朱印赤占比 ≤5%）、温暖可行动空态、直接动词微文案。 | 不采用营销落地页暖陶土模板。 |
| **Hallmark** | `D:/codex/参考仓库/UI/hallmark/` | **暗色模式「影消层升」准则**（暖炭深色靠明度阶梯与 0.5dp 顶部微光描边，拒绝黑泥阴影）+ **数据可视化洁癖**（强制零基线、克制参考网格、高辨识度对比读数）。 | 不采用其 CSS 细节与生图脚本。 |
| **No Slop Design & UI UX Pro Max** | `D:/codex/参考仓库/UI/no-slop-design/` & 本机技能库 | WCAG AA 对比度 ≥ 4.5:1、触控热区 ≥ 48dp、滑动手势保留单击等价入口（WCAG 2.5.7）、严肃克制的财务/错误态微文案。 | 不采用外部 Web 图表库。 |
| **Awesome Design MD（Stage 2 精选 9 套原则）** | `D:/codex/参考仓库/design-systems/awesome-design-md/`（MIT 根许可） | 精选吸收 9 套标杆的底层原则并本土化转化为原创 `android-native/DESIGN.md`：`claude`（暖纸墨阶）、`oura`（暗色四级明度与顶边微光）、`todoist`（≤5% 单一品牌主色与高频速记节奏）、`stripe`（零阴影 0.5dp 细线与金融精度）、`ramp`（语义淡底解耦与 `tnum, lnum` 等宽表格）、`wise`/`revolut`（双权金额与清晰操作层级）、`linear.app`（极简中性分段与安静分区眉题）、`apple`（`LocalReducedMotion` 与触觉/无障碍规范）。 | 明确舍弃博彩/超跑/怀旧/高频交易/重型企业 ERP 等不匹配气质模板（`1win`、`bmw-m`/`bugatti`/`ferrari`、`dell-1996`/`nintendo-2001`、`binance`/`kraken`、`sap`/`palantir`），严禁照搬第三方色板、字库或 Web 官网营销排版。 |
| **补充参考：`@guanmo_ai` X 推文（直观去 AI 味）** | `https://x.com/guanmo_ai/status/2137353085395886301` | 通过公开 oEmbed 核实文案为「很直观的展示了怎么去AI味」；因附图短链无登录态返回 `HTTP 403`，严禁臆测附图细节。反 AI 味精修严格以本机 MIT 许可的 `no-slop-design/anti-slop.md` + `no-slop-ui/banned-patterns.md` 与隔离 AVD 17 屏实测截图为唯一依据执行。 | 不臆测未核实图片/视频内容；若项目主人后续补充截图再按需微调。 |
| **8 大开源 UI 动效库参考（Compose 等价映射）** | `D:/codex/参考仓库/UI/motion-libraries-reference.md` | 已核实完整仓库与许可证；仅提炼交互机制并转写为 **Jetpack Compose 原生方案**纳入 [`docs/ROADMAP.md`](ROADMAP.md) v1.0.x 动效精修规划：重点吸收 `NumberFlow`（逐位滚动数字）、`Bézier Easing`（`CubicBezierEasing` 常量）、`Motion`（`animateItem` / `animateContentSize` / `SharedTransitionLayout`）、`Animate UI`（开关回弹与异步按钮锁宽三态）、`Magic UI`（复制图标变形与进度条过渡）、`dnd kit`（管理页长按排序）。 | 绝不引入 React/JS 依赖；明确拒绝 `React Bits` 低速动态底图/逐字 stagger 抢戏特效；`Liquid Glass` 仅克制借鉴 API 31+ 原生 `RenderEffect` 悬浮栏方案，不上正文卡片。 |
