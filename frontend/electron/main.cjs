const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const credentialPath = () => path.join(app.getPath('userData'), 'credentials.dpapi');

ipcMain.handle('credentials:save', async (_event, username, password) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure credential storage is unavailable.');
  const encrypted = safeStorage.encryptString(JSON.stringify({ username, password }));
  await fs.writeFile(credentialPath(), encrypted, { mode: 0o600 });
});
ipcMain.handle('credentials:load', async () => {
  try {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure credential storage is unavailable.');
    const encrypted = await fs.readFile(credentialPath());
    return JSON.parse(safeStorage.decryptString(encrypted));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
});
ipcMain.handle('credentials:clear', async () => {
  try { await fs.unlink(credentialPath()); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 680,
    title: 'UnitBiz ERP',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, targetUrl) => {
    const allowed = app.isPackaged
      ? targetUrl.startsWith('file://')
      : targetUrl.startsWith('http://localhost:5173');
    if (!allowed) event.preventDefault();
  });
  if (app.isPackaged) window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  else window.loadURL('http://localhost:5173');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
