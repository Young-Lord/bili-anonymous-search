/**
 * wbi 签名密钥管理。
 * 密钥从 nav 接口的 wbi_img 字段获取（未登录也会返回），并做缓存与并发去重。
 */

export interface WbiKeys {
  imgKey: string
  subKey: string
}

const NAV_URL = 'https://api.bilibili.com/x/web-interface/nav'
// 密钥有效期（B 站会定期轮换）
const KEY_TTL_MS = 30 * 60 * 1000
// 获取失败后的最小重试间隔，避免失败时频繁请求 nav
const RETRY_GAP_MS = 30 * 1000

let cachedKeys: WbiKeys | null = null
let lastFetchedAt = 0
let pendingFetch: Promise<WbiKeys | null> | null = null

// 从形如 https://i0.hdslb.com/bfs/wbi/xxx.png 的 URL 中提取密钥
function extractKey(keyUrl: string): string {
  return keyUrl.slice(keyUrl.lastIndexOf('/') + 1, keyUrl.lastIndexOf('.'))
}

async function fetchKeys(originalFetch: typeof fetch): Promise<WbiKeys | null> {
  let keys: WbiKeys | null = null
  try {
    // 匿名拉取 nav 获取密钥；走原始 fetch 避免经过自身的拦截逻辑
    const response = await originalFetch(NAV_URL, { credentials: 'omit', cache: 'no-store' })
    const json = await response.json()
    const wbi = json?.data?.wbi_img
    if (wbi?.img_url && wbi?.sub_url) {
      keys = { imgKey: extractKey(wbi.img_url), subKey: extractKey(wbi.sub_url) }
    }
  } catch {
    // 网络异常等场景忽略，走下面的 localStorage 兜底
  }
  if (!keys) {
    // B 站前端可能把密钥 URL 缓存到 localStorage
    const imgUrl = localStorage.getItem('wbi_img_url')
    const subUrl = localStorage.getItem('wbi_sub_url')
    if (imgUrl && subUrl) {
      keys = { imgKey: extractKey(imgUrl), subKey: extractKey(subUrl) }
    }
  }
  cachedKeys = keys
  lastFetchedAt = Date.now()
  return keys
}

/** 同步读取缓存中仍有效的密钥（供 XHR 拦截在 send 前同步使用） */
export function getCachedKeys(): WbiKeys | null {
  if (cachedKeys && Date.now() - lastFetchedAt < KEY_TTL_MS) return cachedKeys
  return null
}

/** 异步确保拿到可用密钥：缓存有效直接返回，否则拉取一次（并发去重） */
export function ensureWbiKeys(originalFetch: typeof fetch): Promise<WbiKeys | null> {
  if (getCachedKeys()) return Promise.resolve(cachedKeys)
  if (!cachedKeys && Date.now() - lastFetchedAt < RETRY_GAP_MS) return Promise.resolve(null)
  if (!pendingFetch) {
    pendingFetch = fetchKeys(originalFetch).finally(() => {
      pendingFetch = null
    })
  }
  return pendingFetch
}

/** 预热密钥：页面加载时立即拉取一次，让后续搜索请求无需等待 */
export function warmUpWbiKeys(originalFetch: typeof fetch): void {
  void ensureWbiKeys(originalFetch)
}
