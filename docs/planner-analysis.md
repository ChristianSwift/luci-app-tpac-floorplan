# TP-LINK 无线规划工具 V1.0.5 技术分析

[官方软件页](https://resource.tp-link.com.cn/pc/docCenter/showDoc?id=1656038819405938) · [Floorplan 开发计划](plan.md) · [交互原型](../prototype/index.html)

**直接影响设计的结论**。按型号共享 AP 规划档案，按频段查找方向图。环境、墙体损耗和功率都参与计算。热图显示最强预测信号，不能据此确认吞吐量、干扰或终端实际关联。工程可先按 ZIP 解析，导入的数据仅作为规划草稿。

## 1. 样本与证据范围

| 样本 | SHA-256 |
| --- | --- |
| 官方 V1.0.5 ZIP | `d042527bf9916a74e3a8e55e82874c1caf9e26b4f8ea8f3ddcf333bd3bd1fc4e` |
| 安装包中的 tpwp-1.0-SNAPSHOT.jar | `777ec1dcd030d4a180841061961d271a1ec8336bae19da35075ce7e7088f22a2` |

从 InstallShield 安装包静态提取文件，清点 JSON、中文资源、XLS 工作表与 Java 类。使用 CFR 0.152 阅读控制流，用 javap 核对关键常数、分支和整数运算。下文类名省略 com.tplink.smb.tpwp 前缀。未运行 Windows 客户端，未获得原厂保存的实际工程。数值为所分析安装包的默认参数或独立算例，尚未进行原厂画面逐点比对。仓库不包含厂商程序、反编译源码、产品图片或天线表。

## 2. 传播模型

### 2.1 从图纸到预测值

`heatmap.Emulation.generateEnvironment` 以图纸像素和每像素米数建立网格，读取接收高度、环境和当前频段。`generateAps` 取模型名、当前功率、坐标、高度、安装方式、旋转角和信道。变量 mimo 在此调用路径携带信道号，不能当成空间流数。信道 1 对应 2412 MHz，信道 36 对应 5180 MHz。

`Algorithm.PlanSimulateAlgorithm.calculateDBOfPixelNoWall` 的无障碍计算可归纳为

```text
d = sqrt(horizontal_m² + (ap_height_m - receiver_height_m)²)
R0 = Pt + G(direction, frequency) + 2 + A + C - P
     - 20 log10(f_MHz) - 10 n log10(d_m)
```

Pt 为所选发射功率，G 为方向修正，常数项 2 在该路径固定。室内 C 为 27.56，室外为 35.4。P 来自环境配置 floorP，是按场景扣除的常数，不能按穿楼层数再次相乘。平面图的朝向和安装方式影响查表角度。原型为避免零距离对数取最小 1 米，这是本项目的近场限制。

| 室内场景 | n | P | A（2.4 GHz） | A（5 GHz） |
| --- | ---: | ---: | ---: | ---: |
| 开放 | 2.2 | 0 | 5.75 | 16.05 |
| 半开放 | 2.5 | 6 | 8.51 | 12.26 |
| 封闭 | 3 | 6 | 8.51 | 12.26 |
| 走廊 | 1.8 | 0 | −0.82 | 5.05 |

`environment-data.json` 提供 n 和 P。虽然存在 decayN5G，所查入口两频均读取 decayN。`calcEnvFactorA` 优先读 setting-data.json 对应频段的 transferModel 设置，查找异常才用环境中的 envFactorA。原厂接收高度默认 1 m，吸顶、桌面、面板、壁挂、抱杆的默认安装高度分别为 2.8、1、0.3、2.6、10 m。默认显示下限 −75 dBm，独立于覆盖验收目标。

**复算点**。半开放、Pt 20 dBm、G 取 0、三维距离恰为 10 m、无遮挡，信道 1 为 −40.58 dBm，信道 36 为 −43.47 dBm。直穿一面 120 mm 砖墙后分别为 −44.58、−50.47 dBm，尚未计入绕射。固定环境和方向时，距离增加十倍，直达项减少 10n dB。

### 2.2 穿墙、绕射与多 AP

`PlanSimulateAlgorithm.APTask.run` 先生成无墙矩阵、再计算穿透损耗并相减。室内随后调用 `DiffractionAlgorithm.calculatedDiffraction`，基于墙端点、波长、路径距离和 Fresnel 分段函数修正阴影区。末端逻辑对直穿与绕射损耗择优，存在几何和数值条件分支。不能把绕射损耗无条件叠加到穿墙结果上。室外走 TransAlgorithmOutdoor，比较遮挡高度与视线，部分分支使用 200 dB 遮挡值，不能套入室内材质。

各 AP 的结果逐像素保留较强值，最终上限 −20 dBm。此路径未见按信道带宽、占空比或终端负载合成干扰。Floorplan 应另算次强信号、双覆盖面积和频块冲突，测量缺失时禁止声称获得真实 SINR 或吞吐量。

## 3. 障碍物参数

来自 obstacle-data.json，名称与 language_zh.properties 对照。下表仅作模型起点，实际建筑的湿度、结构和覆膜会改变结果。

| 障碍物 | 厚度 mm | 2.4 GHz 损耗 dB | 5 GHz 损耗 dB |
| --- | ---: | ---: | ---: |
| 砖墙 | 120 | 4 | 7 |
| 砖墙 | 240 | 15 | 25 |
| 木门 | 40 | 3 | 4 |
| 合成材料 | 20 | 2 | 3 |
| 石棉 | 8 | 3 | 4 |
| 玻璃窗 | 50 | 4 | 7 |
| 有色厚玻璃 | 80 | 8 | 10 |
| 混凝土 | 240 | 25 | 30 |
| 防弹玻璃 | 120 | 25 | 30 |
| 金属 | 8 | 30 | 35 |

`obstacleToWallInfo` 选择 twoWeaken 或 fiveWeaken。室内折线按相邻坐标对构成墙段。`TransAlgorithm.getDecayByAngle` 直接返回该段损耗，未按厚度再乘一次，未见按入射角连续放大。共享端点存在两侧损耗比较和半权处理。不能将 240 mm 砖墙视为两个 120 mm 砖墙。原厂编辑提示范围为厚度 0–1000 mm、每频段 0–100 dB。室外建筑和树木单列，缺少固定双频值，不能当作零损耗材料。

## 4. AP 产品库与天线

- ap-data.json 有 32 个不同型号，13 个声明支持 5 GHz。包含型号、资料版本、安装枚举、双频功率上下限、可选信道及图标。ApType 的安装枚举 1 至 5 依次为吸顶、面板、桌面、壁挂、抱杆。初始功率 Lv10，默认取对应信道表首项。功率等级中间档按跨度乘以等级减一后整除 9 再加最小值，字节码中整数除法先于取整。
- ap-images 有 32 张产品图。export/ap-info.xls 为产品介绍工作表。仿真方向表另存于 data/ant，35 个无扩展名的工作簿均可读取。按型号及频段应有 45 个组合，精确匹配 34 个，另有 1 个文件未匹配目录需求。
- APRadiateGainManager 按型号名查找 2.4 GHz 表，5 GHz 追加 `_5G`。没有用硬件版本拼接文件名。频率按最近采样点选择，2.4 GHz 从 2400 到 2500 MHz 步长 5，5 GHz 从 5000 到 6000 MHz 步长 50。每个频点读取 25 × 13 个方向值，角度间隔 15°。APInfo 依据安装姿态转换角度后做双线性插值。缺文件时结果保持零矩阵。原厂读取还要求频点行号大于零，因此表中首行频点需要单独测试。
- **TL-AP1308GI-PoE** 在目录中标注 1.0，属于面板型。两个频段都缺方向表。全型号共享同一份规划资料，V2 可直接使用。原厂缺表时方向修正为 0 dB，不能理解为天线实际没有增益。目录中 2.4 GHz 范围 5–22 dBm、信道 1–13，5 GHz 范围 3–20 dBm、信道 36/40/44/48/149/153/157/161。目录范围仅用于规划。执行时由核心校验地区、AP 实际回报和已验证组合。
- 其余双频均缺表的型号为 TL-HDAP2600C-PoE、TL-AP900I-PoE、TL-AP1758GI-PoE 和 TL-AP1300I-PoE。单频 TL-AP301P 也缺表。避免用相似型号顶替。

## 5. 工程文件与迁移

ProjectFileChooser 接受 .tpwp 和 .zip。ProjectFile 使用 ZIP 容器，写入采用 Deflate 方法 8、等级 5。保存文本时 native2Ascii 对较高码位进行转义。读取 JSON 时先按标准转义处理，避免对路径或中文做两次反转义。

| 位置 | 结构与用途 |
| --- | --- |
| project.json | ProjectInfo，含 version、projectName、created、updated |
| projectstructure.json | Node 树，nodeName、nodeType、subNodes、subPages、pageId。按 ID 引用图纸 |
| projectdata.json | Page 数组，按 pageId 建索引。空工程读入路径也处理空文本 |
| images/ | 图纸底图，按 imageId 引用。部分图像导入时转为 PNG |

**单页字段**。pageName、envType、scale、iconScale、minDbm2、minDbm5、imageId、obstacledata、apdata、areadata。scale 表示米/像素，iconScale 是显示比例。minDbm 为零时回退默认显示下限。每页不一定代表物理楼层，需要用户确认楼层对齐关系。

**几何映射**。障碍物 points 按 x、y 交替存放，双频参数来自该障碍物实例。AP 包含 apId、model、x、y、height、theta、currentInstallType、power2/5、channel2/5。信道在对象中为字符串。导入时先验证比例，再将平面像素坐标乘 scale 转米，禁止重复缩放高度。不要将 apId 当作控制器认领的设备身份。

**兼容性验证顺序**。先用合成 ZIP 覆盖多页、中文、缺图、重复 ID、空工程、未知型号、无效缩放及坐标，再用原厂新建的最小工程和多图工程回归。只读解析已知条目，限制解压大小、数量和像素，不执行归档内文件，不覆盖原件。保留未知字段和告警。导入的 AP 一律为虚拟设备，只有用户主动绑定后才向主程序请求预览。没有实样往返验证前不提供原格式写回。

## 6. 实现边界

当前交互原型用于核对室内直达路径、材料、显示下限与覆盖目标。墙角采用简化相交判断。[方向图插值与墙端绕射](antenna.md)已在原型实现，采用独立近似。与原厂的数值对照、室外计算、原厂工程导入和实测校准均需按[阶段验收](plan.md)另行验证。建议使用无墙、单墙、门洞、墙端、两台同频 AP 五种场景逐点对照，分开报告公式误差、模型误差和实测误差。
