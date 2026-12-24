import { handleSwapGet, handleSwapPost } from '@/lib/troca-imagens'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const GET = (req: Request) => handleSwapGet(req)
export const POST = (req: Request) => handleSwapPost(req)
