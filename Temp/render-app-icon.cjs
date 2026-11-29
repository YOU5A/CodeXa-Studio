const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
app.setPath('userData', path.join(__dirname, 'icon-render-profile'));
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await window.loadURL('about:blank');
    const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');
    const source = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    const data = await window.webContents.executeJavaScript(`
      (async () => {
        const image = new Image();
        image.src = ${JSON.stringify(source)};
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1024;
        canvas.getContext('2d').drawImage(image, 0, 0, 1024, 1024);
        return canvas.toDataURL('image/png').split(',')[1];
      })()
    `);
    fs.writeFileSync(path.join(__dirname, 'app-icon.png'), Buffer.from(data, 'base64'));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    window.destroy();
    app.quit();
  }
});
