import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  serverExternalPackages: ['exceljs'],
  experimental: {
    // voltar a um separador visto há menos de 30 s é instantâneo (as ações continuam a revalidar)
    staleTimes: { dynamic: 30 },
  },
}

export default nextConfig
