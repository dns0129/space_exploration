// Both exporters put the same field guide alongside the game, never in its JS.
export const offlineGuideName = "中文打开说明.txt";

export function offlineGuide(edition) {
  if (edition !== "standalone" && edition !== "directory")
    throw new Error("Unknown offline edition");
  const standalone = edition === "standalone";
  const serverStart = `1. 安装 Node.js 24 LTS。完整解压后即可离线运行，无需安装 npm 依赖。
2. Windows 双击“启动航行.bat”。macOS 或 Linux 在解压目录执行 bash 启动航行.sh
   也可在解压目录执行 node server/server.mjs --${edition}
3. 保持启动窗口打开，在浏览器访问 http://127.0.0.1:3000/`;
  const serverSave = "服务端存档在 data/ 目录，浏览器保留本机副本。请保留该目录和浏览器的会话 Cookie，下次启动后用同一浏览器和地址访问。";
  const start = standalone
    ? "解压后把 voyager-warp.html 拖入 Chrome 或 Edge 即可离线游玩。直接打开无需安装 Node.js。"
    : `${serverStart}
请从上面的地址进入游戏。直接双击 game/index.html 无法加载完整资源。`;
  const storage = standalone
    ? `直接打开 HTML 时，存档保存在当前浏览器。请保留浏览器数据，用同一浏览器从原路径打开文件。

可选的本机存档服务
通过本机服务进入的存档与直接打开 HTML 的存档彼此独立。
${serverStart}
${serverSave}`
    : serverSave;

  return `远航 VOYAGER · ${standalone ? "单文件版" : "资源目录版"}

启动游戏
${start}
浏览器需支持 WebGL 2 并启用图形加速。游戏无需账号。按 H 或点顶部的问号打开“操作指南”。

第一次在暗渊着陆
1. 打开“星图”，切换到“暗渊”，选一颗行星。手机上可点“资料”查看行星参数。点“降落探索”，飞船会直接停在推荐地点。
   米勒星 · 走过浅海潮坪，回头看涟漪穿过吸积盘的倒影。
   曼恩星 · 沿冰川峡谷探索雪坡，试试低重力下的跳跃。
   埃德蒙斯星 · 穿过红岩盆地，在沙地上留下脚印。
2. 停稳后按 E 或点“离开飞船”。用 WASD 行走，按住 Shift 奔跑，空格跳跃，拖动画面转向，C 切换第一或第三人称。触屏可用屏幕按钮。
3. 沿飞船标记走回停泊点 12 米内。双脚落地、标记变绿时，按 E 或点“返回飞船”。如果已暂停，先点“继续探索”。
4. 返舱后松开移动键，按 L 或点“起飞”。飞船自动爬升至离地 2 公里，再交回手动驾驶。
   切到外部视角，观察起飞时翻起的水波、雪粉和细砂。高清与超清档还能看到喷流扬起的水雾、飞雪和砂尘。

从太空驾驶到地表
进入“自由航行”，选择目的地，按 J 跃迁。跃迁结束、引擎冷却后，靠近选中的固体行星或卫星，按 L 自动着陆。下降或起飞时再按 L 可中止辅助。
W 前进，S 减速或倒车，A/D 平移，R/F 升降，Q/E 翻滚。用鼠标或方向键转向，按住 Shift 加速，空格刹车，C 切换座舱与外部视角。
引擎滑条设置目标航速。太空中有五档，范围 1–150,000 km/s。距离固体地表 10 公里以内时自动切换到 1–1,000 m/s 的低空引擎，升出低空后恢复原太空航速。两个预设分别保存。
想自选落点，可在星图点“近距离观测”，选“放置飞船”或“放置人物”，再点地表。按 Esc 取消选点。

驾驶星舰 TERRA
在太阳系选择“星舰”，按 J 跃迁。引擎冷却后，在舰体边缘 1,800 公里内按 L 登舰。沿引导线走到前窗驾驶台 3 米内，双脚落地后按 E 接管，按 X 离开驾驶座。
驾驶 TERRA 接近可着陆行星时，按 L 即可转乘 VOYAGER 下降。转乘成功后，TERRA 返回地球停泊区。

保存与继续探索
在驾驶控制面板点“保存航行”，等显示保存成功再退出。下次进入“自由航行”后点“恢复存档”。
已有存档时，另选行星出发会暂停自动保存。恢复旧档，或点“保存航行”用当前进度覆盖旧档，才会重新开启自动保存。读档失败时请重新进入航行再试。
${storage}

画质与摄影
点齿轮打开“画质设置”，选“超清”可提高纹理细节。暗渊三颗行星的纹理最高支持 8K，实际精度受设备限制。小屏可点“更多选项”翻页。画面卡顿时可开启“自动平衡画质”或改用“标准”。
按 P 或点相机进入摄影模式。按 Enter 保存 PNG，按 Esc 或双击画面退出。手机可用系统截图。

关于这片星空
游戏有六处航区、59 个目的地，其中 43 个可探索地表。黑洞、恒星和巨行星无法着陆。
暗渊和回声裂隙是虚构航区。黑洞光弧与系外行星地貌采用美术模拟。天体位置为静态轨道示意，航行采用简化物理模型。
素材来源与许可见 ASSETS.md 和 THIRD_PARTY_NOTICES.md。
https://github.com/dns0129/space_exploration
`;
}
