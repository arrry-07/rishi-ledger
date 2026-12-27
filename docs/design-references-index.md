# 「日拾」设计参考仓库核验与复用索引

本索引记录 2026-12-27 对 10 个公开设计类 GitHub 仓库的官方地址核验、安全审计、本地纯文档保存路径，以及面向「日拾（`my-account-app`）」的采用/部分采用/不采用矩阵。

> **边界与原则**：
> - 所有外部仓库仅作为设计规范与交互参考，不直接覆盖项目权威设计规范 [docs/DESIGN_SPEC.md](./DESIGN_SPEC.md)，亦不改变后端接口、数据模型、同步协议与正式签名配置。
> - **零盲装、零自动执行**：未安装任何外部可执行脚本或 `node_modules`，所有归档文件均为经只读扫描的纯 Markdown 文档，统一保存在 `.gitignore` 忽略目录 `output/design-references/` 中，避免污染正式构建产物 `dist/` 与业务代码目录 `src/`。

---

## 一、十个仓库官方地址核验、安全审计与本地保存路径

| # | 名称 | 完整官方 GitHub 仓库 | 许可证 | Stars（核验时） | 安全扫描（`node_modules` / 脚本 / 风险） | 本地存放位置 |
|---|---|---|---|---:|---|---|
| 1 | **Taste Skill** | `https://github.com/Leonxlnx/taste-skill` | MIT | 134,073 | `node_modules: 0`；含 716 个脚本、`install.sh` 及 Claude `Stop` Hook（600s）；无 `surge.sh`/`curl\|sh`/`npx -y` | `output/design-references/taste-skill/`（纯 Markdown 参考） |
| 2 | **Impeccable** | `https://github.com/pbakaus/impeccable` | Apache-2.0 | 131,502 | 已装于本机技能库，官方自带 `impeccable.cmd` 机械检测器，可安全只读检测 | 已在本机：`C:/Users/Administrator/.gemini/config/skills/impeccable/` |
| 3 | **UI UX Pro Max** | `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill` | MIT | 173,562 | 已装于本机技能库，纯 Python 标准库检索脚本 `search.py` | 已在本机：`C:/Users/Administrator/.gemini/config/skills/ui-ux-pro-max/` |
| 4 | **No Slop Design** | `https://github.com/agshinrajabov/no-slop-design` | MIT | 134 | `node_modules: 0`；含 9 个 Python 3.9+ 标准库脚本；无 `surge.sh`/`curl\|sh`/`npx -y`（仅存档文档，未运行外部脚本） | `output/design-references/no-slop-design/`（纯 Markdown 参考） |
| 5 | **Frontend Design** | `https://github.com/anthropics/skills`（`frontend-design`） | 仓内 `LICENSE.txt`（仓库元数据 NONE） | 212,700 | Anthropic 官方技能仓库，纯规范文档 | 已在本机：`C:/Users/Administrator/.gemini/config/skills/frontend-design/` |
| 6 | **Hallmark** | `https://github.com/Nutlope/hallmark` | MIT | 73,049 | `node_modules: 0`；含 50 个评测/检测脚本，可选 `TOGETHER_API_KEY` 外调；无 `surge.sh`/`curl\|sh`/`npx -y`（仅存档文档） | `output/design-references/hallmark/`（纯 Markdown 参考） |
| 7 | **Design Anti Slop** | `https://github.com/prathameshagrawal/design-anti-slop` | **仓库元数据 NONE**（README 称 MIT，缺 `LICENSE` 文件） | 160 | `node_modules: 0`；`scripts: 0`；纯 8 篇 Markdown；因缺少显式 `LICENSE` 文件不拷贝原文件，仅提炼方法论 | 不拷原文件（见本索引采用矩阵摘要） |
| 8 | **Affect UI** | `https://github.com/flohoeller/affectui` | MIT（核心）+ 商业 Pro | 2,721 | `node_modules: 0`；`scripts: 0`；但依赖 shadcn/MCP 远端注册表且核心 Agent 组件含 Pro 付费墙 | `output/design-references/affectui/`（仅留 `README/SKILL/catalog` 参考） |
| 9 | **No Slop UI** | `https://github.com/LeoStehlik/no-slop-ui` | MIT | 417 | `node_modules: 0`；仅 1 个仓内校验脚本；明确要求人工确认后方可装依赖；无风险命令 | `output/design-references/no-slop-ui/`（纯 Markdown 参考） |
| 10 | **Emil Skills** | `https://github.com/emilkowalski/skills` | MIT | 68,584 | `node_modules: 0`；`scripts: 0`；纯 Markdown 规范，含防提示词注入边界声明 | `output/design-references/emil-skills/`（纯 Markdown 参考） |

---

## 二、面向「日拾」的十仓采用矩阵（避免拼贴，守护「宣纸印记」定位）

| # | 仓库 | 决策 | 具体采用内容 | 明确不采用内容及理由 |
|---|---|---|---|---|
| 1 | **Taste Skill** | **不采用**（仅摘取 2 条文案准则） | 仅吸收其工具微文案规则：重试按钮写清受影响对象、统计页单一来源取整与分母一致性、绝不假定云同步成功。 | 不采用 716 个脚本、Stop Hook、营销长页滚动编排与欧美编辑部配色——本应用是日常高频「Operate」记账手账工具，而非营销展示页。 |
| 2 | **Impeccable** | **全面采用** | 采用 `Operate` 模式准则与 `craft-floor.md` 底线：消除「1px 边框 + 弥散阴影」幽灵卡、去除账目/记事行 `3px` 彩色左侧粗竖条（`>1px` 彩条易显模板感）、强化层级留白比例（标题上方留白大于下方）、统一浏览器默认表面（选区/光标/滚动条/焦环）、零嵌套卡及机械检测器 `impeccable detect`。 | 不采用 `Persuade` 营销模式的超大展示标题或脱离「宣纸印记」基因的新视觉世界。 |
| 3 | **UI UX Pro Max** | **部分采用** | 采用其优先级检查表（对比度 4.5:1、44px 触控热区、图表不单靠颜色编码而辅以图例/标签、移动端 `inputmode` 与横向表格容器 `overflow-x: auto`）。 | 不采用其外部图表库（Chart.js/Recharts）或替换现有三套主题配色体系。 |
| 4 | **No Slop Design** | **部分采用** | 采用 **WCAG 2.2** 实用项（`2.4.11` 粘性顶栏下 `scroll-padding-top` 防焦点被遮、`2.5.7` 所有滑动手势保留单击等价入口）、**组件多态完整性**（`loading` 锁宽 + `aria-busy`、错误态字段关联、空态引导行动）及财务/出错/同步失败文案的严肃克制语调。 | 不采用其 9 轴网页抓取和 W3C DTCG JSON 构建管线（本项目 `src/styles/looks.css` + `tests/looks.test.ts` 已构成单一真源与 ΔE/对比度自动化门禁）。 |
| 5 | **Frontend Design** | **全面采用** | 采用「克制与一处大胆」核心理念（每页只有一个真正的视觉主角，其余退居安静配角）、避免通用 SaaS 卡片墙与中点拼接元数据（`A · B · C` 过载）、空态即行动邀请、文案使用直接动词且按钮与提示语一致。 | 不采用其默认暖米+陶土营销落地页模板，保持「宣纸印记」既有东方纸墨与朱印赤语言。 |
| 6 | **Hallmark** | **部分采用** | 采用其 **16 条 CSS 硬底线**（`overflow-x: clip`、`minmax(0, 1fr)`、禁 `transition: all`）、**夜间模式阶梯规范**（夜读「影消层升」：卡片靠明度差与极细内描边而非黑影区分层级）、以及 **SVG 数据可视化规范**（强制零基线、1px 实线水平参考网格替代杂乱虚线、数据标签中性色+色点、高辨识度对比读数）。 | 不采用其 50 套营销主题、Together AI 生图脚本与禁止折叠高度动画的条款。 |
| 7 | **Design Anti Slop** | **部分采用（方法论）** | 采用其 V/S/C 三层根因诊断框架（视觉→结构→概念：先修信息结构与缺失功能态，严禁只靠加外边距/换色做表面粉饰）。 | 因缺少 `LICENSE` 文件不拷贝其原文，也不引入重复技能。 |
| 8 | **Affect UI** | **不采用** | 仅借鉴其「AI 识别状态透明可控」的交互思想（当前记账栏 AI 识别中流光条 + 取消/先用本地结果已覆盖）。 | 不引入其 React 19 内联样式组件库与 shadcn/MCP 远端注册表——其面向多 Agent 编排控制台，会破坏「日拾」CSS 变量体系与东方纸墨气质。 |
| 9 | **No Slop UI** | **全面采用（最契合 Operate 后台/工具页）** | 采用「先减法再改写」审校法则（砍掉重复副标题、无意义包裹盒与冗余计数）、高扫读密度账目行（克制标签胶囊噪声）、表单标签置顶且抽屉内禁止套娃卡片、把 360px 移动端当作结构重构而非桌面等比压扁、以及证据驱动的 PASS/REVISE 审计方法。 | 不采用其禁用混排衬线/手写体、禁用圆角胶囊底栏及一刀切禁弹簧动画的条款（与 `DESIGN_SPEC.md` 冲突）。 |
| 10 | **Emil Skills** | **全面采用** | 采用 **高频动作零延迟法则**（每日高频记账/切换零阻塞、按下 `pointerdown`/100ms 瞬态反馈）、**单容器单一入场法则**（不让容器滑入与子项逐条 stagger 叠加拖沓）、**`fix-layout-shift` 交互防抖动**（按钮切 `处理中…` 锁宽/防位移、校验报错不突兀顶跳按钮、等宽数字对齐）、以及 **`break-ui` 极端数据压测**（超长备注、超大金额 `¥999,999.99`、空账本、15+ 分类）。 | 不采用 React Native (`animate-expo`)、`sonner` 与 Framer Motion（坚持零动画库、纯 CSS/WAAPI）。 |

---

## 三、后续复用方式

1. **查看已保存规范**：直接阅读 `output/design-references/<slug>/` 下的 `SKILL.md` 与 `references/*.md`（例如 `output/design-references/no-slop-ui/SKILL.md`、`output/design-references/emil-skills/skills/emil-design-eng/SKILL.md`、`output/design-references/hallmark/skills/hallmark/references/dark-mode.md`）。
2. **复用本机已装技能**：
   - 机械质检：`& "C:\Users\Administrator\.gemini\config\skills\impeccable\scripts\impeccable.cmd" detect --json src/styles src/components src/features`
   - 规范速查：`python "C:/Users/Administrator/.gemini/config/skills/ui-ux-pro-max/scripts/search.py" "<query>" --domain <ux|chart|typography|color>`
3. **如未来需要正式安装某个外部 Skill 或运行其评测脚本**：须先再次核对脚本代码并获人工明确确认，再行安装。
