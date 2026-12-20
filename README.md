# 拾日 · Folio

本地优先的每日收支账本与有意义事件手账。数据默认保存在浏览器 IndexedDB，应用没有自建后端。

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

应用首次打开会载入 30 天演示账本。保险箱中可以载入演示数据、清空本地账本、导入微信/支付宝 CSV、导出 JSON/ZIP、生成加密二维码分片、设置 OpenAI 兼容接口和设置 PIN。

纯函数模块位于 `src/domain/`，涵盖整数分、多账户余额、本地 NLP、QueryDSL、账单解析、LWW 合并、二维码传输、报告与安全锁。单测入口在 `tests/`。

真实 API Key、真实微信/支付宝账单、File System Access 目录授权和相机扫码属于浏览器外部环境，需要在目标设备上亲自验证。
