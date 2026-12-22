// Minimal Electron shell used as a Chromium browser by tests/site-browser.mjs.
// This avoids downloading a separate Playwright browser.
const { app, BrowserWindow } = require('electron');

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: Number(process.env.BROWSER_WIDTH) || 1440,
    height: Number(process.env.BROWSER_HEIGHT) || 1000,
    show: true,
    backgroundColor: '#fbfbf9',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.loadURL(process.env.BROWSER_URL || 'http://127.0.0.1:4321/');
});

app.on('window-all-closed', () => app.quit());
