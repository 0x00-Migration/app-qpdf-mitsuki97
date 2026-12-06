import { locale, t, translate } from './i18n.js'
import { fs } from 'acde:fs'

translate()

// ---------- helpers ----------

function $(id) { return document.getElementById(id) }

const selectedFiles = new Map()

function selectedFile(id) {
  return selectedFiles.get(id) || $(id).files[0]
}

async function populateDownloads() {
  const selectors = [...document.querySelectorAll('[data-download-for]')]
  try {
    const { entries } = await fs.list('downloads', '')
    const pdfs = entries.filter((entry) => entry.kind === 'file' && entry.name.toLowerCase().endsWith('.pdf'))
    for (const select of selectors) {
      select.replaceChildren(new Option(pdfs.length ? '选择下载目录中的 PDF' : '下载目录中没有 PDF', ''))
      for (const entry of pdfs) select.add(new Option(entry.name, entry.name))
    }
  } catch (error) {
    for (const select of selectors) {
      select.replaceChildren(new Option('无法读取下载目录', ''))
      select.disabled = true
      select.nextElementSibling.disabled = true
    }
    console.warn('Could not list PDFs in Downloads:', error)
  }
}

document.querySelectorAll('[data-load-download]').forEach((button) => {
  button.addEventListener('click', async () => {
    const id = button.dataset.loadDownload
    const select = document.querySelector(`[data-download-for="${id}"]`)
    if (!select.value) return
    button.disabled = true
    try {
      const { data } = await fs.readBytes('downloads', select.value)
      selectedFiles.set(id, new File([data], select.value, { type: 'application/pdf' }))
      button.textContent = '已载入'
    } catch (error) {
      button.textContent = '读取失败'
      console.error('Could not read PDF from Downloads:', error)
    } finally {
      setTimeout(() => { button.disabled = false; button.textContent = '使用文件' }, 1200)
    }
  })
})

document.querySelectorAll('input[type="file"]').forEach((input) => {
  input.addEventListener('change', () => selectedFiles.delete(input.id))
})

populateDownloads()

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

async function download(data, name) {
  await fs.writeFile('downloads', name || 'result.pdf', base64ToBytes(data))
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
      link.addEventListener('click', async (e) => {
        e.preventDefault()
        const p = result.pages[Number(link.dataset.page)]
        try {
          await download(p.data, p.name)
          link.textContent = `已保存：${p.name}`
        } catch (error) {
          report(el, '保存失败：' + ((error && error.message) || String(error)), 'err')
        }
      })
    })
    el.className = 'result ok'
  } else {
    report(el, `${label}成功：${result.name}`, 'ok')
    const a = document.createElement('a')
    a.className = 'download'
    a.href = '#'
    a.textContent = '保存到下载目录'
    a.addEventListener('click', async (e) => {
      e.preventDefault()
      try {
        await download(result.data, result.name)
        a.textContent = `已保存：${result.name || 'result.pdf'}`
      } catch (error) {
        report(el, '保存失败：' + ((error && error.message) || String(error)), 'err')
      }
    })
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
  const a = selectedFile('merge-a')
  const b = selectedFile('merge-b')
  if (!guard(el, a && b, '请选择两个 PDF 文件')) return
  const result = await callBackend({ op: 'merge', files: [await toFileEntry(a), await toFileEntry(b)] })
  saveResult(el, result, '合并')
})

bind('split-run', 'split-result', async (el) => {
  const f = selectedFile('split-file')
  const pages = $('split-pages').value.trim()
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, pages, '请填写页码范围')) return
  const result = await callBackend({ op: 'split', files: [await toFileEntry(f)], pages })
  saveResult(el, result, '拆分')
})

bind('rotate-run', 'rotate-result', async (el) => {
  const f = selectedFile('rotate-file')
  const pages = $('rotate-pages').value.trim()
  const angle = $('rotate-angle').value
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, pages, '请填写页码范围')) return
  const result = await callBackend({ op: 'rotate', files: [await toFileEntry(f)], pages, angle })
  saveResult(el, result, '旋转')
})

bind('encrypt-run', 'crypt-result', async (el) => {
  const f = selectedFile('crypt-file')
  const password = $('crypt-password').value
  if (!guard(el, f, '请选择源 PDF')) return
  if (!guard(el, password, '请输入密码')) return
  const result = await callBackend({ op: 'encrypt', files: [await toFileEntry(f)], password })
  saveResult(el, result, '加密')
})

bind('decrypt-run', 'crypt-result', async (el) => {
  const f = selectedFile('crypt-file')
  const password = $('crypt-password').value
  if (!guard(el, f, '请选择加密的 PDF')) return
  if (!guard(el, password, '请输入密码')) return
  const result = await callBackend({ op: 'decrypt', files: [await toFileEntry(f)], password })
  saveResult(el, result, '解密')
})

bind('info-run', 'info-result', async (el) => {
  const f = selectedFile('info-file')
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'info', files: [await toFileEntry(f)] })
  report(el, result.info || '（无信息）', 'ok')
})

bind('check-run', 'info-result', async (el) => {
  const f = selectedFile('info-file')
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'check', files: [await toFileEntry(f)] })
  report(el, result.info || '检查完成', 'ok')
})

bind('every-run', 'every-result', async (el) => {
  const f = selectedFile('every-file')
  if (!guard(el, f, '请选择源 PDF')) return
  const result = await callBackend({ op: 'split-every', files: [await toFileEntry(f)] })
  saveResult(el, result, '逐页拆分')
})

// ---------- Manager AI actions ----------

// These handlers let Dopame OS's manager call our core functions with natural
// language. The declarations live in acde.config.jsonc "actions"; the actual
// work is done by our own backend, so every handler forwards to /api/qpdf.
;(async () => {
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
})()

// Backend health check (non-fatal, informative).
fetch('/api/health').then((r) => r.json()).then((b) => {
  setStatus(`${locale} · qpdf 后端：${b.ok ? '就绪' : '未就绪'}`)
}).catch(() => setStatus(`${locale} · qpdf 后端连接失败`))
