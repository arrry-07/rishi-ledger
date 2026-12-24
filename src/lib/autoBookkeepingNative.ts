import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { AutoBookPrefs, PaymentNotification } from '../domain/autoBookkeeping/types'
import { isNativeAndroid } from './nativeAndroid'

export interface AutoBookkeepingStatus {
  supported: boolean
  granted: boolean
  enabled: boolean
  pendingCount: number
}

export interface NotificationReceivedEvent {
  item: PaymentNotification
  pendingCount: number
}

export interface AutoBookkeepingNativePlugin {
  getStatus(): Promise<AutoBookkeepingStatus>
  openPermissionSettings(): Promise<void>
  configure(options: Pick<AutoBookPrefs, 'enabled' | 'packages' | 'ignoreKeywords'>): Promise<void>
  drainPending(): Promise<{ items: PaymentNotification[] }>
  clearPending(): Promise<void>
  addListener(event: 'notificationReceived', listener: (event: NotificationReceivedEvent) => void): Promise<PluginListenerHandle>
}

const plugin = registerPlugin<AutoBookkeepingNativePlugin>('AutoBookkeeping')
const available = () => isNativeAndroid() && Capacitor.isPluginAvailable('AutoBookkeeping')

export const AutoBookkeeping: AutoBookkeepingNativePlugin = {
  async getStatus() {
    return available() ? plugin.getStatus() : { supported: false, granted: false, enabled: false, pendingCount: 0 }
  },
  async openPermissionSettings() { if (available()) await plugin.openPermissionSettings() },
  async configure(options) { if (available()) await plugin.configure(options) },
  async drainPending() { return available() ? plugin.drainPending() : { items: [] } },
  async clearPending() { if (available()) await plugin.clearPending() },
  // The event is a wake-up signal. Use drainPending for the persisted batch.
  async addListener(event, listener) {
    return available() ? plugin.addListener(event, listener) : { remove: async () => {} }
  }
}
