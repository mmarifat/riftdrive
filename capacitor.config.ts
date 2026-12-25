import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Android's identifier. Changing it would stop updates installing over earlier versions.
  // The iPhone app's is dev.mmarifat.cardash, set in the Xcode project.
  appId: 'dev.mmarifat.riftdrive',
  appName: 'RiftDrive',
  webDir: 'dist',
  backgroundColor: '#1a100a',
  ios: { contentInset: 'never', scrollEnabled: false },
  android: {
    // Below this the head unit's Android System WebView is too old to draw the app.
    minWebViewVersion: 88,
    // The app has no service worker, and Android 6 stops the app when Capacitor asks for one.
    resolveServiceWorkerRequests: false,
  },
  server: { errorPath: 'old-webview.html' },
};

export default config;
