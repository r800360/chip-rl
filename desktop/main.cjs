const path = require('node:path');
const fs = require('node:fs/promises');
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');

function openProjectLink(url) {
  const { protocol, hostname, pathname } = new URL(url);
  const project = '/r800360/chip-rl';
  if (protocol === 'https:' && hostname === 'github.com' &&
      (pathname === project || pathname.startsWith(project + '/'))) shell.openExternal(url);
}

function openStudio() {
  const root = app.isPackaged ? path.join(__dirname, 'site') : path.join(__dirname, '..', 'docs');
  const win = new BrowserWindow({
    title: 'Chip-RL Studio',
    width: 1340,
    height: 960,
    minWidth: 440,
    minHeight: 640,
    backgroundColor: '#f4f7f3',
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openProjectLink(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    openProjectLink(url);
  });
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  win.loadFile(path.join(root, 'index.html'));
}

app.whenReady().then(() => {
  ipcMain.handle('studio:save-trace', async (event, name, contents) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent || event.senderFrame !== event.sender.mainFrame || !event.senderFrame.url.startsWith('file:') ||
        typeof name !== 'string' || !/^chip-rl-(correct|mutant|witness)\.vcd$/.test(name) ||
        typeof contents !== 'string' || contents.length > 1_000_000 || !contents.startsWith('$version Chip-RL Studio')) {
      throw new Error('Invalid waveform export');
    }
    const { canceled, filePath } = await dialog.showSaveDialog(parent, {
      title: 'Export waveform',
      defaultPath: path.join(app.getPath('downloads'), name),
      filters: [{ name: 'Value Change Dump', extensions: ['vcd'] }],
    });
    if (canceled || !filePath) return false;
    await fs.writeFile(filePath, contents, 'utf8');
    return true;
  });
  openStudio();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openStudio();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
