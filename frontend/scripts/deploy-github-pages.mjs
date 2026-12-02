// Builds the website and publishes it to GitHub Pages (the `gh-pages` branch of this repository).
//
//   cd frontend && npm run deploy
//
// The site is served at https://<account>.github.io/<repository>/, so it is built
// with that folder as its base address. The build uses frontend/.env (Supabase
// address and publishable key; both are meant to be public in a browser app).
import { execFileSync } from 'node:child_process'
import { copyFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const frontend = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../.pages-dist/', import.meta.url))
const git = (args, cwd = frontend) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

const remote = git(['remote', 'get-url', 'origin'])
const repository = remote.replace(/\.git$/, '').split('/').pop()
const base = `/${repository}/`
console.log(`Building for ${base} ...`)

process.chdir(frontend)
await build({ base, logLevel: 'warn', build: { outDir, emptyOutDir: true } })
// GitHub Pages shows 404.html for addresses it has no file for (such as /shop or
// /product/...). Serving the app there lets the app open the right page itself.
copyFileSync(`${outDir}index.html`, `${outDir}404.html`)
writeFileSync(`${outDir}.nojekyll`, '')

console.log('Publishing to the gh-pages branch ...')
rmSync(`${outDir}.git`, { recursive: true, force: true })
git(['init', '-q', '-b', 'gh-pages'], outDir)
git(['config', 'user.name', git(['config', 'user.name'])], outDir)
git(['config', 'user.email', git(['config', 'user.email'])], outDir)
git(['add', '-A'], outDir)
git(['commit', '-q', '-m', `Publish website (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`], outDir)
git(['push', '-q', '--force', remote, 'gh-pages'], outDir)
rmSync(`${outDir}.git`, { recursive: true, force: true })
console.log('Published. GitHub needs a minute or two to show the new version.')
