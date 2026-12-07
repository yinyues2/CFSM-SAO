# SAO 系列探针主题 (SAO Series Probe Theme)

<p align="center">
  <strong>服务于探针数据呈现本身的高自由度模块化主题</strong>
</p>

<p align="center">
  <a href="https://github.com/WAOR/Komari-Theme-SAO">🌸 Komari 端</a> &nbsp;|&nbsp; 
  <a href="https://github.com/WAOR/CFSM-SAO">☁️ CFSM 端</a> &nbsp;|&nbsp; 
  <a href="https://github.com/WAOR/Monitor-SAO">⚡ 极简探针端</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License">
  <img src="https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen" alt="Node Version">
  <img src="https://img.shields.io/badge/TypeScript-Strict-blue" alt="TypeScript">
</p>

<p align="center">
  <img src="./preview.png" alt="Theme Preview" width="100%">
</p>


## 🌐 本分支增强版说明 (`yinyues2/CFSM-SAO`)

本仓库基于上游 [WAOR/CFSM-SAO](https://github.com/WAOR/CFSM-SAO) `v2.5.1` 维护，在保留原版全部主题视觉与配置能力的基础上，新增交互式 3D 点阵地球背景、Lenis 丝滑滚轮及多项实用监控增强。

### ⚡ 快速安装（CF-Server-Monitor）

无需本地编译，登录 CFSM 后台进入「主题设置 / 主题商店」填入自定义主题地址即可使用：

* **追踪最新构建版（推荐）**：
  ```text
  https://github.com/yinyues2/CFSM-SAO/tree/dist
  ```
* **锁定当前稳定版 `v2.5.1.10`（防 CDN 缓存）**：
  ```text
  https://github.com/yinyues2/CFSM-SAO/tree/418093db2ad6d2f2c1a06dad46718249fdaf4336
  ```
* **离线压缩包**：前往 [Releases](https://github.com/yinyues2/CFSM-SAO/releases) 下载 `CFSM-SAO-v2.5.1.10.zip`。

### ✨ 本分支新增特性（v2.5.1.10）

* **无损画质深度性能优化**：在 100% 保留 3D 球面光照与暗色球体核心、外圈大气日冕、毛玻璃卡片、动态带宽曲线、ECG 发光、极光流光文字与拖拽置顶特效的前提下，通过预烘焙双态球体底图（1:1 GPU Copy Blit + 精确线性混合）、裁除画布左侧 21% 空白像素冗余、实时带宽波场 Canvas 零回流直绘（页面稳态 Layout 降至近乎 0ms）、移除冗余嵌套与动态浮标 `backdrop-filter`、将常驻 CSS 动画改造为纯 GPU 合成层（`opacity`/`transform`）、地球订阅切片隔离（免疫 1Hz WS 指标重绘）、按需触发 Lenis 滚轮与自适应帧率调度（静默巡航稳态 ~30fps、交互瞬间恢复原生 60–240Hz），大幅降低 Firefox/Chrome 持续 GPU 3D 与 CPU 占用。

* **交互式 3D 点阵背景地球**：立体球面光照、大气 Fresnel 光晕、经纬网格、洲际大圆弧动态数据光束、在线脉冲信标与 GPU 合成磨砂浮标（一行一节点名、自动防重叠、地平线平滑淡入）。
* **水平阻尼拖拽、置顶渐显与强光效**：支持桌面端鼠标与移动端触控纯水平旋转及松手长尾惯性滑行（严格锁定纬度、不干扰竖向滚动与卡片/图表交互）；拖动地球时平滑渐显置顶到最顶层并激发多层大气日冕与信标强光效（松手后强光效延续 2 秒再平滑恢复，5 秒未继续拖动自动渐隐回落背景层）；无视 Windows 性能模式 / 移动端减弱动态效果导致的动画冻结，移动端自动降低浮标合成与点阵绘制开销以保障 60/120Hz 滚动流畅度。
* **城市级精准定位 & 自定义隐藏坐标**：内置全球主流云厂商城市与州/省中英文词典（含国家一致性校验），自动从节点名解析位置；也支持在 CFSM 节点标签中写入 `geo:纬度,经度`（如 `geo:33.68,-117.83`）手动微调坐标，前端会自动隐藏该标签不在卡片展示。
* **全站 Lenis 丝滑阻尼滚动**：桌面端及混合触控本统一启用平滑阻尼滚轮与热力图点击平滑跳转，移动端保留原生惯性滚动体验。
* **实用监控补丁**：
  * 支持逐节点独立的首页延迟线路切换记忆；
  * 自动隐藏探测目标设为 `0` 的禁用线路；
  * 新增流量阈值显示开关（兼容双层大卡、经典大卡、紧凑卡与详情页）；
  * 首页延迟条自动回填最近 6 小时历史数据，避免刚打开页面时空白。

---

### ✨ 2.5 全新特性

#### 🎨 配色方案
* **新增「云雾抹茶」**：全新精调的抹茶质感配色，现已设为**当前默认方案**；同时优化「命运石之门」「EVA」「经典标准」配色方案，请在总览设置中重新切换任意配色方案体验全新配色；

* **配色方案单向联动**：在「总览设置 > 配色方案」中切换配色时，会自动单向联动同步对应的「服务器与卡片配色」配套预设；在服务器设置页面改变服务器卡片颜色不会反向同步至全局。

#### ✨ 视觉与交互
* **集群状态卡片支持 3D 翻转**：点击卡片空白区域即可临时在趋势大盘与方格矩阵之间 3D 翻转；
* **新增「冬夜落雪」季节特效**：默认关闭，可在「主题设置 > 其他设置」中按需开启；
* **新增「深色模式彩色标识」**：LOGO 与站点名称将随配色方案自动变色（默认开启，可在「其他设置」中关闭；<em>注：目前彩色标识仅适配「云雾抹茶」「命运石之门」</em>）；
* **站点图标与名称微调**：优化显示尺寸比例，并支持在「其他设置」中自由切换 LOGO 图标；
#### 🔧 布局与体验优化
* **新增按运行时长排序**：服务器卡片支持按「运行时长」排序，并优化各排序选项描述文案，含义更清晰；
* **收敛首页操作入口**：将原位于服务器集群右上角的「卡片排序按钮」归拢至右上角折叠菜单，首页视觉更整洁；
* **统一配色设置路径**：将原位于右上角折叠菜单的「卡片颜色设置」整合至「主题设置 > 服务器设置」中；
* **修复总览设置页层级**：解决设置项排版嵌套过深的问题，操作路径更扁平直观。


---

### 🎨  2.0 特性
* **全新透白磨砂与通透质感**：2.0 版本确立了高通透半透明磨砂毛玻璃主题基调，彻底告别单薄生硬的平面表现，深浅模式卡片均极具立体感；
* **SAO 双层底座服务器卡片**：节点卡片引入全新立体双层底座形态，与LuminaPlus 经典卡片样式自由切换，信息聚合层次分明；
* **指标数据图形化呈现**：总览指标小卡全面接入高精度数据微图（实时带宽波浪双曲线、今日流量 7h 出入站柱状图、平均 CPU 频谱律动柱等），支持指标卡片微图动/静态模式切换；
* **三网丢包指标卡片**：电信、联通、移动分线透视，直观掌握骨干网丢包波动，右上角内嵌专属弹窗支持自由挑选参评节点；
* **资产多币种汇率换算**：支持选择 CNY、USD、EUR 等结算货币并自动计算剩余价值；
* **稳定评分卡片**：基于丢包+抖动偏离+晚高峰突增算法的线路稳定性评分卡片，客观呈现过去24小时的服务器线路稳定性评分并进行排名。


---

### 🎨  1.0 特性
* **首页流光幻彩用户昵称**：问候语搭载动态渐变流光昵称，Komari 端自动同步后端账户，CFSM 与 Monitor 端支持登录后点击直接快速编辑；
* **中性碳黑与护眼浅灰**：纯正中性深色底色；浅色模式降低视觉眩光；
* **资产数据一键防窥**：敏感节点费用与资产总值默认隐藏，支持顶栏快捷键一键安全截图分享；
* **iOS 灵动岛全景融入**：安全区色彩自然漫延至状态栏与灵动岛背后，彻底消除顶部色彩断层。
---

### 🎮 集群状态双形态自由切换
支持在主题管理中根据集群规模与偏好自由切换集群状态呈现方案：

#### 〰️ 「SAO 趋势大盘」
专为小集群打磨的集群状态呈现方案：
* **分段式在线健康指示格**：单机一格映射存活状态，全站在线率一目了然；
* **SVG 实时吞吐波形**：轻量贝塞尔实时曲线，内置自适应标尺算法，流畅呈现瞬带宽状态；

#### 🔲 「SAO 方格矩阵」
专为大规模集群打造的高密度俯瞰热力看板：
* **整屏机架热力**：突破趋势大盘的单行在线绿限制，单屏容纳上百台机器，溢出无缝垂直滚动；
* **实时吞吐动态梯级**：单机方格根据对应服务器的实时吞吐呈现动态色彩梯级变幻；
* **联动主题配色方案**：方块色彩联动主题配色方案，更多个性化配色将随版本持续扩充；
* **微型点阵画板与开场预设**：配备 20×5 微型像素 DIY 画板，内置多种点阵图案、文字等常用预设，支持一键载入、支持用户自定义绘制开场图案跨设备漫游同步；
* **开屏激光扫光动效**：主题内置多款开屏动效设计并将持续更新，动效结束呼吸聚能后平滑切入实时集群数据；
* **闲置机位灵动呼吸填充**：可选开启闲置插槽模拟数据，周期性随机变幻速率，保持整屏矩阵饱满生动。

---

### 🏷️ 节点高级彩色标签定制 (Radix Colors)
各探针原生支持的色彩非常有限。SAO 主题在前端层面全量引入并支持了完整的 [Radix UI Colors](https://www.radix-ui.com/themes/docs/theme/color) 调色板，可在后台为线路或节点自由指定丰富的高定专属色彩：

* **🌸 Komari 端指定语法**：在后台节点标签中填写 `标签名<颜色>`，多标签用分号 `;` 分隔：
  ```text
  CN2GIA<Blue>;9929<Tomato>;CMIN2<Grass>;精品网<Amber>
  ```
* **☁️ CFSM 端指定语法**：在后台节点备注中填写 `标签名-颜色`，多标签用英文逗号 `,` 分隔：
  ```text
  CN2GIA-Blue,9929-Tomato,CMIN2-Grass,精品网-Amber
  ```
* **⚡ 极简探针端说明**：因当前极简探针官方服务端尚未提供节点标签（Tags）字段，该功能暂处于冻结等待期，待服务端后续开放后主题将第一时间跟进适配。
* **支持的色彩池**：全量支持 Radix UI 规范色彩名（不区分大小写）：
  > `Tomato` · `Red` · `Ruby` · `Crimson` · `Pink` · `Plum` · `Purple` · `Violet` · `Iris` · `Indigo` · `Blue` · `Cyan` · `Teal` · `Jade` · `Green` · `Grass` · `Lime` · `Mint` · `Sky` · `Amber` · `Yellow` · `Orange` · `Gold` · `Bronze` 等。

---

## 📸 视觉效果预览

### 🎬 动态效果实录 (Video Demo)

https://github.com/user-attachments/assets/0540209f-442d-4977-b872-ff04821e0843

---

### 🖥️ 桌面端集群全景 (Desktop Overview)

#### ✨ 全新默认配色：云雾抹茶 (Aurora Glow)
| 深色模式 (Dark Mode) | 浅色模式 (Light Mode) |
| :---: | :---: |
| <img src="./docs/images/云雾抹茶-深色模式.png" alt="深色模式 云雾抹茶配色" width="100%" /> | <img src="./docs/images/云雾抹茶-浅色模式.png" alt="浅色模式 云雾抹茶配色" width="100%" /> |

#### 1. 深色极客体系 (Dark Mode)
| EVA 初号机配色 · 方格矩阵 | 命运石之门配色 · 方格矩阵 |
| :---: | :---: |
| <img src="./docs/images/dark+EVA配色+方格矩阵.png" alt="深色模式 EVA 初号机配色 方格矩阵" width="100%" /> | <img src="./docs/images/dark+命运石之门配色+方格矩阵.png" alt="深色模式 命运石之门配色 方格矩阵" width="100%" /> |

#### 2. 浅色典雅体系 (Light Mode)
| 经典标准配色 · 方格矩阵 | 命运石之门配色 · 方格矩阵 |
| :---: | :---: |
| <img src="./docs/images/light+经典标准配色+方格矩阵.png" alt="浅色模式 经典标准配色 方格矩阵" width="100%" /> | <img src="./docs/images/light+命运石之门配色+方格矩阵.png" alt="浅色模式 命运石之门配色 方格矩阵" width="100%" /> |

| 经典标准配色 · 趋势大盘 | EVA 初号机配色 · 趋势大盘 |
| :---: | :---: |
| <img src="./docs/images/light+经典标准配色+趋势大盘.png" alt="浅色模式 经典标准配色 趋势大盘" width="100%" /> | <img src="./docs/images/light+EVA配色+趋势大盘.png" alt="浅色模式 EVA 初号机配色 趋势大盘" width="100%" /> |

---

### ⚙️ 主题设置与 DIY 高级定制 (Customization & Layouts)

| SAO 指标卡池（自由点选与拖拽重排） | SAO 方格机架矩阵与开屏动效设定 |
| :---: | :---: |
| <img src="./docs/images/SAO指标卡池.png" alt="SAO 指标卡池" width="100%" /> | <img src="./docs/images/SAO%20方格矩阵.png" alt="SAO 方格矩阵" width="100%" /> |

| 实时带宽评级徽章自定义 (DIY) |
| :---: |
| <img src="./docs/images/带宽评级徽章DIY.png" alt="带宽评级徽章 DIY" width="100%" /> |

---

### 📱 移动端精细响应式适配 (Mobile Experience)

| 云雾抹茶配色 · 深色模式 | 云雾抹茶配色 · 浅色模式 |
| :---: | :---: |
| <img src="./docs/images/云雾抹茶-深色模式-移动端.jpg" alt="移动端 云雾抹茶配色 深色模式" width="100%" /> | <img src="./docs/images/云雾抹茶-浅色模式-移动端.jpg" alt="移动端 云雾抹茶配色 浅色模式" width="100%" /> |

| 移动端全息方块矩阵呈现 (EVA 配色) | 移动端多功能主题设置抽屉 |
| :---: | :---: |
| <img src="./docs/images/移动端+EVA配色+方块矩阵%20呈现效果.png" alt="移动端 EVA 配色方块矩阵" width="100%" /> | <img src="./docs/images/移动端%20主题设置.png" alt="移动端 主题设置" width="100%" /> |

---

## 🧩 多端特性对比矩阵

| 核心特性 / 维度               |                         🌸 Komari 端                          |                      ⚡ 极简探针端                       |                  ☁️ CFSM 端                   |
| :---------------------- | :----------------------------------------------------------: | :------------------------------------------------: | :------------------------------------------: |
| **方格矩阵**                |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **趋势大盘**                |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **磨砂玻璃卡片**              |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **带宽评级徽章自定义**           |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **双层底座服务器卡片**           |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **指标卡专属动态微图**           |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **微图动/静态模式切换**          |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **首页流光幻彩昵称**            |                           🤖 自动读取                            |                     ✏️ 点击编辑保存                      |                  ✏️ 点击编辑保存                   |
| **三网丢包指标卡片**            |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **资产多币种汇率换算**           |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **稳定评分指标卡片 & 天梯榜**      |                           🏆 独占支持                            |                      ❌ 受限暂未支持                      |                   ❌ 受限暂未支持                   |
| **指标小卡数量**              |                          ✅ 14 张指标卡片                          |                     ✅ 13 张指标卡片                     |                  ✅ 12 张指标卡片                  |
| **主题配色方案**              |                           ✅ 持续更新中                            |                      ✅  持续更新中                      |                   ✅  持续更新中                   |
| **开屏动效 & 点阵画板**         |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **主题更新感知提示**            |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **地区标签惯性拖动 & 超限自动循环滚动** |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **光柱色彩 & 延迟丢包阈值自定义**    |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **主题设置随改随存**            |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **资产隐蔽保护**              |                             ✅ 支持                             |                        ✅ 支持                        |                     ✅ 支持                     |
| **节点标签自定义色彩**           |                     🏷️ 指定色彩 (`标签<颜色>`)                      |                     ⏳ 待后端开放接口                      |              🏷️ 指定色彩 (`标签-颜色`)              |
| **部署方式**                |                     主题商店搜索一键安装 / 上传 ZIP                      |                 填入仓库地址一键安装 / 上传压缩包                 |             主题商店搜索一键启用 / 仓库地址安装              |
| **项目地址**                | [Komari-Theme-SAO](https://github.com/WAOR/Komari-Theme-SAO) | [Monitor-SAO](https://github.com/WAOR/Monitor-SAO) | [CFSM-SAO](https://github.com/WAOR/CFSM-SAO) |

---

## 🏷️ 多端版本号规范与维护机制

**SAO 系列探针主题**目前涵盖 [Komari-Theme-SAO](https://github.com/WAOR/Komari-Theme-SAO)、[CFSM-SAO](https://github.com/WAOR/CFSM-SAO) 与 [Monitor-SAO](https://github.com/WAOR/Monitor-SAO) 三个版本。为兼顾**跨端核心功能演进的一致性**与**单一探针平台差异化适配的灵活性**，三端主题版本号遵循以下维护约定：

```text
v 主版本 . 次版本 . 修订版本  (规范格式: vX.Y.Z)
   │        │        │
   │        │        └── 单端专属补丁/小修小补（Patch，各端按需独立递增，不追求一致）
   └────────┴─────────── 跨端核心功能与架构重塑（Major.Minor，三端严格对齐）
```

- **前两位（`X.Y` - 主版本与功能代际）**：代表跨端通用的新功能、重大特性与架构重塑（如全新主题配色、动效升级、自定义光柱、设置后台重构等）。三端主题在此层级保持**严格对齐**，确保多平台用户享有相同的功能体验与视觉质感。
- **末位（`Z` - 单端修订补丁）**：代表针对特定探针后端的专属修复、接口兼容与小修小补。
  - 由于各探针服务端（Komari、CFSM、极简探针）的底层技术栈、接口规范与更新节奏各不相同，当某一端需要单独修复平台缺陷或优化特定机制时，仅独立递增该端的末位补丁号；
  - 其他未受影响的端保持既有稳定版本，**日常维护期各端末尾修订号不追求刻意对齐**；
  - **跨端汇合机制**：当后续推出跨端通用的新特性、迭代至下一个功能代际（如递增次版本号进入新的 `X.(Y+1).0`）时，三端版本号将再次同步对齐，末位补丁号归零。

---

## 🚀 安装与部署

SAO 主题已上架三端各自的主题生态，均提供便捷的一键安装或离线部署支持：

### 🌸 Komari 端
* **方式一：主题商店一键安装（推荐）**  
  进入 Komari 管理后台「主题商店」，搜索 **SAO** 点击安装并启用。
* **方式二：手动上传安装包**  
  前往 [Komari-Theme-SAO Releases](https://github.com/WAOR/Komari-Theme-SAO/releases) 下载主题压缩包，在后台主题管理中上传启用。

### ⚡ 极简探针端 (Monitor-Probe)
* **方式一：仓库地址一键安装（推荐）**  
  在极简探针管理后台「主题设置」页面，复制填入极简探针主题仓库地址 `https://github.com/WAOR/Monitor-SAO` 即可一键拉取安装。
* **方式二：手动上传安装包**  
  前往 [Monitor-SAO Releases](https://github.com/WAOR/Monitor-SAO/releases) 下载最新打包产物 `theme.tar.gz`，在后台主题设置页面上传启用。

### ☁️ CFSM 端 (CF-Server-Monitor)
* **方式一：使用本分支增强版（带 3D 地球与 Lenis 滚轮）**  
  在 CFSM 后台主题设置中填入自定义主题地址：
  - 追踪最新构建版：`https://github.com/yinyues2/CFSM-SAO/tree/dist`
  - 锁定 `v2.5.1.10` 稳定版：`https://github.com/yinyues2/CFSM-SAO/tree/418093db2ad6d2f2c1a06dad46718249fdaf4336`
  - 离线包：前往 [Releases](https://github.com/yinyues2/CFSM-SAO/releases) 下载 `CFSM-SAO-v2.5.1.10.zip`
* **方式二：使用上游原版主题**  
  登录 CFSM 后台前往「主题商店」搜索 **SAO**，或填入 `https://github.com/WAOR/CFSM-SAO/tree/dist`。

---

## 💖 致谢

感谢以下优秀开源项目与社区贡献者的付出：
* **[stqfdyr/komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina)**：初代优雅主题开创者。
* **[shanyang242/Komari-Theme-LuminaPlus](https://github.com/shanyang242/Komari-Theme-LuminaPlus)**：出色的功能增强分支与架构设计。
* **[volcano-1025/CFSM-Theme-LuminaPlus](https://github.com/volcano-1025/CFSM-Theme-LuminaPlus)**：CFSM 平台的早期移植探索。
* **[guboysky/LuminaPlus](https://github.com/guboysky/LuminaPlus)**：Monitor 探针平台的移植尝试。
* **[Montia37/komari-theme-purcarte](https://github.com/Montia37/komari-theme-purcarte)**：动态背景视频的设计与参考素材。
* **[komari-monitor/komari](https://github.com/komari-monitor/komari)**、**[huilang-me/CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor/)** 与 **[monitor-probe/monitor](https://github.com/monitor-probe/monitor)**：探针监控服务端的作者及社区维护者。

* **[WAOR/CFSM-SAO](https://github.com/WAOR/CFSM-SAO)**：本分支所基于的上游原版 SAO 主题。
* **[Sa3ura/cfsm-theme-glyphscape](https://github.com/Sa3ura/cfsm-theme-glyphscape)**：3D 点阵地球的 Natural Earth 陆地掩码与球面投影参考（MIT）。

---

## 📄 开源许可证

SAO 系列主题基于 [MIT License](LICENSE) 开源发布。
