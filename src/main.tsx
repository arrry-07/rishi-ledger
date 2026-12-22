import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applySavedLook } from './lib/look'
import './styles/base.css'
import './styles/entry.css'
import './styles/today.css'
import './styles/settings.css'
import './styles/pages.css'

applySavedLook()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
