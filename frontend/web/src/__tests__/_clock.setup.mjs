// Site testlerini başka bir günde koşturur; yalnız TESTKIT_CLOCK verildiyse yüklenir (vite.config.ts, tools/testkit/README.md).
import { createRequire } from 'node:module'
import { beforeEach } from 'vitest'

const set = createRequire(import.meta.url)('../../../../tools/testkit/js/clockShift.cjs')
if (typeof set === 'function') beforeEach(set)
