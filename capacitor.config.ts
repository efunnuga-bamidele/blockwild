import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.efunnuga.blockwild',
  appName: 'Blockwild',
  webDir: 'dist',
  backgroundColor: '#0e1116',
  android: {
    // Keep the game full screen and dark while it loads.
    backgroundColor: '#0e1116',
  },
};

export default config;
