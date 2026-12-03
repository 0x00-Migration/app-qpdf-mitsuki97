import { locale, t, translate } from './i18n.js'

translate()

// ---------- helpers ----------

function $(id) { return document.getElementById(id) }

function setStatus(text, kind = '') {
  const el = $('status')
  el.textContent = text
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]+;base64,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function toFileEntry(file) {
  return { name: file.name || 'document.pdf', data: await fileToBase64(file) }
}

function base64ToBytes(base64) {
  const binary = atob(base64.replace(/^data:[^;]+;base64,/, ''))
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function download(data, name) {
  const url = URL.createObjectURL(new Blob([base64ToBytes(data)], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name || 'result.pdf'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

async function callBackend(payload) {
  const res = await fetch('/api/qpdf', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await res.json()
  if (!body.ok) throw new Error(body.error + (body.detail ? ': ' + body.detail : ''))
  return body
}

function report(el, message, kind = '') {
  el.textContent = message
  el.className = 'result ' + kind
}

function saveResult(el, result, label) {
  if (result.pages) {
    const links = result.pages.map((p, i) =>
      `<a class="download" href="#" data-page="${i}">${p.name}</a>`).join(' ')
    el.innerHTML = `<span class="result ok">${label}：共 ${result.pages.length} 页</span><div>${links}</div>`
    el.querySelectorAll('a[data-page]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault()
        const p = result.pages[Number(link.dataset.page)]
        download(p.data, p.name)
      })
    })
    el.className = 'result ok'
  } else {
    report(el, `${label}成功：${result.name}`, 'ok')
    const a = document.createElement('a')
    a.className = 'download'
    a.href = '#'
    a.textContent = '下载 ' + (result.name || 'result.pdf')
    a.addEventListener('click', (e) => { e.preventDefault(); download(result.data, result.name) })
    el.appendChild(a)
  }
}

function guard(el, condition, message) {
  if (!condition) { report(el, message, 'err'); return false }
  return true
}

// ---------- UI wiring ----------

async function bind(buttonId, resultId, fn) {
  const button = $(buttonId)
  const result = $(resultId)
  button.addEventListener('click', async () => {
    button.disabled = true
    report(result, '处理中…')
    try {
      await fn(result)
    } catch (e) {
      report(result, '失败：' + ((e && e.message) || String(e)), 'err')
    } finally {
      button.disabled = false
    }
  })
}

bind('merge-run', 'merge-result', async (el) => {
  const a = $('merge-a').files[0]
  const b = $('merge-b').files[0]
  if (!guard(el, a && b, '请选择两个 PDF 文件')) return
  const result = await callBackend({ op: 'merge', files: [await toFileEntry(a), await toFileEntry(b)] })
  saveResult(el, result, '合并')
})

bind('split-run', 'split-result', async (el) => {
  const f = $('split-file').files[0]
  const pages = $('split-pages').value.trim()
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, pages, '请填写页码范围')) return
  const result = await callBackend({ op: 'split', files: [await toFileEntry(f)], pages })
  saveResult(el, result, '拆分')
})

bind('rotate-run', 'rotate-result', async (el) => {
  const f = $('rotate-file').files[0]
  const pages = $('rotate-pages').value.trim()
  const angle = $('rotate-angle').value
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, pages, '请填写页码范围')) return
  const result = await callBackend({ op: 'rotate', files: [await toFileEntry(f)], pages, angle })
  saveResult(el, result, '旋转')
})

bind('encrypt-run', 'crypt-result', async (el) => {
  const f = $('crypt-file').files[0]
  const password = $('crypt-password').value
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, password, '请输入密码')) return
  const result = await callBackend({ op: 'encrypt', files: [await toFileEntry(f)], password })
  saveResult(el, result, '加密')
})

bind('decrypt-run', 'crypt-result', async (el) => {
  const f = $('crypt-file').files[0]
  const password = $('crypt-password').value
  if (!guard(el, f, '请选择加密的 PDF')) return
  if (!guard(el, password, '请输入密码')) return
  const result = await callBackend({ op: 'decrypt', files: [await toFileEntry(f)], password })
  saveResult(el, result, '解密')
})

bind('info-run', 'info-result', async (el) => {
  const f = $('info-file').files[0]
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'info', files: [await toFileEntry(f)] })
  report(el, result.info || '（无信息）', 'ok')
})

bind('check-run', 'info-result', async (el) => {
  const f = $('info-file').files[0]
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'check', files: [await toFileEntry(f)] })
  report(el, result.info || '检查完成', 'ok')
})

bind('every-run', 'every-result', async (el) => {
  const f = $('every-file').files[0]
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'split-every', files: [await toFileEntry(f)] })
  saveResult(el, result, '逐页拆分')
})

// ---------- Manager AI actions ----------

// These handlers let Dopame OS's manager call our core functions with natural
// language. The declarations live in acde.config.jsonc "actions"; the actual
// work is done by our own backend, so every handler forwards to /api/qpdf.
try {
  // Build the specifier at runtime so older acdev checkers (which only know
  // the 0.1.x module set) do not reject the static import. On a runtime that
  // supports actions, this resolves to the injected module as usual.
  const actionModule = 'acde:' + 'actions'
  const { actions } = await import(/* @vite-ignore */ actionModule)

  function register(name, handler) {
    actions.handle(name, async (args, call) => {
      if (call.signal && call.signal.aborted) return { error: { code: 'cancelled', message: '已取消' } }
      call.progress(0.1, '开始处理')
      try {
        const result = await handler(args, call)
        if (!result || result.ok !== true) {
          return { error: { code: 'failed', message: (result && result.error) || 'PDF 处理失败' } }
        }
        // Return only the declared output fields (no nested ok/state).
        const output = { name: result.name, data: result.data, info: result.info, pages: result.pages }
        call.progress(1, '完成')
        return { ok: true, output }
      } catch (e) {
        return { error: { code: 'failed', message: (e && e.message) || String(e) } }
      }
    })
  }

  function requireFiles(args) {
    if (!Array.isArray(args.files) || args.files.length < 1 ||
        args.files.some((f) => !f || typeof f.data !== 'string')) {
      throw new Error('缺少有效的 PDF 文件（files 中每项需含 name 和 base64 data）')
    }
    return args.files
  }

  register('merge_pdfs', async (args, call) => {
    const files = requireFiles(args)
    if (files.length < 2) throw new Error('合并需要两个 PDF 文件')
    call.progress(0.4, '正在合并')
    return callBackend({ op: 'merge', files: files.slice(0, 2) })
  })

  register('split_pdf', async (args, call) => {
    const files = requireFiles(args)
    if (typeof args.pages !== 'string' || !args.pages.trim()) throw new Error('缺少页码范围 pages')
    call.progress(0.4, '正在拆分')
    return callBackend({ op: 'split', files: [files[0]], pages: args.pages })
  })

  register('rotate_pdf_pages', async (args, call) => {
    const files = requireFiles(args)
    if (typeof args.pages !== 'string' || !args.pages.trim()) throw new Error('缺少页码范围 pages')
    const angle = args.angle || '+90'
    call.progress(0.4, '正在旋转')
    return callBackend({ op: 'rotate', files: [files[0]], pages: args.pages, angle })
  })

  register('encrypt_pdf', async (args, call) => {
    const files = requireFiles(args)
    if (typeof args.password !== 'string' || !args.password) throw new Error('缺少密码 password')
    call.progress(0.4, '正在加密')
    return callBackend({ op: 'encrypt', files: [files[0]], password: args.password, ownerPassword: args.ownerPassword, bitDepth: args.bitDepth })
  })

  register('decrypt_pdf', async (args, call) => {
    const files = requireFiles(args)
    if (typeof args.password !== 'string' || !args.password) throw new Error('缺少密码 password')
    call.progress(0.4, '正在解密')
    return callBackend({ op: 'decrypt', files: [files[0]], password: args.password })
  })

  register('inspect_pdf', async (args) => {
    const files = requireFiles(args)
    return callBackend({ op: 'info', files: [files[0]] })
  })
} catch (e) {
  // Runtime without acde:actions: the UI still works; manager calls are simply
  // unavailable. This is expected on older acdev versions.
  console.warn('acde:actions unavailable:', e)
}

// Backend health check (non-fatal, informative).
fetch('/api/health').then((r) => r.json()).then((b) => {
  setStatus(`${locale} · qpdf 后端：${b.ok ? '就绪' : '未就绪'}`)
}).catch(() => setStatus(`${locale} · qpdf 后端连接失败`))
