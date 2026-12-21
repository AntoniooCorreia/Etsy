import type { Agent } from '@/lib/team-shared'

/**
 * Avatares próprios do Office, em SVG simples (sem logótipos de marcas).
 * - Muse: alter ego do António: sweat preta, MacBook prateado, auscultadores com fio.
 * - Claude: camisola cor de barro, óculos redondos, caderno de notas.
 * - Gemini: casaco índigo com gola dupla, viseira clara, tablet.
 * As mesmas cores servem a cena 3D (office3d.tsx), para se reconhecerem nos dois modos.
 */
export const AVATAR_COLORS: Record<Agent, { main: string; accent: string; skin: string; hair: string; prop: string }> = {
  muse: { main: '#1b1d1f', accent: '#3a3d40', skin: '#e2b391', hair: '#2a1d16', prop: '#c9ccd1' },
  claude: { main: '#c4693f', accent: '#f1dccb', skin: '#f0c9a5', hair: '#6b4630', prop: '#f4efe4' },
  gemini: { main: '#3f4fa8', accent: '#8fa3ff', skin: '#c68b62', hair: '#121726', prop: '#dfe6ff' },
}

export function Avatar({ agent, size = 72, dim = false }: { agent: Agent; size?: number; dim?: boolean }) {
  const c = AVATAR_COLORS[agent]
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" role="img" aria-label={agent} style={{ opacity: dim ? 0.55 : 1, filter: dim ? 'grayscale(.5)' : undefined }}>
      {/* corpo */}
      <path d="M14 78c0-17 11-27 26-27s26 10 26 27z" fill={c.main} />
      {agent === 'gemini' && <path d="M30 52l10 10 10-10" fill="none" stroke={c.accent} strokeWidth="4" strokeLinejoin="round" />}
      {agent === 'claude' && <path d="M32 52c2 5 14 5 16 0" fill={c.accent} />}
      {agent === 'muse' && <path d="M33 53c3 4 11 4 14 0" fill="none" stroke={c.accent} strokeWidth="3" strokeLinecap="round" />}
      {/* pescoço e cabeça */}
      <rect x="35" y="42" width="10" height="9" rx="3" fill={c.skin} />
      <circle cx="40" cy="31" r="14" fill={c.skin} />
      {/* cabelo */}
      {agent === 'muse' && <path d="M26 29c0-10 6-15 14-15s14 5 14 14c-4-4-9-6-14-6s-10 2-14 7z" fill={c.hair} />}
      {agent === 'claude' && <path d="M26 30c-1-11 6-17 14-17 9 0 15 6 14 17-2-6-6-9-14-9-7 0-12 3-14 9z" fill={c.hair} />}
      {agent === 'gemini' && <path d="M26 31c0-12 6-18 14-18s14 6 14 18l-3-1c-1-6-5-10-11-10s-10 4-11 10z" fill={c.hair} />}
      {/* olhos */}
      <circle cx="35" cy="32" r="1.8" fill="#1d1d1d" />
      <circle cx="45" cy="32" r="1.8" fill="#1d1d1d" />
      <path d="M36 38c2 2 6 2 8 0" fill="none" stroke="#7a4a35" strokeWidth="1.6" strokeLinecap="round" />
      {/* acessórios */}
      {agent === 'muse' && (
        <g>
          {/* auscultadores com fio */}
          <path d="M25 31a15 15 0 0 1 30 0" fill="none" stroke="#0d0d0d" strokeWidth="3" />
          <rect x="22" y="28" width="6" height="10" rx="3" fill="#0d0d0d" />
          <rect x="52" y="28" width="6" height="10" rx="3" fill="#0d0d0d" />
          <path d="M25 38c-1 10 4 16 12 22" fill="none" stroke="#0d0d0d" strokeWidth="1.4" />
          {/* MacBook */}
          <rect x="44" y="60" width="26" height="16" rx="2" fill={c.prop} />
          <rect x="40" y="75" width="34" height="3" rx="1.5" fill="#aeb2b8" />
        </g>
      )}
      {agent === 'claude' && (
        <g>
          <circle cx="35" cy="32" r="4.5" fill="none" stroke="#3b2a20" strokeWidth="1.5" />
          <circle cx="45" cy="32" r="4.5" fill="none" stroke="#3b2a20" strokeWidth="1.5" />
          <path d="M39.5 32h1" stroke="#3b2a20" strokeWidth="1.5" />
          {/* caderno */}
          <rect x="47" y="58" width="18" height="20" rx="2" fill={c.prop} stroke="#d9cdb8" />
          <path d="M51 64h10M51 68h10M51 72h7" stroke="#c4693f" strokeWidth="1.4" />
        </g>
      )}
      {agent === 'gemini' && (
        <g>
          <rect x="29" y="27" width="22" height="7" rx="3.5" fill={c.accent} opacity=".85" />
          {/* tablet */}
          <rect x="47" y="58" width="20" height="18" rx="3" fill="#1b2140" />
          <rect x="49" y="60" width="16" height="14" rx="2" fill={c.prop} />
        </g>
      )}
    </svg>
  )
}
