import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applyTheme, loadTheme } from './theme'
import './tokens.css'
import './styles.css'

applyTheme(loadTheme()) // before the first paint, so there is no flash of the wrong theme
createRoot(document.getElementById('root')!).render(<App />)
