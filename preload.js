// Tells Ubex Chat (the web app) it is running inside the desktop app, so it can hide what only makes
// sense in a browser (the rail's download button) and show the update banner.
//
// The update calls exist from 1.1.0 on; the web app checks for them before using them,
// because a 1.0.0 install only has `platform` and `version`.
const { contextBridge, ipcRenderer } = require('electron');

const versionArg = process.argv.find((a) => a.startsWith('--ubex-version='));

contextBridge.exposeInMainWorld('ubexDesktop', {
  platform: process.platform,
  version: versionArg ? versionArg.slice('--ubex-version='.length) : '',
  // { state: 'idle' | 'downloading' | 'ready' | 'installing' | 'error', version, percent, failed }. `installing` and
  // `failed` ('cancelled' | 'error': the last install did not go through) are 1.5.4 on, Linux .rpm / .deb.
  getUpdate: () => ipcRenderer.invoke('ubex:update-state'),
  onUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('ubex:update', listener);
    return () => ipcRenderer.removeListener('ubex:update', listener);
  },
  installUpdate: () => ipcRenderer.send('ubex:update-install'),
  // (1.5.8 on, Linux) The downloaded .rpm / .deb opened in the system's own installer, which asks for the password
  // itself: for when the update's password window cannot open. Resolves true when it opened. The update state also
  // carries `detail` (why it failed) and `command` (the same install for a terminal) from 1.5.8 on.
  openUpdatePackage: () => ipcRenderer.invoke('ubex:update-open-package'),
  // A Google Meet link in a window of the desktop app's own (1.4.0 on), instead of the browser.
  // The web app checks for this before using it (shared/meet-window.js).
  openGoogleMeet: (url) => ipcRenderer.send('ubex:open-meet', String(url || '')),
  // Google Meet INSIDE the app's window (1.5.0 on): the web app may show it in a <webview>, which
  // the main process allows for a Google Meet link only (Meet/GoogleMeetDock.jsx).
  embedGoogleMeet: true,
  // Meet links clicked in the page come back here instead of opening a window (1.5.0 on).
  onMeetLink: (callback) => {
    const listener = (_event, url) => callback(url);
    ipcRenderer.on('ubex:meet-link', listener);
    ipcRenderer.send('ubex:meet-links');
    return () => ipcRenderer.removeListener('ubex:meet-link', listener);
  },
  // Notifications (1.3.1 on): bring this window to the front (a system notification was
  // clicked), and highlight it in the taskbar until it is focused (a message arrived).
  focus: () => ipcRenderer.send('ubex:focus'),
  attention: () => ipcRenderer.send('ubex:attention'),
  // A system notification shown by the desktop app itself (1.3.2 on), so that clicking it can
  // bring the window forward on Wayland. `onNotificationClick` gets the `id` back.
  // `icon` (1.3.3 on): the organization's picture URL, or '' for the app's icon.
  notify: ({ id, title, body, tag, icon }) => ipcRenderer.send('ubex:notify', { id, title, body, tag, icon: typeof icon === 'string' ? icon : '' }),
  // (1.5.5 on) Close the notification shown with that tag (a call's "Call from X" once the ring stops).
  closeNotification: (tag) => ipcRenderer.send('ubex:notify-close', String(tag || '')),
  // (1.6.3) A link opened in the app while it runs (report H1): `callback(url)` opens it in the page and answers
  // whether it did (true, or a promise of it); no answer in 1.5 s and the window loads the link instead.
  onOpenLink: (callback) => {
    const listener = (_event, msg) => {
      const id = msg && msg.id;
      Promise.resolve()
        .then(() => callback(String((msg && msg.url) || '')))
        .then((ok) => ipcRenderer.send('ubex:open-link-done', { id, ok: ok !== false }))
        .catch(() => ipcRenderer.send('ubex:open-link-done', { id, ok: false }));
    };
    ipcRenderer.on('ubex:open-link', listener);
    return () => ipcRenderer.removeListener('ubex:open-link', listener);
  },
  onNotificationClick: (callback) => {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('ubex:notification-click', listener);
    return () => ipcRenderer.removeListener('ubex:notification-click', listener);
  },
  // (1.5.2 on) The window hanging, its page or the GPU crashing, recorded by the desktop app since the last
  // ask: [{at, title, details[], page, duration}]. The web app sends them to Debug (shared/app-health.js).
  healthEvents: () => ipcRenderer.invoke('ubex:health-events'),
  // (1.5.3 on) How the app last ended on purpose: {at, why: 'quit' | 'shutdown'} or null.
  lastExit: () => ipcRenderer.invoke('ubex:last-exit'),
  // (1.5.4 on) How the app draws (Settings → Desktop app → Graphics): {mode, saved, renderer, session, x11,
  // accelerated}. `mode` is the one in use, `saved` the one the next start uses ('auto' | 'x11' | 'software').
  graphics: () => ipcRenderer.invoke('ubex:graphics'),
  setGraphics: (mode) => ipcRenderer.invoke('ubex:graphics-set', String(mode || '')),
  restart: () => ipcRenderer.send('ubex:restart'),
  // (1.5.9 on) A project's code on this computer (project-code.js): `key` is '<project id>|<owner>/<name>'. The folder
  // is the one picked in the app's own folder window; the page never names a path.
  //   status(key) -> {path, state: 'none' | 'missing' | 'empty' | 'other' | 'repo', repo, branch, changed, git}
  //   pick(key) -> the same, after the folder window; forget(key); open(key)
  //   sync({key, branch, token}) -> {ok, action: 'cloned' | 'pulled' | 'up-to-date', message, output, code, status}
  //   download({repo, branch, token}) -> {ok, path} | {ok: false, cancelled} | {ok: false, message}
  code: {
    status: (key) => ipcRenderer.invoke('ubex:code-status', String(key || '')),
    pick: (key) => ipcRenderer.invoke('ubex:code-pick', String(key || '')),
    forget: (key) => ipcRenderer.invoke('ubex:code-forget', String(key || '')),
    open: (key) => ipcRenderer.invoke('ubex:code-open', String(key || '')),
    sync: ({ key, branch, token }) => ipcRenderer.invoke('ubex:code-sync', { key: String(key || ''), branch: String(branch || ''), token: String(token || '') }),
    download: ({ repo, branch, token, provider }) =>
      ipcRenderer.invoke('ubex:code-download', { repo: String(repo || ''), branch: String(branch || ''), token: String(token || ''), provider: String(provider || 'github') }),
    // (1.6.0) The hosts this app can get code from: a key's repository part is 'gitlab:<path>' for GitLab.
    hosts: ['github', 'gitlab'],
  },
  // (1.6.6 on) Before the window closes, the app asks the page once: `callback()` may return a promise (the "I left"
  // request); the window closes when it settles, or after 2.5 s at most. Returns a function that stops listening.
  onClosing: (callback) => {
    const listener = (_event, n) => {
      Promise.resolve()
        .then(() => callback())
        .catch(() => {})
        .then(() => ipcRenderer.send('ubex:closing-done', n));
    };
    ipcRenderer.on('ubex:closing', listener);
    ipcRenderer.send('ubex:closing-wanted', true);
    return () => {
      ipcRenderer.removeListener('ubex:closing', listener);
      ipcRenderer.send('ubex:closing-wanted', false);
    };
  },
  // The zoom level in percent, each time Ctrl + / - / 0 or Ctrl + wheel changes it (1.2.0 on).
  onZoom: (callback) => {
    const listener = (_event, percent) => callback(percent);
    ipcRenderer.on('ubex:zoom', listener);
    return () => ipcRenderer.removeListener('ubex:zoom', listener);
  },
});
