import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

import { simulator } from './dev/simulator.ts'
export default defineConfig({ plugins: [react(), tailwindcss(), simulator()] })
