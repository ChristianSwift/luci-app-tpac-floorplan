# TPAC 无线规划

面向 OpenWrt 的可选 LuCI 扩展 `luci-app-tpac-floorplan`。在安装 AP 前模拟布点，在调整功率前比较各个房间的覆盖。

**设计阶段** · 计划以独立版本 0.1.0 配套 TPAC 0.4.0。当前提供离线交互原型和开发计划，暂未发布 IPK。

[方向图导入与绕射](docs/antenna.md) · [原厂工具技术分析](docs/planner-analysis.md) · [开发计划](docs/plan.md) · [单文件原型](prototype/index.html) · [墙体编辑](docs/walls.png) · [方案对比](docs/compare.png)

![5 GHz 覆盖分析，显示两台虚拟 AP 的覆盖和重叠区域](docs/coverage.png)

## 试用原型

下载仓库后，用浏览器直接打开 `prototype/index.html`。也可以单独保存该文件。无需构建、联网或连接控制器。

1. 切换 2.4 GHz 和 5 GHz，拖动虚拟 AP，观察达标面积和双 AP 重叠率。选中 AP 后可用方向键微调。
2. 在「墙体编辑」点选内墙，修改材质，返回覆盖分析查看差异。
3. 在「方案对比」切换当前与候选，查看主卧 AP 从 20 dBm 降到 17 dBm 的影响。可随时重置。
4. 在「传播模型」切换室内环境，调节接收高度。指向或轻触地图查看距离和穿墙损耗。调整显示下限只改变着色，调整达标目标才会改变统计。

5. 在「传播模型」选择 AP，调整吸顶或墙面安装和朝向，导入本地 ant 文件或[双频 JSON 示例](prototype/example.json)。开关墙端绕射，对照地图上的橙色绕射路径与青色直达路径。

![传播模型与主卧面板 AP](docs/model.png)

画面使用虚构户型、示例衰减值和简化模型。达标指预测信号不低于 −67 dBm，双 AP 重叠指两台 AP 同时达标的面积占比。所有修改仅保留在当前页面。只在浏览器中解析主动选择的方向图，不保存项目，不向设备下发配置。

| 编辑内墙材质 | 对比降功率方案 |
| --- | --- |
| [![墙体编辑浅色界面](docs/walls.png)](docs/walls.png) | [![覆盖对比深色界面](docs/compare.png)](docs/compare.png) |

## 计划中的扩展

原厂工程只读导入、图纸导入、自动描墙、多楼层、现场校准和自动布点仍在规划中。图纸默认留在浏览器。信道和功率求解、试用和回退由 TPAC 核心负责，未安装本扩展时也可使用基于实测数据的调优。

## 原型回归

在已安装 Playwright 和 Chromium 的 Node.js 环境运行 `node tests/prototype.cjs`。可用 `CHROMIUM_PATH` 选择浏览器，设置 `SCREENSHOTS=1` 重新生成四张预览图。可选设置 `ANT_DIR` 指向本地原厂方向表目录做批量读取验证。测试使用合成户型，不连接 AP。

[GPL-3.0](LICENSE)
