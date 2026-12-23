# TPAC 无线规划

`luci-app-tpac-floorplan` 是 TPAC 0.4 的独立 LuCI 扩展。导入户型图，标出墙体和 AP，在改变真实设备之前对照两个频段的覆盖、盲区与同频冲突。

[使用指南](docs/usage.md) · [开发与验收](docs/plan.md) · [方向图与绕射](docs/antenna.md) · [原厂规划工具技术分析](docs/planner-analysis.md)

![中文无线规划界面与示例住宅 5 GHz 覆盖](docs/zh-dark.png)

| 明亮主题 | 调优前后 |
| --- | --- |
| [![示例住宅和自动布点](docs/zh-day.png)](docs/zh-day.png) | [![虚拟 AP 的信道、功率与覆盖变化](docs/zh-proposal.png)](docs/zh-proposal.png) |

## 安装开发版

选择本平台 `main` 分支的 CI 产物，或使用 TPAC 主仓库的 Full 套装。当前为 0.1.0 开发版，配套 OpenWrt 24.10、TPAC 0.4 和中文语言包。在装有主组件的设备上安装单独的 IPK 后刷新 LuCI。

```sh
opkg install /tmp/luci-app-tpac-floorplan_*.ipk
```

在「服务 → TPAC → 无线配置 → 无线调优 → 打开户型图」打开示例住宅。拖动 AP 观察预测变化，或在「调优建议」中优化虚拟 AP。更换图纸后，先量一段已知长度的直线。自动描墙结果要经人工确认。未安装规划包时，TPAC 仍可根据测量数据给出建议。

图纸、天线表和原始测点默认保存在本机浏览器。同步需要显式确认，默认只共享真实设备的预测矩阵、校准摘要和共享名。同步和本地试算不会写入 AP。无线配置变更由主界面独立预览和试用。

## 构建与回归

使用 Python 3、Node.js 18 或更新版本和 `sha256sum`，执行以下命令。标准构建校验随包 PDF.js、测试输入与传播模型、检查权限、生成 IPK 和校验和。运行时不需要 Node.js，不加载远程脚本。

```sh
sh ci/build.sh
(cd artifacts && sha256sum -c SHA256SUMS)
```

已安装 Playwright 和 Chromium 的开发环境可运行 `BROWSER_TESTS=1 sh ci/build.sh`。可通过 `CHROMIUM_PATH` 选择浏览器。跨楼层测试夹具见 [benchmark.js](tests/benchmark.js)。浏览器用合成图纸和模拟控制器完成导入、编辑、对照、脱敏、存储和性能回归。实机验收另见 TPAC 主仓库的 `docs/operations.md`。

## 原型与许可

[单文件原型](prototype/index.html) 保留早期设计和模型演示，可下载后离线打开。[双频方向表示例](prototype/example.json) 可用于测试导入。正式的 LuCI 扩展在 [luci-app-tpac-floorplan](luci-app-tpac-floorplan/) 目录。

扩展代码采用 [GPL-3.0-only](LICENSE)。感谢 Mozilla PDF.js 项目。PDF 导入使用 [pdfjs-dist 6.5.438](https://www.npmjs.com/package/pdfjs-dist/v/6.5.438) 中的 `build/pdf.min.mjs` 和 `build/pdf.worker.min.mjs`，仅将文件名改为 `.js`。原有版权声明、[Apache-2.0 许可证](luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/vendor/LICENSE)和[文件校验值](ci/pdfjs.sha256)随代码保存。本仓库不分发原厂程序、工程文件或产品方向图库。
