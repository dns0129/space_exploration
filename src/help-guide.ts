type GuideTopic = "observe" | "flight" | "walk";

export function helpGuide(closeIcon: string) {
  return `
    <dialog id="help-dialog" aria-labelledby="guide-title">
      <div class="guide-heading">
        <span class="eyebrow">VOYAGER &nbsp; / &nbsp; FIELD GUIDE</span>
        <h2 id="guide-title">操作指南</h2>
        <form method="dialog"><button class="icon-button dialog-close" aria-label="关闭操作指南">${closeIcon}</button></form>
      </div>
      <div class="guide-chapters">
        <p class="guide-route"><strong>暗渊着陆</strong>在星图中打开暗渊，选择米勒星、曼恩星或埃德蒙斯星，点击“降落探索”。飞船停稳后按 <kbd>E</kbd> 离舱。</p>
        <details name="guide" data-guide="observe">
          <summary>星图与观测</summary>
          <dl class="guide">
            <div><dt>选择天体</dt><dd>在星图中切换航区，点击行星查看轨道和卫星。在手机上选择暗渊行星，点“资料”查看半径和公转周期。</dd></div>
            <div><dt>环绕观察</dt><dd>鼠标或单指拖动，近观时也可用方向键。</dd></div>
            <div><dt>拉近与拉远</dt><dd>滚轮、双指捏合或 <kbd>+</kbd> <kbd>−</kbd></dd></div>
            <div><dt>暂停 / 复位</dt><dd><kbd>空格</kbd> 切换运动，<kbd>R</kbd> 回到全景。</dd></div>
            <div><dt>自选着陆点</dt><dd>近观时选择“放置飞船”或“放置人物”，再点击地表。按 <kbd>Esc</kbd> 取消。</dd></div>
          </dl>
        </details>
        <details name="guide" data-guide="flight">
          <summary>飞船驾驶与着陆</summary>
          <dl class="guide">
            <div><dt>远航</dt><dd>选择目的地，点击“对准目标”后前进，或按 <kbd>J</kbd> 跃迁。暂停时可点“继续并跃迁”。</dd></div>
            <div><dt>自动起降</dt><dd>接近固体天体后按 <kbd>L</kbd> 下降。停稳后按 <kbd>E</kbd> 离舱，<kbd>L</kbd> 或 <kbd>R</kbd> 起飞。自动起降时轻按空格或点“刹车”可中止。</dd></div>
            <div><dt>前进 / 减速</dt><dd><kbd>W</kbd> / <kbd>S</kbd> 停稳后继续按 S 倒车。</dd></div>
            <div><dt>平移 / 升降</dt><dd><kbd>A</kbd> <kbd>D</kbd> 平移，<kbd>R</kbd> <kbd>F</kbd> 升降。</dd></div>
            <div><dt>转向 / 翻滚</dt><dd>鼠标指向、方向键或触屏拖动。空中按 <kbd>Q</kbd> <kbd>E</kbd> 翻滚。</dd></div>
            <div><dt>推力 / 刹车</dt><dd>按住 <kbd>Shift</kbd> 加速，按住 <kbd>空格</kbd> 刹停。</dd></div>
            <div><dt>座舱 / 外景</dt><dd><kbd>C</kbd> 切换视角。“精简驾驶台”收起次要仪表。</dd></div>
          </dl>
          <p>太空引擎有五档，分界为 1、100、1,000、10,000、50,000 和 150,000 km/s，默认目标为 100 km/s。速度随推力逐渐改变，辅助驾驶使航向跟随船头。离地 10 km 内切换到 1–1,000 m/s 的低空引擎，两种航速分别保存。</p>
        </details>
        <details name="guide" data-guide="walk">
          <summary>徒步与返舱</summary>
          <dl class="guide">
            <div><dt>离舱 / 返舱</dt><dd>按 <kbd>E</kbd> 或点击“离开飞船”。沿飞船标记返回，在 12 米内双脚落地、标记变绿时，按 <kbd>E</kbd> 或点击“返回飞船”。</dd></div>
            <div><dt>移动 / 奔跑</dt><dd><kbd>W A S D</kbd> 行走，按住 <kbd>Shift</kbd> 奔跑。触屏可使用方向和奔跑按钮。</dd></div>
            <div><dt>跳跃</dt><dd>按 <kbd>空格</kbd> 或点“跳跃”。重力越低，跳得越高，滞空越久。</dd></div>
            <div><dt>观察四周</dt><dd>拖动画面或按方向键。按 <kbd>C</kbd> 切换第一、第三人称。</dd></div>
            <div><dt>再次起飞</dt><dd>飞船留在原处，返舱后按 <kbd>L</kbd> 起飞。存档会保留人物与飞船的位置。</dd></div>
            <div><dt>星舰驾驶台</dt><dd>在星舰内靠近驾驶台，进到 3 米内按 <kbd>E</kbd> 接管，按 <kbd>X</kbd> 离开驾驶座。驾驶星舰接近固体天体时，按 <kbd>L</kbd> 转乘穿梭机着陆，星舰返回地球停泊区。</dd></div>
          </dl>
        </details>
        <details name="guide">
          <summary>画质与摄影</summary>
          <dl class="guide">
            <div><dt>纹理细节</dt><dd>在“画质设置”中选超清。暗渊三颗行星最高使用 8K 纹理，地球近观支持 16K 分块，实际精度受设备限制。</dd></div>
            <div><dt>降低负载</dt><dd>开启“自动平衡画质”，或调低渲染比例、云层质量与帧率上限。</dd></div>
            <div><dt>无界面拍摄</dt><dd>点击相机或按 <kbd>P</kbd>，再按 <kbd>Enter</kbd> 保存 PNG。手机可用系统截图。</dd></div>
            <div><dt>退出摄影</dt><dd>按 <kbd>P</kbd>、<kbd>Esc</kbd> 或双击画面。</dd></div>
          </dl>
        </details>
        <details name="guide">
          <summary>航区与模拟范围</summary>
          <p>太阳、八颗行星和 26 颗主要卫星均可观测。“恒星系统”可切换半人马座 α，访问南门二 A/B、比邻星及比邻星行星，也可前往参宿四红超巨星。参宿四目前仅有恒星，使用 8K 表面艺术示意。恒星无法着陆。巴纳德星系统包含红矮星与 d、b、c、e 四颗已确认短周期行星，轨道尺度与周期参考视向速度观测。行星半径、地表、重力和轨道倾角与方位为概念示意，大气未知。各航区设置各自的星空方向与亮度。银河使用原生 8K 全景。半人马座恒星与系外行星地表为高清概念示意。</p>
          <p>回声裂隙与暗渊为虚构航区。航行距离和天体半径以公里为单位，位置采用静态轨道示意，飞行采用简化的引力、惯性和碰撞模型。恒星、黑洞、气态与冰巨行星均无法着陆。</p>
          <p>网页版在本机存档，使用后端运行时支持服务端存档。</p>
        </details>
        <details name="guide" class="credits"><summary>影像与素材来源</summary><p>16K 地球日面：NASA Blue Marble；8K 云层和城市夜景：NASA MODIS / VIIRS；8K 地形：GEBCO 08。数据镜像来自 <a href="https://github.com/simon23-12/orbital-botany/tree/c92393f8be6b94f3684399f18e55790c91a8fdb4/assets/earth" target="_blank" rel="noopener noreferrer">orbital-botany</a>，NASA 影像属公共领域，GEBCO 数据可自由使用；近观微纹理为程序化细化，非新增测绘。银河背景、水星、金星云顶、火星、天王星与月球贴图：Solar System Scope（CC BY 4.0）；木星、土星、海王星、木卫一、木卫三、土卫六、土卫七与海卫一：Askaniy Anpilogov、ItzImcool、NASA/JPL-Caltech/USGS、Björn Jónsson 等，收录于 CelestiaContent（CC BY 3.0 / 4.0）；天王星卫星：ItzImcool、Paul Schenk、Ted Stryk（CC BY-SA 4.0）；其余土星卫星、木卫二与木卫四：Paul Schenk、John van Vliet 等，收录于 CelestiaContent；太阳：Ruslan Kabatsayev、NASA/SDO HMI，收录于 Stellarium（CC BY-SA 4.0）。海王星小卫星、海卫二、半人马座恒星与比邻星行星为 cubicApocalypse、MrSpace43、AstroChara、Askaniy Anpilogov 与 Solar System Scope 的高清概念图（CC BY 4.0 / CC BY-SA 4.0 / CC BY 3.0），不是实测照片。参宿四表面为原创程序化 8K / 4K 艺术示意。巴纳德星及四颗行星使用原创原生 8K / 4K 球面概念图（CC0-1.0）；行星参数见 Basant 等（2025）与 NASA 的四行星发现公告。暗渊三颗行星使用原创 8K 球面概念图，另提供 4K 与 2K 版本。部分影像缩小到 4K 并转换格式，未拍摄半球为示意填补。完整作者、修改、来源与许可见项目 ASSETS.md。</p></details>
        <p class="guide-foot"><kbd>H</kbd> 打开指南　 <kbd>Esc</kbd> 关闭<br>航行或徒步时会暂停，关闭指南后点击“继续航行”或“继续探索”。</p>
      </div>
    </dialog>`;
}

export function showHelpGuide(dialog: HTMLDialogElement, topic: GuideTopic) {
  if (dialog.open) return;
  for (const chapter of dialog.querySelectorAll("details")) {
    chapter.open = chapter.dataset.guide === topic;
  }
  dialog.showModal();
  dialog.scrollTop = 0;
}
