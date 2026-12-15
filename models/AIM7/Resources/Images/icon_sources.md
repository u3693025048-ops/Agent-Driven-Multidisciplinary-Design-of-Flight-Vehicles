# AIM7 图标素材来源

图标均为网络检索到的实拍/产品照片，未手绘。统一裁剪为 640×520（与 `Bitmap` extent 160×130 同比，无拉伸），
原始尺寸见下表。原手绘图已备份至 `_handdrawn_backup/`。

| 图标文件 | 使用模块 | 图片内容 | 来源页面 |
| --- | --- | --- | --- |
| vehicle.png | Mission, SixDOF, Groups.Plant | AIM-7 "麻雀" 空空导弹实体展示（含四片尾翼与舵面） | https://mungfali.com/explore/Aim-7-Missile-Diagram |
| target.png | Sources.FixedTarget | BQM-74E 靶机（橙色，置于舰面发射架上） | https://www.gettyimages.ae/photos/oliver-hazard-perry-class-frigate |
| guidance.png | Guidance.PN / Pursuit, Groups.GuidanceLoop | 机头雷达天线阵面（制导/导引头类比） | https://www.rtx.com/raytheon/news/2020/02/20/raytheon-air-dominance |
| autopilot.png | Autopilot.TwoLoop / RateOnly, Groups.ControlLoop | 弹载/机载飞控计算机（Flight Control Computer） | https://www.silver-atena.com/product-references/aerospace/flight-control/flight-control-computer-fcc |
| servo.png | Actuator.Servo | 电动舵机（导弹舵面伺服作动器，扭矩 30 N·m 型） | http://bitservo.cn/page4 |
| aero.png | Aerodynamics.TableAero | NASA 风洞中的全机气动模型（气动特性试验） | https://www.nasa.gov/nasa-impacts/ |
| thrust.png | Propulsion.BoostSustain | NASA 固火箭发动机地面试车（推力/工作时间试验） | https://www.mcspartners.ning.com/profiles/blogs/shuttle-engine-and-test-stand-pictures |
| flex.png | Structure.FlexMode | DLR 机翼颤振/结构振动试验（翼面传感器阵列，一阶弯曲） | https://www.aopa.org/news-and-media/all-news/2018/october/17/flutter-analysis-a-first |
| frames.png | Frames.BodyCmd / Accel | NED 坐标系、机体坐标系、传感器坐标系示意图 | https://kr.mathworks.com/help/releases/R2023b/fusion/ug/simulate-radar-detections.html |

## 使用提示（发表/公开场合）

- NASA 图（aero、thrust）与美军/厂商公开照片一般属公有领域或可公开引用，注明出处即可。
- Silver Atena（autopilot）、Raytheon（guidance）、Getty（target）、MathWorks（frames）、
  北京理工伺服（servo）为厂商或图库素材，用于模型图标无碍；若这些图标要进入 SCI 论文正文配图，
  建议换成 Wikimedia Commons 的 CC 授权图片，或改为在论文中自绘示意图。
- 若想换图，只需把同名 PNG 覆盖到本目录，无需改 `.mo` 文件。
