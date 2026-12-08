import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import './hearth.css'
import { startTraffic } from './traffic72.js'

document.documentElement.setAttribute('data-theme', 'hearth')

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

startTraffic()
