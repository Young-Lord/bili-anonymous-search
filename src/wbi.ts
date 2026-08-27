/**
 * Bilibili wbi 签名算法。
 * 参考：https://github.com/SocialSisterYi/bilibili-API-collect/blob/master/docs/misc/sign/wbi.md
 */

const mixinKeyEncTab = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41,
  13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34,
  44, 52,
]

// 对 imgKey 和 subKey 拼接结果进行字符顺序打乱编码
function getMixinKey(orig: string): string {
  return mixinKeyEncTab.map((n) => orig[n]).join('').slice(0, 32)
}

/** 标准 MD5 实现（小端字节序输出），避免引入第三方库 */
function md5(input: string): string {
  const rotateLeft = (value: number, shift: number): number => (value << shift) | (value >>> (32 - shift))
  const addUnsigned = (left: number, right: number): number => (left + right) >>> 0

  const utf8Encode = (str: string): number[] => {
    const bytes: number[] = []
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i)
      if (code < 128) bytes.push(code)
      else if (code < 2048) bytes.push((code >> 6) | 192, (code & 63) | 128)
      else if ((code & 0xfc00) === 0xd800 && i + 1 < str.length && (str.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        code = 0x10000 + ((code & 0x3ff) << 10) + (str.charCodeAt(++i) & 0x3ff)
        bytes.push((code >> 18) | 240, ((code >> 12) & 63) | 128, ((code >> 6) & 63) | 128, (code & 63) | 128)
      } else {
        bytes.push((code >> 12) | 224, ((code >> 6) & 63) | 128, (code & 63) | 128)
      }
    }
    return bytes
  }

  const bytes = utf8Encode(input)
  const bitLength = bytes.length * 8
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  for (let i = 0; i < 8; i++) bytes.push(Math.floor(bitLength / 2 ** (8 * i)) % 256)

  const shiftTable = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ]
  const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476

  const toWords = (chunk: number[]): number[] => {
    const words: number[] = []
    for (let i = 0; i < 64; i += 4) {
      words.push((chunk[i] | (chunk[i + 1] << 8) | (chunk[i + 2] << 16) | (chunk[i + 3] << 24)) >>> 0)
    }
    return words
  }

  for (let offset = 0; offset < bytes.length; offset += 64) {
    const message = toWords(bytes.slice(offset, offset + 64))
    let a = a0
    let b = b0
    let c = c0
    let d = d0
    for (let i = 0; i < 64; i++) {
      let f: number
      let g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) % 16
      }
      f = (f + a + constants[i] + message[g]) >>> 0
      const temp = d
      d = c
      c = b
      b = (b + rotateLeft(f, shiftTable[i])) >>> 0
      a = temp
    }
    a0 = addUnsigned(a0, a)
    b0 = addUnsigned(b0, b)
    c0 = addUnsigned(c0, c)
    d0 = addUnsigned(d0, d)
  }

  const toLittleEndianHex = (value: number): string =>
    [0, 8, 16, 24].map((shift) => ((value >> shift) & 0xff).toString(16).padStart(2, '0')).join('')
  return toLittleEndianHex(a0) + toLittleEndianHex(b0) + toLittleEndianHex(c0) + toLittleEndianHex(d0)
}

/**
 * 为请求参数生成 wbi 签名后的完整 query 字符串（含 wts 与 w_rid）。
 * @param params 请求参数，会被原地写入 wts 字段
 */
export function encWbi(params: Record<string, string>, imgKey: string, subKey: string): string {
  const mixinKey = getMixinKey(imgKey + subKey)
  const currTime = Math.round(Date.now() / 1000)
  const chrFilter = /[!'()*]/g

  Object.assign(params, { wts: currTime })
  // 按 key 排序后拼接，过滤掉 value 中的 "!'()*" 字符
  const query = Object.keys(params)
    .sort()
    .map((key) => {
      const value = params[key].toString().replace(chrFilter, '')
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
    })
    .join('&')

  const wbiSign = md5(query + mixinKey)
  return `${query}&w_rid=${wbiSign}`
}
