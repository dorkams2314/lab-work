import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import replayAuth from './server/auth.js'

// https://vite.dev/config/
export default defineConfig({
	plugins: [react(), replayAuth()],
})
