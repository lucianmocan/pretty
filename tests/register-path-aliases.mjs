import { registerHooks } from 'node:module'

const projectRoot = new URL('../', import.meta.url)

// Match the @/* mapping in tsconfig.json for the native Node test runner.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      return nextResolve(new URL(`./${specifier.slice(2)}`, projectRoot).href, context)
    }
    return nextResolve(specifier, context)
  },
})
