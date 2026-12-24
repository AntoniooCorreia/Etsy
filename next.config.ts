import type { NextConfig } from 'next'

const GEMINI_FILES = ['./assets/fonts/*', './app/**/*', './lib/**/*', './scripts/**/*', './supabase/migrations/**/*', './factory/**/*', './README.md']

const nextConfig: NextConfig = {
  serverExternalPackages: ['exceljs'],
  // ficheiros lidos em execução: as fontes das imagens dos produtos e o código que pode ir como contexto ao Gemini
  outputFileTracingIncludes: {
    '/admin/office': GEMINI_FILES,
    '/admin/office/gemini': GEMINI_FILES,
    '/api/sala/gemini/**': GEMINI_FILES,
    '/api/cron/gemini': GEMINI_FILES,
    '/api/sala/imagens': ['./assets/anuncios/**/*'],
  },
  experimental: {
    // voltar a um separador visto há menos de 30 s é instantâneo (as ações continuam a revalidar)
    staleTimes: { dynamic: 30 },
  },
}

export default nextConfig
