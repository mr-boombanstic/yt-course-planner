import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.studytube.app',
  appName: 'StudyTube',
  webDir: 'dist',
  server: {
    // HTTPS scheme improves YouTube IFrame embed compatibility on Android WebView
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#0b0d11',
  },
};

export default config;
