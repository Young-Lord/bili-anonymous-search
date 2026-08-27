import { ensureWbiKeys, getCachedKeys, warmUpWbiKeys, type WbiKeys } from './keys'
import { encWbi } from './wbi'

/**
 * 仅拦截这两个搜索接口，让它们按"未登录"状态请求：
 * - 去掉请求携带的所有 Cookie（fetch 用 credentials=omit，xhr 用 withCredentials=false）
 * - 保留 buvid3/buvid4 设备标识（改以 query 参数传递，避免被当作全新匿名设备触发风控）
 * - 改动参数后重新生成 wbi 签名
 */

const SEARCH_API_PATHS = ['/x/web-interface/wbi/search/all/v2', '/x/web-interface/wbi/search/type']

function isSearchApi(url: string): boolean {
  return SEARCH_API_PATHS.some((path) => url.includes(path))
}

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  return match ? decodeURIComponent(match[1]) : null
}

function normalizeUrl(rawUrl: string): string {
  return rawUrl.startsWith('//') ? location.protocol + rawUrl : rawUrl
}

function addDeviceParams(url: URL): void {
  const buvid3 = getCookie('buvid3')
  const buvid4 = getCookie('buvid4')
  if (buvid3) url.searchParams.set('buvid3', buvid3)
  if (buvid4) url.searchParams.set('buvid4', buvid4)
}

function resignUrl(url: URL, keys: WbiKeys): string {
  url.searchParams.delete('w_rid')
  url.searchParams.delete('wts')
  const params: Record<string, string> = {}
  url.searchParams.forEach((value, key) => {
    params[key] = value
  })
  const query = encWbi(params, keys.imgKey, keys.subKey)
  return `${url.origin}${url.pathname}?${query}`
}

/** 使用已缓存的密钥同步构造匿名 URL；拿不到密钥时返回 null（调用方保持原 URL 只做凭证处理） */
function buildAnonymousUrlSync(rawUrl: string, keys: WbiKeys): string | null {
  try {
    const url = new URL(normalizeUrl(rawUrl))
    addDeviceParams(url)
    return resignUrl(url, keys)
  } catch {
    return null
  }
}

/** 异步构造匿名 URL：确保密钥可用后重签 */
async function buildAnonymousUrl(rawUrl: string, originalFetch: typeof fetch): Promise<string | null> {
  const keys = await ensureWbiKeys(originalFetch)
  return keys ? buildAnonymousUrlSync(rawUrl, keys) : null
}

// 记录被标记为"匿名化"的 XHR 实例
const anonXhr = new WeakSet<XMLHttpRequest>()

export function installInterceptors(): void {
  // 避免在 iframe 中重复执行
  if (window.top !== window.self) return

  const originalFetch = window.fetch.bind(window)
  const originalOpen = XMLHttpRequest.prototype.open
  const originalSend = XMLHttpRequest.prototype.send

  // 预热密钥，让首次搜索请求无需等待 nav 返回
  warmUpWbiKeys(originalFetch)

  // ---- fetch 拦截 ----
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (typeof rawUrl !== 'string' || !isSearchApi(rawUrl)) {
      return originalFetch(input, init)
    }
    const method = (input instanceof Request ? input.method : (init?.method ?? 'GET')).toUpperCase()
    if (method !== 'GET') {
      return originalFetch(input, init)
    }

    const anonymousUrl = await buildAnonymousUrl(rawUrl, originalFetch)
    const requestInit: RequestInit = { ...(init ?? {}), credentials: 'omit' }
    if (input instanceof Request) {
      // 从 Request 对象构造时保留其请求头/方法，仅替换 URL 与凭证模式
      return originalFetch(new Request(anonymousUrl ?? input, requestInit))
    }
    return originalFetch(anonymousUrl ?? rawUrl, requestInit)
  }) as typeof fetch

  // ---- XHR 拦截 ----
  // open 时同步改写 URL（密钥已缓存时），send 时强制跨域不带 Cookie
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    user?: string | null,
    password?: string | null,
  ) {
    const urlString = typeof url === 'string' ? url : url.toString()
    if (urlString && method.toUpperCase() === 'GET' && isSearchApi(urlString)) {
      anonXhr.add(this)
      const keys = getCachedKeys()
      if (keys) {
        const anonymousUrl = buildAnonymousUrlSync(urlString, keys)
        if (anonymousUrl) {
          return originalOpen.call(this, method, anonymousUrl, async ?? true, user, password)
        }
      }
    }
    return originalOpen.call(this, method, url, async ?? true, user, password)
  }

  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...args: Parameters<XMLHttpRequest['send']>) {
    if (anonXhr.has(this)) {
      // 跨域 XHR 仅在 withCredentials=true 时才携带 Cookie，置 false 即匿名
      this.withCredentials = false
    }
    return originalSend.apply(this, args)
  }
}
