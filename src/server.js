import { createApp } from './app.js'

const PORT = Number(process.env.PORT) || 3000

createApp().listen(PORT, () => {
  console.log(`API: http://localhost:${PORT}/api/v1/orders`)
  console.log(`Документація: http://localhost:${PORT}/docs`)
})
