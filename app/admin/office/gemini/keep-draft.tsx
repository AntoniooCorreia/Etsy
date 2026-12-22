'use client'

import { useEffect, useRef } from 'react'

const KEY = 'gemini-nova-tarefa'
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

/** Guarda o que se escreveu no formulário até a tarefa entrar: um erro de validação não obriga a reescrever o brief. */
export function KeepDraft({ restore }: { restore: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const form = ref.current?.closest('form')
    if (!form) return
    const fields = () => [...form.elements].filter((e): e is Field => 'name' in e && typeof e.name === 'string' && e.name !== '' && !e.name.startsWith('$'))
    try {
      if (restore) {
        const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, string>
        for (const f of fields()) if (saved[f.name] !== undefined) f.value = saved[f.name]
      } else sessionStorage.removeItem(KEY)
    } catch {
      // sem sessionStorage não há rascunho, e o formulário funciona na mesma
    }
    const save = () => {
      try {
        sessionStorage.setItem(KEY, JSON.stringify(Object.fromEntries(fields().map((f) => [f.name, f.value]))))
      } catch {
        // idem
      }
    }
    form.addEventListener('submit', save)
    return () => form.removeEventListener('submit', save)
  }, [restore])
  return <span ref={ref} hidden />
}
