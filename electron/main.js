const { app, BrowserWindow, ipcMain, Menu, protocol, session } = require('electron');
const { autoUpdater } = require('electron-updater');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const APP_SCHEME = 'app';
const APP_HOST = 'redline';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
const canAutoUpdate = app.isPackaged && !isPortable;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Must be called before app.whenReady() so ES modules, import maps, Fetch API,
// WebGL, Web Workers (Draco), and localStorage work offline without file:// CORS errors.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Smooth audio unlock on desktop without autoplay gesture friction
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;

// Enforce single instance in packaged builds; allow multiple windows in dev for local multiplayer testing
if (app.isPackaged) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    });
  }
}

function getAppRoot() {
  return path.resolve(__dirname, '..');
}

function resolveAppAssetPath(requestUrl) {
  const url = new URL(requestUrl);
  let relPath = decodeURIComponent(url.pathname || '/');
  if (relPath === '/' || relPath === '') {
    relPath = '/index.html';
  }
  const appRoot = getAppRoot();
  const safeRel = relPath.replace(/^\/+/, '');
  const fullPath = path.resolve(appRoot, safeRel);
  const rootPrefix = appRoot.endsWith(path.sep) ? appRoot : appRoot + path.sep;
  if (fullPath !== appRoot && !fullPath.startsWith(rootPrefix)) {
    return null;
  }
  return fullPath;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const fullPath = resolveAppAssetPath(request.url);
      if (!fullPath) {
        console.error('[redline:protocol] Blocked path traversal:', request.url);
        return new Response('Forbidden', { status: 403 });
      }

      const data = await fs.promises.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': APP_ORIGIN,
      };

      if (ext === '.html') {
        const htmlText = data.toString('utf8');
        const importMapMatch = htmlText.match(/<script\s+type=["']importmap["']>([\s\S]*?)<\/script>/i);
        const importMapHash = importMapMatch
          ? ` 'sha256-${crypto.createHash('sha256').update(importMapMatch[1], 'utf8').digest('base64')}'`
          : '';
        headers['Content-Security-Policy'] = [
          `default-src 'self' ${APP_ORIGIN} blob: data:`,
          `script-src 'self' ${APP_ORIGIN} blob: 'wasm-unsafe-eval'${importMapHash}`,
          `worker-src 'self' ${APP_ORIGIN} blob:`,
          `style-src 'self' 'unsafe-inline'`,
          `img-src 'self' ${APP_ORIGIN} data: blob:`,
          `connect-src 'self' ${APP_ORIGIN} blob: data: http: https: ws: wss:`,
          `media-src 'self' ${APP_ORIGIN} blob: data:`,
          `font-src 'self' data:`,
          `object-src 'none'`,
          `base-uri 'self'`,
        ].join('; ');
      }

      return new Response(data, {
        status: 200,
        headers,
      });
    } catch (err) {
      console.error(`[redline:protocol] Failed to serve ${request.url}:`, err.code || err.message);
      return new Response('Not Found', { status: 404 });
    }
  });
}

function isAllowedUpdateHost(hostname) {
  const host = (hostname || '').toLowerCase();
  return (
    host === 'github.com' ||
    host === 'api.github.com' ||
    host.endsWith('.github.com') ||
    host.endsWith('.githubusercontent.com')
  );
}

function enforceOfflineSession() {
  const allowedSchemes = new Set([`${APP_SCHEME}:`, 'blob:', 'data:', 'devtools:']);
  const mpConnectTypes = new Set(['xhr', 'webSocket', 'other']);
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    try {
      const parsed = new URL(details.url);
      if (allowedSchemes.has(parsed.protocol)) {
        callback({ cancel: false });
        return;
      }
      // Allow ONLY main-process electron-updater requests (no webContentsId) to GitHub Releases
      const isMainProcessRequest = details.webContentsId === undefined;
      if (isMainProcessRequest && parsed.protocol === 'https:' && isAllowedUpdateHost(parsed.hostname)) {
        callback({ cancel: false });
        return;
      }
      // Allow renderer multiplayer P2P signaling (PeerJS) & WebSocket connections ONLY
      // (all scripts, styles, textures, 3D models, and audio remain strictly local/offline)
      const isMultiplayerTransport =
        parsed.protocol === 'ws:' ||
        parsed.protocol === 'wss:' ||
        ((parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          mpConnectTypes.has(details.resourceType) &&
          (parsed.hostname === 'peerjs.com' ||
            parsed.hostname.endsWith('.peerjs.com') ||
            parsed.pathname.includes('/matchmake') ||
            parsed.pathname.includes('/api/')));
      if (isMultiplayerTransport) {
        callback({ cancel: false });
        return;
      }
      console.error('[redline:offline] Blocked external request:', details.url);
      callback({ cancel: true });
    } catch {
      callback({ cancel: true });
    }
  });
}

// ---- In-Game Automatic Updater (GitHub Releases via electron-updater) ----
let updateState = {
  status: 'idle', // 'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'up-to-date' | 'error'
  currentVersion: app.getVersion(),
  version: null,
  percent: 0,
  transferred: 0,
  total: 0,
  bytesPerSecond: 0,
  message: '',
  manualCheck: false,
};

function emitUpdateStatus(partial) {
  updateState = { ...updateState, ...partial };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:update-status', { ...updateState });
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    if (updateState.manualCheck) {
      emitUpdateStatus({ status: 'checking', message: 'Checking for updates...' });
    }
  });

  autoUpdater.on('update-available', (info) => {
    emitUpdateStatus({
      status: 'available',
      version: info?.version || 'new',
      percent: 0,
      transferred: 0,
      total: 0,
      bytesPerSecond: 0,
      message: '',
      manualCheck: false,
    });
  });

  autoUpdater.on('update-not-available', () => {
    if (updateState.manualCheck) {
      emitUpdateStatus({
        status: 'up-to-date',
        message: `Redline v${app.getVersion()} is up to date.`,
        manualCheck: false,
      });
    } else {
      updateState = { ...updateState, status: 'idle', manualCheck: false };
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    emitUpdateStatus({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(progress?.percent || 0))),
      transferred: progress?.transferred || 0,
      total: progress?.total || 0,
      bytesPerSecond: progress?.bytesPerSecond || 0,
      message: '',
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitUpdateStatus({
      status: 'installing',
      version: info?.version || updateState.version,
      percent: 100,
      message: 'Installing update & restarting Redline...',
    });
    // Silent NSIS in-place upgrade + automatic relaunch
    setTimeout(() => {
      autoUpdater.quitAndInstall(true, true);
    }, 500);
  });

  autoUpdater.on('error', (err) => {
    const wasDownloading = updateState.status === 'downloading';
    const wasManual = updateState.manualCheck;
    if (wasDownloading || wasManual) {
      emitUpdateStatus({
        status: 'error',
        message: wasDownloading
          ? 'Download failed. Check your internet connection and retry.'
          : 'Could not reach update server. Try again when online.',
        manualCheck: false,
      });
    } else {
      // Stay completely silent on startup when offline or before first release is published
      updateState = { ...updateState, status: 'idle', manualCheck: false };
    }
    if (!app.isPackaged) {
      console.error('[redline:updater]', err?.message || err);
    }
  });
}

function createWindow() {
  const appRoot = getAppRoot();

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 450,
    frame: false,
    resizable: true,
    fullscreenable: true,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    show: false,
    title: 'REDLINE',
    icon: path.join(appRoot, process.platform === 'win32' ? 'assets/icon.ico' : 'icons/icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      devTools: !app.isPackaged,
    },
  });

  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  win.on('enter-full-screen', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('app:fullscreen-changed', true);
    }
  });

  win.on('leave-full-screen', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('app:fullscreen-changed', false);
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;

    // F11 or Alt+Enter toggles fullscreen cleanly
    const isF11 = input.key === 'F11' || input.code === 'F11';
    const isAltEnter = input.alt && (input.key === 'Enter' || input.code === 'Enter');
    if (isF11 || isAltEnter) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
      return;
    }

    if (!app.isPackaged) {
      const isDevTools =
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i');
      if (isDevTools) {
        event.preventDefault();
        win.webContents.toggleDevTools();
      }
    } else {
      // Prevent accidental reload shortcuts in packaged builds
      const isReload =
        input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r');
      if (isReload) {
        event.preventDefault();
      }
    }
  });

  // Never open external popups or leave the local offline app origin
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(APP_ORIGIN)) {
      event.preventDefault();
    }
  });

  // Surface renderer console warnings/errors & load failures clearly in dev terminal
  win.webContents.on('console-message', (event) => {
    const level = event?.level;
    const message = event?.message ?? '';
    const line = event?.lineNumber;
    const sourceId = event?.sourceId;
    const isWarnOrErr =
      level === 'warning' || level === 'error' || level === 2 || level === 3;
    if (isWarnOrErr || process.env.REDLINE_DEBUG_CONSOLE === '1') {
      const prefix = `[renderer:${level}]`;
      const loc = sourceId ? ` (${sourceId}:${line})` : '';
      console.error(`${prefix} ${message}${loc}`);
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[redline:load-error] ${errorCode} ${errorDescription} (${validatedURL})`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[redline:renderer-gone]', details);
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.webContents.once('did-finish-load', () => {
    if (canAutoUpdate) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && updateState.status === 'idle') {
          autoUpdater.checkForUpdates().catch(() => {});
        }
      }, 3000);
    }
  });

  win.loadURL(`${APP_ORIGIN}/index.html`);
  mainWindow = win;
  return win;
}

ipcMain.on('app:quit', () => {
  app.quit();
});

ipcMain.on('app:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle('app:toggle-fullscreen', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

ipcMain.handle('app:is-fullscreen', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return mainWindow.isFullScreen();
});

ipcMain.handle('app:get-version', () => app.getVersion());

ipcMain.handle('app:check-updates', async () => {
  if (!canAutoUpdate) {
    emitUpdateStatus({
      status: 'up-to-date',
      manualCheck: false,
      message: isPortable
        ? `Redline v${app.getVersion()} (Portable) — download the latest .exe to update.`
        : `Redline v${app.getVersion()} (Dev mode) — auto-updates activate in installed builds.`,
    });
    return { ok: false, reason: isPortable ? 'portable' : 'dev' };
  }
  if (updateState.status === 'downloading' || updateState.status === 'installing') {
    return { ok: true, status: updateState.status };
  }
  if (updateState.status === 'available') {
    emitUpdateStatus({ status: 'available' });
    return { ok: true, status: 'available' };
  }
  updateState.manualCheck = true;
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('app:start-update', async () => {
  if (!canAutoUpdate) {
    return { ok: false, reason: isPortable ? 'portable' : 'dev' };
  }
  if (updateState.status === 'downloading' || updateState.status === 'installing') {
    return { ok: true, status: updateState.status };
  }
  emitUpdateStatus({
    status: 'downloading',
    percent: 0,
    transferred: 0,
    total: 0,
    bytesPerSecond: 0,
    message: '',
  });
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  registerAppProtocol();
  enforceOfflineSession();
  setupAutoUpdater();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
