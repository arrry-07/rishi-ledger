/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __GITHUB_REPO__: string

interface ImportMetaEnv {
  readonly VITE_FOLIO_DEMO?: string
  readonly VITE_API_ORIGIN?: string
  readonly VITE_APP_VERSION?: string
  readonly VITE_GITHUB_REPO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
