# Pirate Sunset — 3D 海盗船落日海战游戏

A single-file, fully procedural 3D pirate-ship game: sail a detailed galleon across a sunset ocean, collect glowing treasure chests and sink cursed raider ships. Every asset — ship, ocean, sky, cloth, textures, HUD icons and sound effects — is generated at runtime or bundled into one standalone HTML page.

**在线试玩 Live Demo:** <https://huagechen-lab.github.io/pirate-sunset-3d/>

![Pirate Sunset](docs/screenshot.jpg)

## 玩法 Gameplay

- 海面漂浮着散发金色光柱的宝箱，驾船靠近即可拾取（共需收集 **10** 个，同时修复少量船体）。
- 三艘“诅咒掠夺者”会追击并炮击你；击沉它们会掉落额外宝箱。
- 集齐 10 个宝箱获胜；船体归零则沉没。胜负结算后点击画面或按 `R` 重开。
- 纯图标 HUD（无任何文字/数字）：船体血量、宝箱进度、小地图雷达、舵轮/帆速、炮击冷却、敌舰血条与方向指示、可收集物与敌舰的世界/屏幕外标记。

## 操作 Controls

| 按键 / 操作 | 作用 |
| --- | --- |
| `A` / `D` 或 `←` / `→` | 左右转舵 |
| `W` / `S` 或 `↑` / `↓` | 升帆加速 / 收帆减速 |
| `空格` 或鼠标单击 | 开炮（自动瞄准最近敌船并齐射对应舷侧；无目标时两舷齐射） |
| `R` | 重新开始 |
| `C` | 镜头回正 |
| 鼠标左键拖拽 / 滚轮 | 旋转视角 / 拉近拉远 |
| 右键或 `Shift` + 拖拽 | 平移镜头（靠近礁石时镜头自动升高避障） |

## 画面与特性 Features

- **全程序化海盗船**：曲面船壳、甲板、艉楼画廊与发光拱窗、三桅、11 面可变形风帆、数百根绳索/侧梯/帆脚索、艉灯与点光源、黄铜炮口、船首镀金塞壬像、舵轮、罗经柜、绞盘、小艇、木桶与货箱、船钟等。
- **船身铭牌**：左右两舷贴合船壳曲面的深色漆底鎏金大字牌 **“DeepSeek 1214”**，随船体受光与倒影。
- **海面**：Gerstner 多向涌浪 + 多尺度解析法线 + 平面实时反射 + 菲涅尔 + 次表面散射 + 太阳高光带 + 白浪/船体接触泡沫/开尔文 V 形尾迹与中心湍流尾迹。
- **天空与大气**：程序化渐变落日、暖色散射光晕、曙暮光光柱、分层积云与卷云、星空、海平线雾霾、远处礁岛与倒影、海鸥、海面薄雾。
- **战斗与反馈**：舷炮齐射、实心弹道、水花、命中/爆炸粒子、硝烟、镜头震动、受击方向提示、升级/胜利烟花、Web Audio 合成音效与海浪环境音。
- **性能**：Three.js r170 + WebGL2，ACES 色调映射、Bloom、自定义调色/暗角/胶片颗粒与 FXAA。在 Apple M5 Pro 的 2× Retina 分辨率下稳定 60 FPS，并带自适应分辨率降级。

## 开发 Development

需要 Node.js 18+。

```bash
npm install
npm run build    # 重新生成单文件 index.html
```

`index.html` 是唯一构建产物，所有 JS、着色器与资源均内嵌其中，无任何外部请求；可直接双击在浏览器打开。

主要源码：

| 文件 | 说明 |
| --- | --- |
| `src/main.js` | 渲染管线、反射、相机、输入与主循环 |
| `src/ship.js` | 玩家海盗船建模、风帆/旗帜/灯光动画 |
| `src/ocean.js` / `src/sky.js` | 海面与天空着色器 |
| `src/world.js` | 礁岛竞技场、海鸥、船首浪花、余烬粒子 |
| `src/enemy.js` | 敌船“诅咒掠夺者”模板与实例动画 |
| `src/fx.js` | 炮弹、硝烟、爆炸、水花与烟花粒子 |
| `src/game.js` | 航行、战斗、AI、宝箱、碰撞与胜负逻辑 |
| `src/hud.js` | 纯图标 HUD（Canvas 2D 矢量绘制） |
| `src/audio.js` | Web Audio 合成音效 |
| `src/utils.js` | 程序化贴图与几何工具 |

## 部署 Deployment

仓库根目录的 `index.html` 为纯静态单页，已启用 **GitHub Pages**（`main` 分支根目录）自动部署：

- 仓库：<https://github.com/huagechen-lab/pirate-sunset-3d>
- 在线地址：<https://huagechen-lab.github.io/pirate-sunset-3d/>

## 许可 License

[MIT](LICENSE) © 2026 huagechen-lab

内嵌的 three.js 适用其 MIT 许可，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
