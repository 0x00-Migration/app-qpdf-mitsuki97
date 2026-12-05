/**
 * qpdf for Dopame OS — backend adapter.
 *
 * Runs the bundled, relocatable Linux x86_64 qpdf 11.9.1 binary from
 * vendor/qpdf/bin/qpdf. Every operation is a pure file transformation: the
 * frontend uploads PDF bytes, this adapter writes them to a private temporary
 * directory, invokes qpdf with the right arguments, then returns the resulting
 * bytes as base64. No state is kept between requests.
 *
 * The four core functions of the migration checklist are:
 *   1. merge two PDFs            -> qpdf --empty --pages a.pdf b.pdf -- out.pdf
 *   2. split a PDF by pages      -> qpdf in.pdf --pages . 1-3 -- out.pdf (per range)
 *   3. rotate selected pages     -> qpdf --rotate=+90:1,3 in.pdf out.pdf
 *   4. add a password, then remove it
 *                                -> qpdf --encrypt user owner 256 -- in.pdf out.pdf
 *                                   qpdf --password=user --decrypt in.pdf out.pdf
 *
 * Extra functions (new features) are also provided: info, check, split-every,
 * and decrypt with a supplied password.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, chmodSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
// acdev copies backend.files into the backend folder next to server.js, so the
// bundled qpdf tree lives at HERE/vendor/qpdf.
const QPDF_DIR = join(HERE, 'vendor', 'qpdf')
const QPDF = join(QPDF_DIR, 'bin', 'qpdf')
const QPDF_LIB = join(QPDF_DIR, 'lib')

// The zip was unpacked on Windows, so the executable bit may be missing in the
// checked-out repository. Ensure it is set on Linux before the first spawn.
function ensureExecutable() {
  try { chmodSync(QPDF, 0o755) } catch { /* best effort */ }
}

function qpdfEnv(): NodeJS.ProcessEnv {
  // The official binary has a relative RUNPATH, but an explicit library path
  // makes it robust even if the runtime strips RPATH for safety.
  const current = process.env.LD_LIBRARY_PATH ?? ''
  return { ...process.env, LD_LIBRARY_PATH: current ? QPDF_LIB + ':' + current : QPDF_LIB }
}

function qpdfLoader(): string | null {
  // Dopame's app sandbox does not expose /lib64 even though the guest system
  // has glibc there. Launch the unchanged release binary through the loader
  // belonging to this process's libc when its PT_INTERP path is unavailable.
  const interpreter = '/lib64/ld-linux-x86-64.so.2'
  if (existsSync(interpreter)) return null
  try {
    const libc = readFileSync('/proc/self/maps', 'utf8').match(/(\/nix\/store\/[^ \n]+\/lib\/libc\.so\.6)/)?.[1]
    if (!libc) return null
    const loader = join(dirname(libc), 'ld-linux-x86-64.so.2')
    return existsSync(loader) ? loader : null
  } catch {
    return null
  }
}

export interface QpdfRequest {
  op: string
  files?: { name: string; data: string }[] // data is base64
  password?: string
  ownerPassword?: string
  pages?: string // qpdf page range, e.g. "1-3" or "1,3,5"
  angle?: string // "+90", "-90", "180"
  bitDepth?: string // "128" | "256"
}

export interface QpdfResponse {
  ok: boolean
  error?: string
  detail?: string
  name?: string
  data?: string // base64
  info?: string
  pages?: { name: string; data: string }[]
}

function fail(message: string, detail?: string): QpdfResponse {
  return { ok: false, error: message, detail }
}

function okResult(name: string, bytes: Uint8Array, info?: string): QpdfResponse {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return { ok: true, name, data: btoa(binary), info }
}

function decodeBase64(value: string): Uint8Array {
  const clean = value.replace(/^data:[^;]+;base64,/, '')
  const binary = atob(clean)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function run(args: string[], cwd: string): { status: number | null; stdout: string; stderr: string; error?: string } {
  ensureExecutable()
  const loader = qpdfLoader()
  const r = spawnSync(loader ?? QPDF, loader ? [QPDF, ...args] : args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: qpdfEnv(),
  })
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error?.message }
}

function validatePages(spec: string): boolean {
  // qpdf page ranges: numbers, commas, dashes and the 'z'/'r' modifiers.
  return /^[0-9,zr,\- ]+$/.test(spec) && spec.trim().length > 0
}

function handleRequest(req: QpdfRequest): QpdfResponse {
  if (!existsSync(QPDF)) return fail('qpdf binary is missing from the package', QPDF)
  const op = (req.op || '').trim()
  const files = req.files ?? []
  if (!files.length && op !== 'version') return fail('No PDF file was provided')

  // Keep every request isolated in its own temp directory.
  const work = mkdtempSync(join(tmpdir(), 'qpdf-acde-'))
  try {
    const inputs = files.map((f, i) => {
      const name = /^[A-Za-z0-9._-]+$/.test(f.name || '') ? f.name : `input-${i}.pdf`
      const path = join(work, name)
      writeFileSync(path, decodeBase64(f.data))
      return path
    })
    const a = inputs[0]
    const b = inputs[1]
    const out = join(work, 'out.pdf')
    let r
    switch (op) {
      case 'version':
        r = run(['--version'], work)
        return r.status === 0 ? { ok: true, info: r.stdout.trim() } : fail('qpdf --version failed', r.stderr)

      case 'merge': {
        if (inputs.length < 2) return fail('Merging needs two PDF files')
        r = run(['--empty', '--pages', a, b, '--', out], work)
        break
      }

      case 'split': {
        const spec = (req.pages || '1').trim()
        if (!validatePages(spec)) return fail('Invalid page range', spec)
        r = run([a, '--pages', '.', spec, '--', out], work)
        break
      }

      case 'split-every': {
        // One output file per page. qpdf cannot do this in a single invocation,
        // so loop over the page count obtained from --show-npages.
        const n = run(['--show-npages', a], work)
        if (n.status !== 0) return fail('Could not read the page count', n.stderr)
        const count = Number(n.stdout.trim())
        if (!Number.isInteger(count) || count < 1 || count > 1000) return fail('Unexpected page count', n.stdout)
        const parts: { name: string; data: string }[] = []
        const base = (files[0].name || 'document').replace(/\.pdf$/i, '')
        for (let p = 1; p <= count; p++) {
          const part = join(work, `page-${p}.pdf`)
          const rr = run([a, '--pages', '.', String(p), '--', part], work)
          if (rr.status !== 0) return fail(`Failed to split page ${p}`, rr.stderr)
          parts.push({ name: `${base}-page-${p}.pdf`, data: bytesToBase64(readFileSync(part)) })
        }
        return { ok: true, info: `Split into ${count} pages`, pages: parts }
      }

      case 'rotate': {
        const angle = (req.angle || '+90').trim()
        const pages = (req.pages || '1').trim()
        if (!/^(\+90|-90|180)$/.test(angle)) return fail('Invalid rotation angle', angle)
        if (!validatePages(pages)) return fail('Invalid page range', pages)
        // --rotate=[angle]:[page-range] modifies pages in place; write to a copy.
        r = run([`--rotate=${angle}:${pages}`, a, out], work)
        break
      }

      case 'encrypt': {
        const password = req.password ?? ''
        if (!password) return fail('A password is required')
        const owner = req.ownerPassword || password
        const bits = (req.bitDepth || '256') === '128' ? '128' : '256'
        r = run(['--encrypt', password, owner, bits, '--', a, out], work)
        break
      }

      case 'decrypt': {
        const password = req.password ?? ''
        if (!password) return fail('The PDF password is required')
        r = run([`--password=${password}`, '--decrypt', a, out], work)
        break
      }

      case 'info': {
        r = run(['--show-encryption', '--show-npages', a], work)
        if (r.status === 0) return { ok: true, info: (r.stdout + r.stderr).trim() }
        return fail('Could not inspect the PDF', r.stderr)
      }

      case 'check': {
        r = run(['--check', a], work)
        return { ok: true, info: r.status === 0 ? 'No syntax or structure problems found.' : (r.stdout + r.stderr).trim() }
      }

      default:
        return fail('Unknown operation', op)
    }

    if (r && r.status !== 0) return fail(`qpdf ${op} failed`, (r.stderr || r.stdout || r.error || '').trim())
    if (!existsSync(out)) return fail('qpdf produced no output file', r?.stderr)
    const bytes = readFileSync(out)
    return okResult(op === 'decrypt' ? 'decrypted.pdf' : `${op}.pdf`, bytes, r?.stderr?.trim() || undefined)
  } catch (e) {
    return fail('Internal error', (e as Error)?.message ?? String(e))
  } finally {
    try { rmSync(work, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

function json(body: QpdfResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') return json({ ok: true, info: 'qpdf backend ready' })
    if (url.pathname !== '/api/qpdf') return json(fail('Not found'), 404)
    if (request.method !== 'POST') return json(fail('Method not allowed'), 405)
    try {
      const body = (await request.json()) as QpdfRequest
      const result = handleRequest(body)
      return json(result, result.ok ? 200 : 400)
    } catch (e) {
      return json(fail('Invalid request', (e as Error)?.message ?? String(e)), 400)
    }
  },
}
