import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'dev.rishi.ledger',
  appName: '日拾',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    zoomEnabled: false
  },
  plugins: {
    SystemBars: {
      initialViewportFitValueHint: 'cover'
    }
  }
}

export default config
