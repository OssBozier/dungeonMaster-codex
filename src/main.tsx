import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initializeLocale } from './i18n'

initializeLocale()

// Keep the optional font independent of Vite's required GameRoot stylesheet.
// An unavailable @import makes the entire game fail to load when offline.
const font = document.createElement('link')
font.rel = 'stylesheet'
font.href = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;700&display=swap'
document.head.append(font)

createRoot(document.getElementById('root')!).render(
  <App />,
)
