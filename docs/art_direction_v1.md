# 《Poedyssey · 红帆诗航》全局美术指导规范 (Art Direction v2.0 — Painterly + Moebius Edition)

**文档用途**：Sprint 3B 视觉重构的唯一美学与技术标尺（对照 `poedyssey_prd_v1.4.md`、Maxime Heckel Painterly + Moebius 着色器体系与水下等高线规范）。  
**适用范围**：第一章《风之岛》全五幕及全站 UI 控件。
**v2.0 重大升级**：遵循用户明确授权，**解除此前 8 色硬锁定与 `ΔE <= 8` 像素门禁限制**，全面引入 **Maxime Heckel 4-Pass GPU Painterly（结构张量 + 8 扇区各向异性 Kuwahara 油画笔触）+ Moebius 后处理（深度与法线 Sobel 颤动描边 + 3 阶斜向排线）**，并与 Evan Wallace `fwidth` 水下等高线、Godot 抗摩尔纹、Bayer 有序抖动光束及 `参考图/2` 双形态去底切图深度融合。

---

## 一、视觉锚点与冻结保护红线

### 1. 参考图基准映射
| 参考文件 | 锚定场景 | 约束说明 |
| :--- | :--- | :--- |
| `参考图/1海面主视角全景图.png` | `TitleScene`、`SailingScene` | 36%–40% 纯白天空留白、蓝白等高线涡流、暗沟细红线、斜向白色点彩日光带、垂直风墙与远景岩礁 |
| `参考图/2主角双形态对照图.png` | `ProceduralBoat`、`ProceduralSub`、`IslandScene` 码头船、`TRANSFORM` | 双色阶朱红帆船 ⇄ 三舷窗五环肋纺锤潜艇 |
| `参考图/3水下反相空间概念图.png` | `UnderwaterScene` | 顶部水切剖面 + 深普鲁士蓝底 + 纯白测绘等高线断崖 + 漏斗轴心 + 朱红声呐 |
| `参考图/4《风之岛》奇观与岛民立绘.png` | `IslandScene` | 2.5D 去底纸片剧场、石阶村落与竖向风势表现 |
| `参考图/5离岛波纹成诗排版图.png` | `ComposingScene` | 高空俯视钴蓝漩涡 + 双 S 白浪丝带 + 弯曲宋体诗 + 朱红手绘印章 |
| `参考图/基本参考图.jpg` | 仅内部笔触参考 | 含第三方水印，**严禁进入项目包体、纹理或任何展示物料** |

### 2. 技术参考吸收与 4-Pass 渲染管线架构

| 外部参考 | 采纳策略 | 在本项目中的具体落点 |
| :--- | :--- | :--- |
| **Maxime Heckel — On Crafting Painterly Shaders** | **全量 4-Pass GPU 管线采纳** | ① **Pass 1（Structure Tensor）**：对 Beauty 帧做 3×3 Sobel 梯度提取 `E, G, F` 并做高斯平滑；<br>② **Pass 2（8-Sector Polynomial Anisotropic Kuwahara）**：基于特征向量主方向与各向异性比率 `A` 做 8 扇区多项式加权均值/方差融合（含平坦区域 `max(sigma2, 1e-4)` 防 NaN 保护），形成沿波峰与崖脊拉伸的油画/水粉笔触。 |
| **Maxime Heckel — Moebius-Style Post-Processing** | **全量合成采纳** | **Pass 3（Moebius Composite）**：① 10fps 离散微颤轮廓偏移（`reducedMotion` 下静止）；② Depth + Normal 双重 Sobel 硬边轮廓线（透明辅助体标记 `userData.skipNormalPass` 避免矩形伪影）；③ 基于亮度与法线受光的 **3 阶斜向/交叉排线（Cross-Hatching）**，且对纯白天空背景自动屏蔽避免噪点。 |
| **Evan Wallace (`madebyevan.com/shaders/grid/`) + `linad3d/contourlines` + `kaolti/monolith-terrain`** | **直接采纳** | 使用屏幕空间偏导数 `fwidth(coord)` 绘制粗细恒定的测绘等高线；采用 USGS 测深双层级：**每 5 级主等高线（`#FFFFFF`）+ 次级等高线（`#8BC9F0`）**。 |
| **Godot `Surface Contour Lines`** | **直接采纳** | 加入基于 `fwidth` 的抗摩尔纹衰减门控（`smoothstep(0.65, 0.25, fwidth(coord))`），避免远处海底线条糊成白色噪点。 |
| **Motion.dev — Three.js Fractal Topography** | **有序抖动融合** | 用 4×4 Bayer 有序抖动在 `#082F6E` 与 `#041B47` 之间实现水下深度雾和丁达尔光束版画网点过渡。 |
| **`The Sea We Breathe` + `threejsdemos` Underwater + `Deep Abyss` + R3F Waterline Demo** | **定格化与物理化转译** | ① 深渊指数深度雾与左上角斜向光柱；② **严格水平飘动的白色海洋雪微粒（Marine Snow）**；③ **90° 横向弯折的白色丝带海草**；④ 波动的双色海切水线过渡。 |

### 3. 冻结保护红线（Sprint 3B 严禁破坏）
以下两套已验证成立的核心视觉资产列入**冻结清单**，只允许极克制的 Token 清理（见第二节）与容器等比适配，**严禁改写构图、色彩层次、Shader 算法或 SVG 曲线排版**：
1. **成诗页（`ComposingScene` + `OceanPrintShader` `uComposingMode` + `WakePoemOverlay`）**
   - 保留高空俯视相机角度、钴蓝漩涡与双 S 纯白泡沫尾波、右上角小帆船位置、群青 `<textPath>` 字体排版与手绘毛边朱红印章视觉。
2. **海图页（`ChartScene`）**
   - 保留纯白纸面经纬虚线网格、左下母港海岸线、右上罗盘花、朱红虚线航路、手绘朱圈动画及诗页卡片偏移阴影构图。

---

## 二、Moebius 水粉色彩纪律与材质规范

### 1. 主导色彩系统（允许 Kuwahara 笔触混合与水粉阶调过渡）

| 角色 | 基准 Hex | Painterly / Moebius 扩展应用 |
| :--- | :--- | :--- |
| `paper` / Sky | `#FFFFFF` / `#FBF9F5` | 顶部天空留白、白浪泡沫、主等高线、纸面底色 |
| `mist` / Rim | `#8BC9F0` | 远景海面、风墙气柱、水下次级等高线、UI 偏移阴影 |
| `cobalt` / Swell | `#1078D8` | 海面与山岩中景主基调、UI 单线边框 |
| `ultramarine` / Deep | `#093C96` | 波纹暗沟、船体投射长影、正文字色 |
| `abyss` / AbyssLight | `#041B47` / `#082F6E` | 水下深渊背景、断崖暗面与斜向顶光光束 |
| `vermilion` / Gouache | `#F43E28` / `#E32414` / `#8A140E` | 主角帆船/潜艇三阶水粉朱红（亮部高光/本色/暗部浓红）+ 印章、航标、声呐 |

### 2. UI 清理与渲染质量门禁
- **清退旧脏色**：清除 `ChartScene` 中诗句底框的 `#F7FBFE`（改用 `#FFFFFF` 配 `1px solid #8BC9F0` 浅边框）。
- **干净的 UI 蒙层**：暂停与弹窗遮罩使用 `rgba(255, 255, 255, 0.92)` 配 `#8BC9F0` 边框，杜绝发灰发暗遮罩。
- **可控的色彩管理**：`PainterlyMoebiusComposer` 中间 FBO 使用线性输出，仅在最终合成 Pass 末尾执行 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`，保证水面、潜艇与水下线描色准一致且无暗角偏灰。
- **朱红焦点聚焦**：除主角船体/潜艇外，海面暗沟点缀与航标仍保持朱红作为视觉焦点（`< 5%` 视野占比）。

### 3. 表面质感语法（防“塑料感”）
- **10fps 定格抖动（Boiling Lines）**：Shader 噪声采样域统一按 `floor(uTime * 10.0) / 10.0` 离散步进；开启 `reducedMotion` 时固定为 `0.0`。
- **世界坐标采样**：海面波纹、点彩与水下等高线均绑定世界坐标，不随相机滑动产生屏幕贴纸感。
- **纸纹叠加**：舞台最顶层保留 4% 暖白水彩纸纹（Multiply）；`?audit=1` 模式下自动关闭以便像素色差审计。

### 4. UI 组件与等比响应式规范
- **容器标尺**：为 `#poedyssey-stage` 启用 `container-type: inline-size`（参考宽度 `1600px` 对应 `100cqw`，即 `1cqw = 16px @1600×900`）。
- **等比字号与卡片宽度**：所有浮层卡片宽度、内边距与字号改用 `clamp(..., Xcqw, ...)`，保证在 `960×540` 至 `2560×1440` 任意 16:9 视口下比例恒定，不遮挡海图坐标或岛屿角色：
  - 对话/公函主卡片：`width: clamp(360px, 46cqw, 820px)`，正文 `font-size: clamp(13px, 1.05cqw, 20px)`
  - 诗集归档卡：`width: clamp(280px, 26cqw, 460px)`
  - 提示条与进度胶囊：`font-size: clamp(11px, 0.85cqw, 16px)`
- **版画风交互控件**：移除 `PauseModal` 中浏览器原生 `<input type="checkbox" />`，替换为 **18×18 版画方印开关**（未选中：`#FFFFFF` 底 + `1.5px solid #1078D8` 框；选中：`#E32414` 实心朱红印块 + 内部 `#FFFFFF` 十字/印记，保持 `role="switch"` 与 `aria-checked` 无障碍语义）。

---

## 三、跨场景介质衔接规范（2.5D Print Continuity Bridge）

为消除“3D 海面 → 2D 纸片岛 → 3D 水下”之间的介质跳变感，全作采用统一的**版画分镜转场语言**：

1. **`SAILING → CROSSING → ISLAND`（穿界入岛）**
   - 船只触发边界后进行 4s 托举动画；最后 `0.45s` 由两侧向上流动的 `#FFFFFF` + `#8BC9F0` 垂直风幕拉升覆盖画面，随后淡出为登岛页的亮白天空与垂直风丝，形成“冲破风墙落入风眼”的视觉连贯。
2. **`ISLAND → TRANSFORM → UNDERWATER`（收帆变形分镜，基于 `参考图/2` 去底切图）**
   - 放弃目前静态蓝黑文字遮罩，改为 **1.2s 三拍版画定格转场**（使用经边缘泛洪去底切出的 `boat_ref2.png` 与 `sub_ref2.png`）：
     - **第 1 拍（0.0–0.4s）**：纯白底中央出现 `boat_ref2.png`，水波涟漪扩开，帆船向内缩拢收帆；
     - **第 2 拍（0.4–0.8s）**：切换并渐显 `sub_ref2.png`（5 道白色环肋与 3 枚 `#8BC9F0` 圆形舷窗），周围泛起钴蓝同心涟漪；
     - **第 3 拍（0.8–1.2s）**：画面自上而下切过一条 `#FFFFFF` / `#1078D8` 波浪海面线，背景翻转为 `#041B47` 深普鲁士蓝，潜艇横推进入水下空间。
3. **`UNDERWATER → SURFACING → COMPOSING`（破浪成诗）**
   - 潜艇从左侧出口驶出风墙边界后，白色泡沫与上涌涟漪铺满画面（`0.65s`），直接切入已冻结保护的 `ComposingScene` 俯视白浪丝带。

---

## 四、三大短板页面改造图纸（Sprint 3B 执行依据）

### 4.1 水下蓝图页（`UnderwaterScene` + `UnderwaterInvertShader` + `ProceduralSub` — 对照 Ref 3）

| 现有缺陷 | Sprint 3B 改造规格 |
| :--- | :--- |
| 地形为 3 个平直 `boxGeometry` + 单圆锥，表面呈正交方格“瓷砖感”，且倒悬山体此前易探出水面 | ① 用程序化**多段起伏岩石断崖与海床网格**（细分顶点位移的左侧阶梯岩肩、起伏海床沟壑、右侧带斜向凹槽的陡峭悬崖，沉船斜卡在崖壁凹槽上）彻底取代 3 个长方体；<br>② 倒悬岛底山体改用**带岩脊噪点凹凸的细分倒锥体**，Z 向压扁且顶缘严格锚定在 `y <= 5.95`，确保永不穿出海面剖面线。 |
| 纹理呈僵硬正交网格、远景易发糊 | ① 采用 Evan Wallace `fwidth` 屏幕空间等高线核心公式（`abs(fract(c - 0.5) - 0.5) / max(fwidth(c), 1e-4)`），沿世界坐标 `vWorldPos.y + 噪点微扰` 生成粗细恒定的测绘等高线；<br>② 按 USGS 测深层级区分：**每 5 级一道 `#FFFFFF` 主等高线** + 其余 `#8BC9F0` 次级等高线；<br>③ 叠加 Godot 抗摩尔纹距离门控（`smoothstep(0.65, 0.25, fwidth(c))`），远景自动平滑隐去；背光坡面叠加 Moebius 斜向排线阴影。 |
| 空间纵深、光影与生命力不足 | ① 左上角水体背景加入 3–4 束斜向 `#082F6E` 丁达尔光束（Bayer 有序抖动边缘，不混灰）；<br>② 顶部海面切面改为**正弦波动的双色浪脊轮廓线**（`#FFFFFF` 上沿 + `#1078D8` 水膜）；<br>③ 补入**严格水平飘动的白色海洋雪微粒（Marine Snow）**、海床岩石上**90° 水平横吹的白色丝带海草（Kelp）**，以及 6–7 丛不同高度的树枝状白色珊瑚剪影。 |
| 潜艇环肋与舷窗位置微调 | 调整 `ProceduralSub.tsx` 5 道白色环肋的 X 坐标为 `[-1.25, -0.78, 0.78, 1.32, 1.72]`，把 3 枚舷窗 `[-0.38, 0.04, 0.46]` 完整包夹在中段环肋之间，消除环肋压过舷窗玻璃的穿插；船尾加装十字螺旋桨鳍片。 |

### 4.2 登岛 2.5D 纸片剧场（`IslandScene` — 对照 Ref 4 & Ref 2）

| 现有缺陷 | Sprint 3B 改造规格 |
| :--- | :--- |
| 码头红船为 5 条简笔路径，与 Ref 4 人物立绘精雕质感割裂 | **切图直出复用**：在 `scripts/slice-sprites.mjs` 中增加对 `参考图/2主角双形态对照图.png` 的边缘 BFS 泛洪去底切图，导出 `boat_ref2.png`（带船周蓝白水波）与 `sub_ref2.png` 至 `public/assets/wind_island/sprites/`。登岛页左侧码头直接使用 `boat_ref2.png`，与 Ref 4 人物建筑立绘达到 100% 统一的版画笔触精度。 |
| 地面为单调梯形白块 + 两条直线 | 重建前中后景三层海岸石阶舞台：远景为错落流动的 `#8BC9F0` 垂直上升风柱（柔和 SVG 动画，遵循 `reducedMotion`）；中景海面条带叠加流动 `#FFFFFF` 浪纹；前景石阶岸台边缘增加 `#1078D8` 与 `#093C96` 版画凿刻阴影笔触与阶梯层次，使 6 个 Ref 4 精灵自然“站进”石阶村落而非悬浮贴图。 |

### 4.3 封面与航行远景岛礁（`TitleScene` & `SailingScene` — Painterly + Moebius 版）

| 现有缺陷 | Sprint 3B 改造规格 |
| :--- | :--- |
| `TitleScene` 下半部为静态简笔 SVG 海浪，首屏冲击力不足；`OceanPrintShader` 无实体波浪起伏 | ① 保留封面顶部 42% 纯白留白与现有群青/朱红排版结构；下半部 58% 替换为**实时 `OceanPrintShader`（顶点波浪置换）+ 轻摇的 `ProceduralBoat` + `<PainterlyMoebiusComposer mode="surface" />`**；<br>② 在 `OceanPrintShader.ts` 非成诗模式（`uComposingMode < 0.5`）中加入多层叠加波浪顶点置换与解析波面法线 `vWaveNormal`，供 Pass 0b 法线与 Pass 1–2 Kuwahara 沿浪峰延伸笔触。 |
| `SailingScene` 风墙内远景风之岛仅为 3 个光滑几何棱锥，浮标为单调八面体 | 将风墙内的岛体升级为**程序化置换多峰海岸岩礁群**（受 Kuwahara + Moebius 法线描边与斜向排线影响呈现真实手绘山脊）；将浮动朱红八面体替换为船首正前方水面上一枚与水波同平面的**同心朱红航标环**（`skipNormalPass: true`）。 |

---

## 五、Sprint 3B 验收标准与风险护栏

### 1. 量化验收门槛
1. **冻结合规**：对比 Sprint 2 结束时截图，`ChartScene` 与 `ComposingScene` 的视觉结构、配色、尾波文字位置保持完整，且 `ComposingScene` 在轻量化 Painterly + Moebius 合成下尾波与诗句依然清晰可读。
2. **渲染与着色器稳定性（0 报错）**：`Title`、`Sailing`、`Island`、`Underwater`、`Composing` 全五幕在 `1280×720` 下浏览控制台 0 WebGL/Shader/Runtime 错误，无 NaN 噪点、无黑屏、无透明辅助体矩形描边伪影。
3. **性能与体积**：`npx tsc --noEmit` 与 `npm run build` 0 错误；`dist` 总体积 `<= 8 MB`；多场景连续切换销毁所有 `WebGLRenderTarget` 与临时材质，无上下文泄漏。
4. **响应式比例**：在 `960×540` 与 `1920×1080` 视口下，对话卡片、海图诗页与暂停设置弹窗均保持比例协调、无文字溢框或裁切。

### 2. 风险控制
- **Structure Tensor 负数钳位风险**：WebGL `UnsignedByteType` 默认截断负数分量 `F = dot(Ix, Iy)`，渲染目标优先检测 `HalfFloatType` 支持或对 `F` 执行 `(F * 0.5 + 0.5)` 偏置编码与解码，确保笔触方向场全象限连续。
- **Kuwahara 零方差 NaN 风险**：纯白天空或纯色平面的扇区方差接近 `0` 时 `pow(sigma2, -q)` 会产生 `NaN`；对 `sigma2` 强制下界 `max(sigma2, 1e-4)` 并在背景天区自动跳过排线与重度涂抹。
- 严格禁止在 Sprint 3B 顺带修改第 2–4 章架构或新增玩法机制，确保单章体验先达到可发布品质。
