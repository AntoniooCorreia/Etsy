import { writeFileSync } from 'node:fs'
import { ProductSpec, validateSpec, productSpecJsonSchema } from '../lib/spec'
import { buildWorkbook, checkWorkbook } from '../lib/xlsx'
import { sampleSpec } from './sample-spec'

async function main() {
  const parsed = ProductSpec.parse(sampleSpec)
  const errors = validateSpec(parsed)
  if (errors.length) throw new Error('Spec inválida:\n' + errors.join('\n'))

  const bad = structuredClone(parsed)
  bad.workbook.sheets[2].computed[0].formula = '=[Nope]-B4+FOO(1)'
  const badErrors = validateSpec(bad)
  if (badErrors.length === 0) throw new Error('A validação devia ter falhado')

  const schema = productSpecJsonSchema()
  if (!schema || typeof schema !== 'object') throw new Error('JSON schema vazio')

  const buf = await buildWorkbook(parsed, 'Teste')
  const problems = await checkWorkbook(buf, parsed)
  if (problems.length) throw new Error('Problemas no ficheiro:\n' + problems.join('\n'))
  const out = process.argv[2] || '/tmp/sample.xlsx'
  writeFileSync(out, buf)
  console.log(`OK — ${buf.byteLength} bytes → ${out}; erros detetados na spec má: ${badErrors.length}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
