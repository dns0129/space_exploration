import { GRAPHICS_EVENT, graphicsPreset, readGraphics, writeGraphics } from './graphics-settings';
import type { GraphicsSettings } from './graphics-settings';
import './graphics-controls.css';

export class GraphicsControls {
  private readonly dialog = document.createElement('dialog');
  private readonly statusObserver = new MutationObserver(() => this.showCapabilities());
  private readonly options: HTMLElement;
  private readonly more: HTMLButtonElement;
  private readonly layout = new ResizeObserver(() => this.updatePager());
  private settings = readGraphics();
  constructor(retryTextures?: () => void) {
    this.dialog.id = 'graphics-dialog';
    this.dialog.setAttribute('aria-labelledby', 'graphics-title');
    const select = (key: string, title: string, options: [string,string][]) =>
      `<label class="graphics-field" for="graphics-${key}"><span>${title}</span><select id="graphics-${key}" data-graphics="${key}">${options.map(([value,label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>`;
    const level = [['low','低'],['medium','中'],['high','高']] as [string,string][];
    this.dialog.innerHTML = `<div class="graphics-heading">
      <div><span class="eyebrow">DISPLAY & GRAPHICS</span><h2 id="graphics-title">画质设置</h2><p>调整即时生效，并自动保存到本机。</p></div>
      <div id="graphics-readout" role="group" aria-label="当前渲染" hidden>
        <span><small>实际绘制尺寸</small><strong id="graphics-size"></strong></span>
        <span title="场景贴图缓存的估算用量和预算，不含浏览器及其他显存占用"><small>场景贴图 · 估算 / 预算</small><strong id="graphics-memory"></strong></span>
      </div>
      <form method="dialog"><button class="graphics-close" aria-label="关闭画质设置">×</button></form></div>
      <div id="graphics-options" class="graphics-grid" role="group" aria-label="画质选项">
      ${select('preset','画质预设',[['standard','标准 · 节省资源'],['high','高清 · 均衡'],['ultra','超清 · 优先细节'],['custom','自定义']])}
      <label class="graphics-field graphics-check"><span>自动平衡画质</span><input id="graphics-adaptive" data-graphics="adaptive" type="checkbox"><small>卡顿时降低特效与分辨率，暂停静止或保存照片时恢复所选画质。</small></label>
      ${select('maxFps','最大帧率',[['30','30 FPS'],['60','60 FPS'],['90','90 FPS'],['120','120 FPS'],['144','144 FPS'],['240','240 FPS'],['0','跟随屏幕刷新率']])}
      <label class="graphics-field" for="graphics-renderScale"><span>渲染比例 <output id="graphics-scale-value">100%</output></span><input id="graphics-renderScale" data-graphics="renderScale" type="range" min="50" max="150" step="5"><small id="graphics-scale-note"></small></label>
      ${select('textures','纹理质量',[['low','低 · 最高 2K'],['medium','中 · 最高 4K'],['high','高 · 最高 8K'],['ultra','超清 · 8K / 地球 16K 分块']])}
      ${select('anisotropy','各向异性过滤',[['1','关闭'],['4','4×'],['8','8×'],['16','16×']])}
      ${select('shadows','阴影质量',[['off','关闭'],...level])}
      ${select('reflections','反光效果',[['off','关闭'],...level])}
      ${select('atmosphere','大气质量',level)}
      ${select('clouds','云层质量',level)}
      ${select('antialias','抗锯齿',[['0','关闭'],['2','MSAA 2×'],['4','MSAA 4×'],['8','MSAA 8×']])}
      <label class="graphics-field graphics-check"><span>辉光效果</span><input id="graphics-bloom" data-graphics="bloom" type="checkbox"><small>恒星、推进器与灯光的柔和高光。</small></label>
      <label class="graphics-field"><span>垂直同步</span><select aria-label="垂直同步" disabled><option>浏览器自动同步</option></select><small>由浏览器控制，可单独设置帧率上限。</small></label>
      </div>
      <div class="graphics-status">
        <p id="graphics-capabilities" class="graphics-capabilities" role="status"></p>
        <button type="button" id="graphics-retry" hidden>重试加载贴图</button>
      </div>
      <div class="graphics-actions">
        <button type="button" id="graphics-reset">恢复推荐设置</button>
        <button type="button" id="graphics-more" aria-controls="graphics-options" hidden>
          <span>更多选项</span><svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <form method="dialog"><button>完成</button></form>
      </div>`;
    document.querySelector('.observatory')!.append(this.dialog);
    this.options = this.dialog.querySelector('#graphics-options')!;
    this.more = this.dialog.querySelector('#graphics-more')!;
    this.more.addEventListener('click', () => this.turnPage());
    this.options.addEventListener('scroll', () => this.updatePager(), { passive: true });
    this.dialog.addEventListener('close', () => {
      this.statusObserver.disconnect();
      this.layout.disconnect();
    });
    this.dialog.querySelector('#graphics-retry')!.addEventListener('click', () => retryTextures?.());
    document.querySelectorAll('[data-open-graphics]').forEach(button => button.addEventListener('click', () => this.open()));
    this.dialog.addEventListener('input', event => {
      const input = event.target as HTMLInputElement | HTMLSelectElement, key = input.dataset.graphics;
      if (!key) return;
      if (key === 'preset') {
        this.settings = writeGraphics(input.value === 'custom'
          ? { ...this.settings, preset: 'custom' } : graphicsPreset(input.value as GraphicsSettings['baseQuality']));
      } else {
        const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked
          : ['antialias','maxFps','anisotropy'].includes(key) ? Number(input.value)
          : key === 'renderScale' ? Number(input.value) / 100 : input.value;
        this.settings = writeGraphics({ ...this.settings, [key]: value, preset: 'custom' });
      }
      this.sync();
    });
    this.dialog.querySelector('#graphics-reset')!.addEventListener('click', () => writeGraphics(graphicsPreset('high')));
    window.addEventListener(GRAPHICS_EVENT, event => { this.settings = (event as CustomEvent<GraphicsSettings>).detail; this.sync(); });
    this.dialog.addEventListener('click', event => { if (event.target === this.dialog) {
      const bounds = this.dialog.getBoundingClientRect();
      const pointer = event as MouseEvent;
      if (pointer.clientX < bounds.left || pointer.clientX > bounds.right || pointer.clientY < bounds.top || pointer.clientY > bounds.bottom) this.dialog.close();
    } });
    this.sync();
  }
  private open() {
    if (!!document.querySelector('.observatory.photo-mode')) return;
    this.settings = readGraphics(); this.dialog.showModal(); this.sync();
    this.layout.observe(this.options);
    this.layout.observe(this.dialog.querySelector('#graphics-scale-note')!);
    const canvas = document.querySelector('#canvas-host canvas');
    if (canvas) this.statusObserver.observe(canvas, { attributeFilter: [
      'data-edge-filter', 'data-earth-fallback', 'data-earth-upgrade', 'data-earth-maps',
      'data-texture-loading', 'data-texture-error',
      'width', 'height', 'data-texture-memory-mi-b', 'data-texture-budget-mi-b',
    ] });
    window.dispatchEvent(new Event('voyager-graphics-open'));
  }
  private updatePager() {
    if (!this.dialog.open) return;
    const { scrollTop, scrollHeight, clientHeight } = this.options;
    const limit = scrollHeight - clientHeight;
    const hidden = limit <= 1;
    if (this.more.hidden !== hidden) this.more.hidden = hidden;
    const atEnd = !hidden && scrollTop >= limit - 1;
    if (this.more.classList.contains('at-end') !== atEnd) {
      this.more.classList.toggle('at-end', atEnd);
      this.more.querySelector('span')!.textContent = atEnd ? '回到顶部' : '更多选项';
    }
  }
  private turnPage() {
    const grid = this.options;
    const bounds = grid.getBoundingClientRect();
    // Keep the next setting's label and control together in either column.
    const next = [...grid.children].find(field => field.getBoundingClientRect().bottom > bounds.bottom + 1);
    if (!next) grid.scrollTop = 0;
    else {
      const shift = next.getBoundingClientRect().top - bounds.top - 4;
      // In a short landscape viewport a single row can exceed the window.
      grid.scrollTop += shift > 1 ? shift : Math.max(1, grid.clientHeight - 20);
    }
    this.updatePager();
  }
  private sync() {
    for (const control of this.dialog.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-graphics]')) {
      const key = control.dataset.graphics as keyof GraphicsSettings;
      if (control instanceof HTMLInputElement && control.type === 'checkbox') control.checked = Boolean(this.settings[key]);
      else control.value = String(key === 'renderScale' ? this.settings.renderScale * 100 : this.settings[key]);
    }
    this.dialog.querySelector('#graphics-scale-value')!.textContent = `${Math.round(this.settings.renderScale * 100)}%`;
    for (const control of document.querySelectorAll<HTMLSelectElement>('#quality,#flight-quality')) control.value = this.settings.baseQuality;
    this.showCapabilities();
  }
  private showCapabilities() {
    if (!this.dialog.open) return;
    const canvas = document.querySelector<HTMLCanvasElement>('#canvas-host canvas');
    const notes = [];
    const data = canvas?.dataset;
    const scaleNote = this.dialog.querySelector('#graphics-scale-note')!;
    const hint = this.settings.adaptive && data?.softwareRenderer === 'true'
      ? '调到 100% 以上可提高自动降档后的清晰度。' : '只改变 3D 画面，界面文字保持清晰。';
    if (scaleNote.textContent !== hint) scaleNote.textContent = hint;
    const readout = this.dialog.querySelector<HTMLElement>('#graphics-readout')!;
    const hidden = !canvas || !canvas.width || !canvas.height;
    if (readout.hidden !== hidden) readout.hidden = hidden;
    if (!readout.hidden && canvas) {
      const size = readout.querySelector('#graphics-size')!;
      const memory = readout.querySelector('#graphics-memory')!;
      const dimensions = `${canvas.width} × ${canvas.height}`;
      const usage = data?.textureMemoryMiB && data.textureBudgetMiB
        ? `${data.textureMemoryMiB} / ${data.textureBudgetMiB} MiB` : '统计中';
      if (size.textContent !== dimensions) size.textContent = dimensions;
      if (memory.textContent !== usage) memory.textContent = usage;
    }
    const busy = data?.textureLoading === 'true' || data?.earthUpgrade === 'loading';
    const failed = data?.textureError === 'true';
    const fallback = data?.earthFallback === 'true' && data.earthMaps !== '8k';
    const upgradeFailed = data?.earthUpgrade === 'failed';
    if (data?.textureLoading === 'true') notes.push('正在切换贴图。');
    else if (data?.earthUpgrade === 'loading') notes.push('正在载入地球 8K 贴图。');
    else if (failed) notes.push('部分贴图加载失败，已保留可用画面。');
    else if (fallback) notes.push('地球高清贴图未能完整加载，当前使用 2K 备用贴图。');
    else if (upgradeFailed) notes.push('地球 8K 贴图加载失败，已保留当前底图。');
    const retry = this.dialog.querySelector<HTMLButtonElement>('#graphics-retry')!;
    const hideRetry = busy || !(failed || fallback || upgradeFailed);
    if (retry.hidden !== hideRetry) retry.hidden = hideRetry;
    if (canvas?.dataset.softwareRenderer === 'true')
      notes.push('软件渲染不支持 MSAA。超清档使用边缘平滑，最低特效档会关闭。');
    else if (canvas?.dataset.edgeFilter === 'true')
      notes.push('当前抗锯齿档位不可用，已启用边缘平滑。');
    if (window.matchMedia('(pointer: coarse)').matches || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4)
      notes.push('本设备贴图上限为 4K，已停用地球 16K 分块。');
    if (!notes.length) notes.push('设置按显卡支持的上限执行，纹理切换可能需要短暂加载。');
    const status = this.dialog.querySelector('#graphics-capabilities')!;
    const message = notes.join(' ');
    if (status.textContent !== message) status.textContent = message;
  }
}
