# 《Poedyssey · 红帆诗航》MVP 视觉与交互设计规范手册（第一章「风之岛」沉淀版）

> **文档定位**：以第一章「风之岛」已完工 MVP 为基准，系统沉淀全项目经过多轮视觉重构与交互试错后确立的 **渲染管线、美术风格、3D/2.5D 工艺、UX 叙事链路、文案纪律与避坑清单**。后续开发新岛屿（结晶湾、光速迟滞海、张力鼓面海等）或新奇观时，均以此文档为第一复用标准。

---

## 一、五幕核心架构与数据契约

### 1.1 状态机流转（`src/types/chapter.ts` & `src/store/useGameStore.ts`）
单章完整体验由以下状态顺滑串联，**严禁在同介质场景间生硬切黑屏**：
```
TITLE / CHART ──▶ SAILING ──▶ CROSSING（3.4s GSAP 托举过界）──▶ ISLAND（2.5D 立体书）
                                                                        │
                                                                 点击停泊红帆船
                                                                        ▼
COMPOSING ◀── SURFACING（水粉过场）◀── 左侧上升光柱 ◀── UNDERWATER（声呐+热区+漏斗揭晓）
```

### 1.2 关键代码模块地图
| 模块类别 | 核心文件 | 职责 |
| :--- | :--- | :--- |
| **全局色板 & 配置** | `src/theme/palette.ts`、`src/data/windIsland.json`、`src/types/chapter.ts` | 基准色值、单章叙事文案/异象/关键词/诗句配置 |
| **后处理管线** | `src/components/three/PainterlyMoebiusComposer.tsx`、`src/shaders/PainterlyMoebiusShaders.ts` | 4-Pass Structure Tensor + 8 扇区各向异性 Kuwahara + Moebius 轮廓与排线 |
| **海面与航行** | `src/components/scenes/SailingScene.tsx`、`src/shaders/OceanPrintShader.ts`、`src/components/three/IslandMysteryMist.tsx`、`WindWallCurtain.tsx` | 4 阶 Gerstner 海浪、远距白雾遮蔽、菲涅尔风墙、手绘 Ensō 点击航标 |
| **2.5D 立体书登岛** | `src/components/three/IslandDioramaStage.tsx`、`src/shaders/IslandDioramaShaders.ts`、`src/components/scenes/IslandScene.tsx` | 阶梯底座、卡纸物理厚度、16-tap 模切白边、真实剪影投影、岛上对话与荧光高亮 |
| **海底世界与解谜** | `src/components/scenes/UnderwaterScene.tsx`、`src/components/three/UnderwaterEcosystem.tsx`、`src/shaders/UnderwaterEcosystemShaders.ts`、`src/utils/marchingTetrahedra.ts` | Marching Tetrahedra 地貌、5 类珊瑚+水草+海带生态、横卧沉船、三段式声呐热区与 90° 谜底揭晓 |
| **水粉过场与成诗** | `src/components/ui/SurfacingPoemCinematic.tsx`、`src/components/scenes/ComposingScene.tsx`、`src/components/ui/ComposingPoemSvgOverlay.tsx` | 60fps 冷压水彩纸过场、世界反向流动开尔文波、逐字 3D 切平面投射成诗 |

---

## 二、统一视觉风格与核心渲染管线

### 2.1 色彩规范（`src/theme/palette.ts`）
全作遵循 **地中海蓝白水粉 + 莫比乌斯手绘墨线 + 极克制朱红焦点（视野占比 < 5%）** 的视觉体系：

| Token / 角色 | Hex 值 | 适用场景 |
| :--- | :--- | :--- |
| `paper` | `#FFFFFF` | 纯白天空留白、白浪泡沫、2.5D 纸片模切白边（`#FDFDFB`）、卡纸侧面纸芯（`#F3EFE6`） |
| `mist` | `#8BC9F0` | 远景海面晕染、风墙气柱、水下次级调 |
| `cobalt` | `#1078D8` | 海面中调（`#1674D0` / `#1B7AD6`）、岛屿垂直岩壁主调 |
| `ultramarine` | `#093C96` | 船体与纸片斜向投影（`#0C3B8C`）、诗歌宋体正文墨色（`#062963`）、暗沟阴影 |
| `abyss` / `abyssLight` | `#041B47` / `#082F6E` | 海底深水体积雾、岩壁背光暗面 |
| `vermilion` | `#E32414` | 玩家红帆船/潜艇、朱红词印、水粉海面点击航标、极小印章焦点 |

### 2.2 4-Pass Painterly + Moebius 后处理参数规范（`PainterlyMoebiusComposer.tsx`）
所有 3D 场景必须挂载 `<PainterlyMoebiusComposer />`，确保 **航行、登岛、海底、写诗** 四幕保持完全一致的手绘水粉版画质感：

| 模式 (`mode`) | `painterlyBlend` | `hatchStrength` | `outlineStrength` | `brushScale` | `skipSky` | 轮廓色 `outlineColor` |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `surface`（海面/登岛/写诗） | `0.9`（场景中覆写 `0.86`） | `0.38`（`0.36`） | `0.84`（`0.8`） | `1.85` | `1.0` | `#0A2A66` |
| `underwater`（海底世界） | `0.94` | `0.22` | `0.78` | `2.35` | `0.0` | `#041C38` |
| `composing`（预设档） | `0.45` | `0.14` | `0.55` | `1.85` | `1.0` | `#093C96` |

- **透明光效豁免规则**：所有体积光束、风墙、水下声呐环、白色点击热区、涡流丝带及海洋雪必须设置 `userData={{ skipNormalPass: true }}`，防止 Pass 0b 法线图把透明面片描成黑色方框。
- **自定义顶点置换海面法线**：`OceanPrintShader` 对应的海面网格必须同时绑定 `userData={{ customNormalMaterial: oceanNormalMat }}`，确保 Moebius 轮廓线与暗沟排线沿着真实起伏的 3D 波峰绘制，而非平直网格。

### 2.3 GLSL 编写铁律（Three.js r170 + WebGL2）
1. **禁止手写 `glslVersion`**：让 Three.js 自动注入 `#version` 与内置 uniforms（`cameraPosition`、`modelMatrix`、`viewMatrix` 等）。
2. **禁止重声明 `cameraPosition`**：Three.js 已内置，手写声明会直接编译报错。
3. **避开 GLSL ES 保留字**：禁用 `active`、`sample`、`output` 等变量名。
4. **片段着色器结尾标配**：所有输出颜色的自定义 Shader 结尾必须包含 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`（`Canvas` 统一设置 `toneMapping: THREE.NoToneMapping`、`outputColorSpace: THREE.SRGBColorSpace`），保证跨场景色彩不发灰、不过曝。

---

## 三、分幕视觉与交互规范

### 3.1 海面航行与悬念营造（`SailingScene.tsx` + `OceanPrintShader.ts`）
- **统一海洋基座**：`Sailing`、`Crossing`、`Island`、`Composing` 全部复用同一个 `createOceanPrintMaterial()`（4 阶 Gerstner 波浪 + 软阶跃 3 色钴蓝水粉晕染 + 10fps 定格泡沫），绝不为不同镜头另写廉价平滑渐变水面。
- **远距白雾悬念（`IslandMysteryMist.tsx`）**：远距离航行时，风之岛必须笼罩在双层薄白海雾中（距离 `14.5 -> 42.0` 控制 `IslandMysteryMist` 罩层，`16.0 -> 52.0` 驱动后处理空中白雾 `aerialMistRef`），直到船只驶近才缓缓散开露出岛屿真容，保留探索神秘感。
- **岸外风墙（`WindWallCurtain.tsx`）**：使用 **双频纵向滚动噪点 + 菲涅尔边缘遮罩（`pow(1.0 - abs(dot(N, V)), 2.2)`）** 配合立体飘升风丝，使风墙仅在岛屿左右切线轮廓处浓密参天，正对镜头中央自然透明，不遮挡后方建筑；海面上仅保留贴合海岸的锯齿白沫，不加外圈机械白环。
- **手绘海面点击航标（`createGouacheSeaMarkerMaterial`）**：点击海面巡航时，禁止使用平直 `ringGeometry` 纯红圆圈；必须使用 10fps 定格的手绘朱红破笔 Ensō 环 + 中心点染 + 脉冲白色海沫波纹，到达目标或切键盘操控后平滑淡隐。
- **无缝靠岸**：抵达边界（`distIsland <= WIND_WALL_RADIUS + 0.9`）直接触发 3.4s GSAP 托举与镜头仰角平滑拉升至 45° 俯斜角（FOV `32°`）停泊至左下角木栈道，不切黑屏。

### 3.2 2.5D 立体书登岛剧场（`IslandDioramaStage.tsx` + `IslandDioramaShaders.ts`）
模仿《Wildermyth》《Tengami》《Paper Mario》手工立体纸艺书质感，遵循 **“四层拆解 + 五项防廉价工艺”**：
1. **底座层与和纸肌理**：3–4 层阶梯底座使用法线朝向锁色（顶面纯白 + 垂直岩壁钴蓝 `#1B7AD6` + 手绘垂直排线 `#0C3B8C`），并混入和纸纤维噪点与钴蓝墨点（Stippling），消除塑料渐变。
2. **物理卡纸厚度（Cardstock Extrusion）**：2.5D 透明立绘不能用单面零厚度纸片，必须赋予物理厚度（暖米白粗糙纸芯 `#F3EFE6`），确保在受限 `OrbitControls`（`±25°` 水平微视差）旋转视角时能看见真实的卡纸白切面。
3. **16-tap 实时纯白模切描边**：在 Fragment Shader 中对透明 PNG 采样周边 Alpha 膨胀生成 `#FDFDFB` 模切纸边，外加轻微 X 轴纸面弧拱与 9fps `Boiling Lines` 微抖（风车叶偶发受阻卡顿，体现垂直风切变）。
4. **底部插槽压暗（Contact AO）**：立绘底部 `vUv.y < 0.04` 混入深群青 `#0C3B8C` 压暗咬合，消除“悬空贴纸感”。
5. **真实剪影投影**：所有透明立绘必须绑定 `customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 })`，并启用 `2048×2048` 平行光硬影，彻底消灭深蓝长方形块影。

### 3.3 真实海底生态与纯叙事三段式解谜（`UnderwaterEcosystem.tsx` + `UnderwaterScene.tsx`）
1. **立体自然地貌（`extractIsosurface`）**：
   - 使用 Marching Tetrahedra 生成**非对称分层沉积岩礁崖**（左侧天然凹檐石窟容纳分层鱼群，中央开阔峡谷透出深海光柱，右侧阶梯礁台承托沉船）与远景海山剪影，配合连续沙波海床 `sampleSeabedY`，**禁止使用对称圆洞拱门或悬在画面正中的圆球**。
2. **鲜活珊瑚礁群落**：
   - 必须保证前景与中景视野内生态丰盈：**5 类珊瑚**（桌状珊瑚、管状珊瑚、鹿角珊瑚、脑纹珊瑚、随流轻摆的扇形柳珊瑚）+ **7 叶弧形水草簇** + **长叶海带林** + **成堆苔藓礁石**。珊瑚色板使用融入整体蓝调的水粉矿物质色（海青、青瓷绿、赭黄、淡珊瑚红、砂岩白），避免与岩石同色导致看不见或荧光糖果色破坏画风。
3. **物理异象的第一眼可读性**：
   - **横卧沉船**：采用完整参数化船体几何（尖翘船首+斜桅、船舭与龙骨、尾舱、横座板、主桅与破损朱红三角拉丁帆），以侧倾横卧姿态卡在右侧礁台上，让玩家一眼识别“连船带帆横着沉”的异常。
   - **气泡与鱼群**：气泡出火山缝后锐角 90° 水平横移；鱼群严格分 4 层水平游动并触壁折返。
4. **纯叙事“四阶段”无 HUD 交互链**：
   - **彻底砍掉**左上角信息牌（`underwater-hud`）、刺眼红圈点击靶标与带「收起」按钮的弹窗盒子。
   - **阶段 ① 潜行与微光暗示**：支持 `A / D` 巡航及**点击海面自动潜行**；未探测前，仅在靠近异象时散发微弱水声共鸣，不自动出字。
   - **阶段 ② 声呐探测 → 轻微白色点击热区**：按 `Space`（或点击潜艇附近）发射声呐命中异象后，仅在对应物件上浮现柔和的 **珍珠白呼吸微光点与细环**（`createWhiteHotspotMaterial`），悬停显示 `cursor: pointer`，此时底部仍不出字。
   - **阶段 ③ 点击白色热区 → 底部无边框白色小字**：玩家主动点击白色热区后，屏幕下方以无边框深水羽化渐隐方式浮现一行客观描述诗句（`underwater-subtitle`）。
   - **阶段 ④ 集齐 3 处召唤中央漏斗 → 探查漏斗揭晓 90° 谜底 → 单列竖排离去指引**：
     - 刚入水时中央白色涡流漏斗**必须隐藏**；只有当 3 处异象全部点击查探后，汇流丝线与中央白色涡流漏斗才缓缓浮现并脉动呼唤玩家。
     - 玩家游至中央漏斗并按 `Space` 或直接点击漏斗探查后，画面中上方呈现专属的 **90° 重力向量旋转空间揭晓动效**（`underwater-epiphany`：虚线原重力轴旋转 `-90°` 转为金色水平轴 + 小朱红「气」印 + 「气体的重力，旋转了九十度 / 岸上之风竖直参天，水下之气水平横流」），形式与底部白字完全区隔。
     - 5.2s 谜底隐去后，左侧透下日光上升水柱，旁侧只保留**单列竖排暖金白提示**（「循左侧微光上浮离去」+ 细光柱与微颤朱红菱点），潜艇游入左侧光柱即自然衔接上浮。

### 3.4 水粉上浮过场与开尔文波成诗（`SurfacingPoemCinematic.tsx` + `ComposingScene.tsx` + `ComposingPoemSvgOverlay.tsx`）
- **水粉过场（`SurfacingPoemCinematic`）**：采用 60fps 离屏冷压纸纹 + 多叶湿画法钴蓝/天青水彩晕染背景，核心诗句「他们依旧试图 / 求解风的轨迹方程」统一群青墨色 `#062963` 逐字渗出（不做刺眼标红），下方仅配一枚极小朱红「风」字版画印记。
- **动态世界反向流动（`ComposingScene`）**：锁定 55° 高空俯斜角，红船自左下渐驶入画面停稳后，世界坐标波浪沿航向持续反向流动，营造无尽航行感；尾迹为带有**整体白色大形 + 内部多股编织白沫脊 + 10fps 干笔刷飞白外缘 + 离散水花点彩**的弧形开尔文波。
- **逐字随浪浮现与无框词印（`ComposingPoemSvgOverlay`）**：
  - 船几乎停稳（`uBoat >= 0.90`）后，6 行宋体诗才逐行自上而下依次浮现；**每个汉字单独通过 `evalComposingWavePoint` 计算 3D 波面法线与切平面矩阵**，在各自水面上随浪轻柔上下起伏，绝非整行机械抖动。
  - 页面上方 3 枚词印（「林立 / 折返 / **惯性**」）**去掉白色矩形底框与提示框边框**，直接以朱红刻章质感悬浮于海空之上，可拖拽或点击填入空位。
  - 词印落定后激发的**干笔刷朱红水墨波纹**（`uRipples`）：图层位于白色开尔文波**之上**，扩散半径克制紧凑，且中心点每帧随被填入词槽的 3D 波浪位置实时动态追踪，绝不死锁在松手鼠标偏移处。

---

## 四、文案与叙事纪律

1. **岛上（`ISLAND`）**：保持克制、矜持、微带“谜语人”的诗意口吻，直接把诗句自然融入人物/物件对白中（禁止出现“就像诗里说的……”等出戏桥段）。不同热点的对话句数与诗句落点必须打散随机（单句含诗 / 第一句含诗第二句描述 / 第一句描述第二句含诗），高亮样式仅用 **蓝色正文 + 背后淡红荧光笔底色**，去掉 `【】` 与下划线。
2. **物理原则严谨自洽**：第一章法则为「所有**气体**重力方向旋转 90°，**固体与液体**不变」——因此风竖直向上「不透明地参天」，晾衣架衣物朝上飘扬，而人与屋子稳立石阶。登岛前绝对不能提前剧透“风墙”二字。
3. **水下（`UNDERWATER`）**：采用**极简客观白描**描述异常现象（如气泡水平横移、鱼群分层折返、帆船横向倾覆），篇幅精炼（单句 ≤ 22 字），把“为什么”留给中央漏斗揭晓时刻。
4. **核心意象与填空词**：核心高潮句「他们依旧试图 求解风的轨迹方程」由上浮过场独享，不提前在岛上出现；成诗页 3 个填空词锁定为「林立 / 折返 / 惯性」（`求解` 保留在原句中不作填空）。

---

## 五、多次试错沉淀的避坑清单（后续岛屿必读）

| 序号 | 曾踩过的坑 / 失败方案 | 最终确立的正确做法 |
| :---: | :--- | :--- |
| **1** | **直接用 `MeshStandardMaterial` 做 3D 底座与平面纸片立绘** | 底座成灰泥巴、纸片像悬空贴纸且投出矩形黑影。必须用 **N.y 法线锁色 + 和纸肌理 + 卡纸物理厚度 + 底部 Contact AO + `MeshDepthMaterial(alphaTest: 0.5)`**。 |
| **2** | **水下背景放对称圆洞山 + 顶部大黑球 + 稀疏尖刺水草** | 极像廉价测试场景。改用 **Marching Tetrahedra 非对称岩壁 + 5 类矿物质色珊瑚 + 7 叶弧形水草簇 + 海带林**，并注意珊瑚配色不能与深蓝岩壁撞色。 |
| **3** | **水下加左上角 HUD 状态牌 + 红圈靶标 + 带「收起」按钮弹窗** | 严重破坏沉浸感。直接砍掉 HUD 牌与弹窗，改为 **声呐探测 → 物件轻微白光热区 → 点击后底部无边框小字**；集齐后才显现中央漏斗。 |
| **4** | **成诗页单独用一套平滑正弦波海面，或把白浪拆成几条散白虫** | 必须与航行页共用 `OceanPrintShader`，且开尔文波要先有**整体白色大形**，再在内部叠加编织白沫纹理与飞白边缘。 |
| **5** | **用屏幕坐标直接算成诗落印波纹，或用 `Math.pow(negative, p)`** | 文字随波浪摇曳时屏幕坐标点击会偏离文字；波纹必须追踪 **槽位 3D 世界坐标的每帧实时波面投影**。几何构建中的 `Math.pow(u, p)` 必须对底数做 `clamp01` 防浮点负误差产生 `NaN`。 |
| **6** | **在 `SailingScene` / `UnderwaterScene` 直接给 `<Canvas>` 挂 DOM `onPointerDown` 做点击移动** | DOM 指针事件会绕过 Three.js 网格的 `e.stopPropagation()` 抢先触发。点击空水巡航必须用置于热区 `z` 平面之后的隐形 Three.js `<mesh onClick>`。 |
| **7** | **浏览器 QA 不等 WebGL 首帧着色器编译或未重置 `localStorage`** | 易截到白屏或跨轮残留的已通关状态。自动化验证前必须通过暂停菜单重置进度，且在 `networkidle` 后等待 `~2000ms` 再截图。 |
