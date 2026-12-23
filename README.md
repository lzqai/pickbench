# PickBench for AI · 一键采集商品信息，交给你的 AI 分析

**AI 打不开商品链接，也能帮你选。** 你在浏览器里选好款式，点「＋ 加入对比」。收齐几件商品后，点「复制给 AI」，把规格、价格条件和参数粘贴给常用的 AI，告诉它预算和用途。

PickBench for AI（原名「比选清单 PickBench」）是李洲权开发的开源油猴脚本。AI 直接访问商城时可能遇到登录、人机验证，或只看到默认款。用这份清单，AI 无需再打开商品链接。商城要求验证时，仍由你在浏览器里正常完成。

清单保存在本地，也可导出 JSON 给本地助手读取。脚本无需 API 密钥，不会自动上传。

[在 Greasy Fork 安装](https://greasyfork.org/zh-CN/scripts/612349) · [官网教程 · 把三件保暖衣的资料交给 AI](https://lzqai.com/blog/pickbench-product-comparison/) · [李洲权个人官网 · lzqai.com](https://lzqai.com/) · [支持范围与验证](docs/coverage.md) · [本机识图](docs/ocr.md) · [反馈问题](https://github.com/lzqai/pickbench/issues)

## AI 会收到什么

打开[实际复制出的示例文本](examples/copy-for-ai.txt)，可以看到一段对比要求和三件虚构商品的资料。每件商品保留自己的规格、计价条件、参数和备注。把它粘贴到 AI 对话中，再补充你的需求。

> 我想买一件 100 元以内、能穿在衬衫里的保暖衣。按我选的款式，哪件显示的是券后价？哪件还缺面料克重？请把缺失值标为未知，告诉我还要向卖家确认什么。

示例里，墨绿色 L 码的 89 元是券后价，燕麦色 L 码的 79.90 元是页面价，面料克重未知。只看价格无法判断哪件更薄。复制内容会带上已核对的图片序号和结论，原图和未核对的 OCR 文字不会进入剪贴板。

![三件演示上衣的对比界面，第二件缺少面料克重](docs/compare.png)

例如，三件保暖衣的标题都写着「加厚」，其中一件的克重只出现在详情图里。先选好颜色、尺码，再把三件商品加入清单。点「只看差异」比较已知参数，点「待核实」查看哪件还缺数据。找到对应图片后，在「校正」里补上克重，勾选已核对的图号，选出本组首选。

## 从采集到提问

1. 在桌面浏览器安装 [Tampermonkey](https://www.tampermonkey.net/)。打开 [Greasy Fork](https://greasyfork.org/zh-CN/scripts/612349)，点「安装此脚本」，核对匹配范围后确认。也可以从 [GitHub 直接安装](https://raw.githubusercontent.com/lzqai/pickbench/main/pickbench.user.js)，两种方式选一种即可。若只看到代码，可下载 [pickbench.user.js](pickbench.user.js) 并从管理面板的「实用工具」导入。Chrome 可参考[允许用户脚本的官方说明](https://www.tampermonkey.net/faq.php?ext=dhdg&q=Q209)。
2. 打开商品详情，选好规格，等页面更新价格，再点左下角「＋ 加入对比」。若需要参数和图片，请先展开参数、滚动到图文详情。换一个标签页或商城，继续加入。单击左侧工具条上的收起按钮可缩小入口。
3. 点「清单」。在表头点「校正」修改单价、计价说明、参数、分组或备注。清单过长时，按组查看。每组可以选一件首选，原首选会自动改为保留。
4. 点「复制给 AI」，检查内容后再粘贴到对话框。用能读取本机文件的助手时，可选「导出文件 → 清单备份 JSON」，指定文件让它读取。普通网页聊天需要你自行粘贴或附上文件。JSON 可能包含图片地址和识别原文，分享前请先检查。

**试用**　下载[虚构示例 JSON](https://raw.githubusercontent.com/lzqai/pickbench/main/examples/demo.json)，在任一支持的商品页点「清单 → 导入清单」。确认预览后再写入。示例中使用了虚构编号和价格，未包含商家图片。截图里的上衣是测试用插图。

**从 2.0.0 或 2.0.1 升级**　2.0.2 更改了脚本名称。先在旧版导出全部清单的 JSON 备份。若脚本管理器把它当作新安装，先停用旧版，再在新版导入备份，核对商品数量和规格。原清单仍在时无需重复导入。

**从最早的淘宝天猫版迁移**　先在「淘宝天猫 · 商品对比清单」导出 JSON 备份，保留原文件，再安装 PickBench。安装新版后可停用旧脚本，避免两个悬浮入口重叠。打开新版清单导入原文件，检查数量和选项。旧脚本的本地存储不会被自动删除。导入也接受只含 JSON 的 TXT。

## 适用页面

淘宝、天猫及天猫国际、京东、1688、拼多多网页、苏宁易购、唯品会、抖音商城商品分享页，以及亚马逊美国、日本、英国、德国、加拿大、法国、意大利、西班牙和澳大利亚站。

各站的页面数据和验证程度不同。具体路径、公开页面测试和模拟测试分别列在[验证记录](docs/coverage.md)。页面仍在加载、要求登录、跳转 App 或把参数做成图片时，部分字段可能为空。在可识别的商品链接上可从「清单 → 手动添加」补录。脚本不控制原生 App、直播间、搜索页、购物车或结算页。

- 页面金额会保留券后价、区间或起订条件等说明。满减、运费和会员条件请以结算时为准。不会把批发区间、定金、不同货币混在一起推荐最低价。
- 商品网站、商品编号、SKU 及采集时的选项一起区分不同规格。页面不更新 SKU 时，变更选项仍可单独保存。没有识别到规格时请核对后手动补充。再次加入同一规格会刷新页面字段，保留手动修改、备注和图片核对记录。
- 同名参数在同一行显示。可将「面料克重」和「布料克重」手工校正为相同的名称。克重、整件重量、单层厚度等含义不同的指标请分开。留空表示未知。
- 「联网显示主图」和「联网预览缩略图」按需请求原站图片。未勾选时使用平台标识。图文折叠、跨域内嵌内容或防盗链可能使图片缺失。

## 带走你的清单

| 用途 | 选择 | 内容 |
| --- | --- | --- |
| 阅读、打印 | 网页报告 HTML | 独立文件，离线查看表格、备注与识别文字。打开原商品或原图链接时需要联网 |
| 表格整理 | CSV | 一行一件商品，包含原始币种、参数与图片地址。导入 Excel 时建议将长编号、SKU 设为文本，避免丢失前导零或精度 |
| 备份、换机、识图 | JSON | 保留校正、分组和图片证据，可重新导入。按组筛选时也可以「备份全部」 |
| 请 AI 协助分析 | 复制给 AI | 只写入剪贴板。包含可见分组的价格、规格、参数、备注、待核实项和商品链接。请先检查再自行粘贴 |

差异和待核实筛选只改变屏幕显示，文件保留所选分组的全部字段。重复导入默认跳过相同规格，勾选替换将覆盖这些记录及手动修改。单份清单最多 100 件、32 MB，每件最多 100 张详情图。导出文件保存图片链接，原图可能下线。请在清理浏览器或删除脚本前备份。

原始商品数据、图片文字和外部导入文件都可能包含错误。复制给助手前请核实重要信息，不要把帐号、地址、电话等写进备注。只导入来自可信来源的文件。

## 可选的本机工具

浏览器脚本无需构建，也无需 Node.js。以下工具在电脑上单独运行，使用 Node.js 22 或更新版本，不用安装项目依赖。

```sh
node tools/read.cjs
node tools/read.cjs "我的清单.json"
```

不传文件名时，在下载目录、当前目录和当前目录下的 `exports` 查找最近修改的标准命名备份。读取工具不会跟随链接。Windows 用户可以按[详情图识别指南](docs/ocr.md)生成带图号的可搜索文字，导入后对照原图核实。该步骤使用本地 Windows OCR，不调用云端模型。

## 权限与隐私

- 脚本按商品路径运行。使用[油猴存储](https://www.tampermonkey.net/documentation.php?q=GM_values)在同一个脚本实例的匹配站点间共享记录。切换浏览器配置或另装一份脚本时，使用 JSON 迁移。
- 用菜单命令显示或隐藏入口。只有点「复制给 AI」才写剪贴板。没有上传服务、联盟跳转、广告、埋点、跨站请求授权或远程执行代码。油猴管理器自身的更新检查、同步设置以及商城页面自身的网络行为由它们各自管理。
- 数据来自商品页可见字段及页面公开的商品结构化信息。脚本不获取登录凭据，不访问平台内部接口，不抓取整页到文件。价格缺失时，请用自己的正常访问权限核对。详情图和手填内容可能包含隐私，分享前请检查。
- HTML 报告使用静态表格。CSV 会对常见公式前缀做文本处理，表格软件的解释方式可能不同，建议按文本导入不熟悉的内容。参考 [OWASP 的 CSV 风险说明](https://community.owasp.org/attacks/CSV_Injection)。

## 开发和反馈

```sh
npm ci --ignore-scripts
npm test
npm run test:browser
```

最后一项需要本机 Chromium。Windows 默认可用常规位置的 Chrome，也可将环境变量 `PICKBENCH_CHROMIUM` 指向已安装的 Chromium 可执行文件，或按 Playwright 的方式准备 Chromium。浏览器测试使用隔离的临时配置和拦截的虚构页面，无需登录商城。测试截图写入本地 `reports/`。

修复适配时请提交能复现问题的最小模拟 DOM 和测试。反馈请附浏览器、油猴版本、平台、页面路径类型、期望字段和实际内容。请先隐去账号、跟踪参数、订单或收货信息。更多见[贡献说明](CONTRIBUTING.md)。

## English

[Install from Greasy Fork](https://greasyfork.org/en/scripts/612349) · [Comparing three thermal shirts with PickBench](https://lzqai.com/en/blog/pickbench-product-comparison/)

**PickBench for AI** captures the selected variant, price conditions and specifications in your browser. If the store requires a login or human verification, complete it yourself. Your AI assistant can then compare the details you share without opening the store links. Review the list and choose **复制给 AI** (Copy for AI). Paste the [formatted text](examples/copy-for-ai.txt) into your chat and add your budget and requirements. You can also export JSON for a local assistant. PickBench does not send your list to an AI service.

Version 2.0.2 renames the script. Export a JSON backup before updating. If your manager creates a separate installation, disable the old copy and import the backup into the new one if needed.

This open-source Tampermonkey userscript has a Chinese interface. It supports offline HTML reports, CSV exports, restorable JSON and optional Windows OCR. See [coverage](docs/coverage.md) for site and test limits.

[MIT](LICENSE) · [李洲权 / Zhouquan Li](https://lzqai.com/) · [GitHub](https://github.com/lzqai/pickbench)
