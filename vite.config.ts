import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import monkey from 'vite-plugin-monkey'
import packageJSON from './package.json'

export default defineConfig(({ mode }) => {
  // 最终产物是否压缩
  const isMinify = mode === 'minify'
  const fileExt = isMinify ? '.min.user.js' : '.user.js'

  return {
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      minify: isMinify,
      // 覆盖而不是删除产物，便于脚本管理器热更新调试
      emptyOutDir: false,
    },
    plugins: [
      monkey({
        entry: 'src/main.ts',
        userscript: {
          name: 'B站搜索匿名化',
          version: packageJSON.version,
          author: 'LY',
          description:
            '让 B 站搜索接口按未登录状态请求，去除搜索结果个性化。仅拦截综合搜索与分类搜索两个 API，保留 buvid 设备标识并重签 wbi。',
          match: ['https://www.bilibili.com/*', 'https://search.bilibili.com/*'],
          'run-at': 'document-start',
          grant: 'none',
          noframes: true,
        },
        build: {
          fileName: `bili-anonymous-search${fileExt}`,
        },
      }),
    ],
  }
})
