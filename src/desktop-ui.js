export function installDesktopUi({ focusInput, resetBackend, refreshImages }) {
  const api = window.vimcanvas;
  const home = document.querySelector('#home-dialog');
  const message = document.querySelector('#desktop-message');
  const recents = document.querySelector('#recent-items');
  let state = {};
  let firstState = true;
  const show = text => { message.textContent = text; message.hidden = !text; };
  async function action(name, payload) {
    const result = await api.desktop(name, payload);
    if (!result.ok) show(result.message);
    else {
      show(name === 'diagnostics' ? '诊断报告已复制（包含本机路径）。' : '');
      if (['open-file', 'open-folder', 'new', 'open-paths'].includes(name)) home.close();
    }
    focusInput(); return result;
  }
  function receive(next) {
    state = next;
    recents.replaceChildren();
    for (const entry of state.recent || []) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'recent-item';
      button.textContent = `${entry.kind === 'folder' ? '项目' : '文件'} · ${entry.path}`;
      button.title = entry.path;
      button.addEventListener('click', () => action('open-paths', [entry.path]));
      recents.append(button);
    }
    document.querySelector('#backend-summary').textContent =
      `${state.connected ? '已连接' : '未连接'} · ${state.profile === 'user' ? '宿主机配置' : '隔离配置'} · ${state.version}`;
    if (firstState && state.connected) {
      firstState = false;
      if (!api.testMode && !state.recent?.length) home.showModal();
    }
  }
  document.querySelector('#home-button').addEventListener('click', () => {
    api.desktop('state').then(result => { if (result.ok) receive(result.value); });
    home.showModal();
  });
  document.querySelector('#home-close').addEventListener('click', () => home.close());
  home.addEventListener('close', focusInput);
  document.querySelectorAll('[data-desktop-action]').forEach(button => {
    button.addEventListener('click', () => action(button.dataset.desktopAction));
  });
  window.addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('drop', async event => {
    event.preventDefault();
    if (!event.dataTransfer.files.length) return;
    const result = await api.openDroppedFiles(Array.from(event.dataTransfer.files));
    if (!result.ok) show(result.message); else home.close();
    focusInput();
  });
  document.querySelector('#canvas-shell').addEventListener('paste', event => {
    if (event.clipboardData?.getData('text/plain')) { event.preventDefault(); action('paste'); }
  });
  api.onDesktopState(receive);
  api.onBackendReset(resetBackend);
  api.onImagesChanged(refreshImages);
  api.onEditAction(name => {
    if (!['copy', 'cut', 'paste', 'undo', 'redo', 'select-all'].includes(name)) return;
    const focused = document.activeElement;
    if (focused?.id !== 'ime-input' && focused?.matches('input, textarea, [contenteditable="true"]')) {
      api.desktop('native-edit', name).then(result => { if (!result.ok) show(result.message); });
    } else action(name);
  });
  api.desktop('state').then(result => { if (result.ok) receive(result.value); });
}
