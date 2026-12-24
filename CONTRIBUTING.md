# 贡献与反馈

1. 先在电脑浏览器手工打开商品页。确认该链接在[支持范围](docs/coverage.md)内，页面已经显示所需规格和单价。请记录浏览器、脚本管理器、脚本版本及能复现的步骤。
2. 反馈里只放经过脱敏的最小信息。删除追踪参数、个人记录、账号、地址、订单、Cookie、原始网页与完整清单。可以给出类似 `item.jd.com/product/{示例}.html` 的路径格式。
3. 为页面变化添加虚构的最小 DOM 片段，写明选中项、来源和期望值。真实样本、商品图片和原始页面留在本地。发布文件保持为单个可读的 `pickbench.user.js`。
4. 更新站点时同时检查元数据、路径校验、商品标识、币种、主图和详情图域名。只匹配有功能的商品页面，不增加后台抓取、跟踪代码或外部脚本加载。
5. 运行 `npm ci --ignore-scripts`、`npm test` 和 `npm run test:browser`。注明哪些检查使用了真实页面，哪些使用了测试样例。

## 备份兼容性

脚本仍是免构建的单文件。修改商品匹配、旧字段回退或图片核对规则时，请在[跨端测试](test/backup-consistency.test.cjs)里用同一组虚构输入分别验证脚本和离线工具。预期商品、图号和异常应独立写明，避免把一端的结果直接当成另一端的正确答案。OCR 文件定位沿用原始行号和图号，读取摘要则对应导入后的记录。

[导入到复制的完整流程](test/backup-ai-flow.test.cjs)另外检查分组、可选字段、剪贴板文本和重新导出的完整备份。可在运行全套测试前单独检查这两组用例。

```sh
node --test test/backup-consistency.test.cjs test/backup-ai-flow.test.cjs
```

## 大清单与导出回归

在 `npm run test:browser` 之后逐个运行以下用例。性能测试期间避免同时跑其他高负载任务。

```sh
node test/segmented-correction.browser.cjs
node test/large-list.browser.cjs
node test/export-batches.browser.cjs
node test/batch-review.browser.cjs
node test/report.browser.cjs
```

依次核对跨段补填与完整导出、4,000 格分段边界、文件生成与取消、逐批清理提醒、离线报告打开和打印。大文件测试分别记录每批连续耗时和总耗时。CSV 和新版 HTML 各自比对固定样本。打印对照测试需要本地 Git 历史中有 2.1.0 版本，另行检查新旧报告的内容。浏览器输出在本机 `reports/` 目录。

本项目采用 [MIT 许可](LICENSE)。
