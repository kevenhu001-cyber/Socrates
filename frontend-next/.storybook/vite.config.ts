import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// Keep the isolated catalog out of React Router's production build and API proxy.
export default defineConfig({ plugins: [tailwindcss()] });
