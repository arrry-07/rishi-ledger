# 日拾

本地优先的每日收支账本与有意义事件手账。数据默认保存在浏览器 IndexedDB（库名 `folio-db`），应用没有自建后端。

## 本地运行

```bash
npm install
npm run dev
```

## 验证

```bash
npm test
npm run typecheck
npm run build
```

## 代码在哪

- `src/styles/looks.css`：三套主题的全部色值和字体变量，组件里只引用变量
- `src/components/`：图标、弹层、记录行、输入卡、图片
- `src/features/`：今日、月历、洞察、回顾、设置五个页面
- `src/domain/`、`src/db/`：解析、导入、同步和数据层
- `docs/ui-revamp-plan.md`：改版计划与数据兼容说明

想用大模型识别，在设置 → 解析方式里选「本机 API」（默认接 Magpie 的 DeepSeek）或「自带 Key」，说明见 [docs/llm-local-api.md](docs/llm-local-api.md)。
