import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { northstarBriefPlugin } from './server/brief-plugin.mjs'

export default defineConfig({ plugins: [react(), northstarBriefPlugin()] })
