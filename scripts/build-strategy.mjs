// node scripts/build-strategy.mjs builds a portable guide from the checked-in thumbnails.
// Add --refresh-portraits after replacing champion art. Only that step needs FFmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const portraits = join(root, 'src/strategy/portraits');
const original = join(root, 'public/game/images/portraits');
const names = readdirSync(original).filter(name => name.endsWith('.png')).map(name => name.slice(0, -4));
if (names.length !== 24) throw new Error('Expected the 24 original champion portraits.');

if (process.argv.includes('--refresh-portraits')) {
    const featured = new Set(['hissssa', 'stamm', 'chani', 'wuuf']);
    mkdirSync(portraits, { recursive: true });
    for (const name of names) {
        const size = featured.has(name) ? 512 : 128;
        const image = execFileSync('ffmpeg', [
            '-v', 'error', '-i', join(original, name + '.png'), '-frames:v', '1',
            '-vf', 'scale=' + size + ':' + size + ':flags=lanczos', '-pix_fmt', 'yuva420p',
            '-c:v', 'libwebp', '-quality', '86', '-f', 'webp', 'pipe:1',
        ], { windowsHide: true });
        writeFileSync(join(portraits, name + '.webp'), image);
    }
}

// Compile the same component and asset imports as the Vite page. Inline the
// bootstrap module, images and stylesheet so the HTML can be moved by itself.
const { output } = await build({
    root, configFile: false, publicDir: false, logLevel: 'warn',
    esbuild: { jsx: 'automatic' },
    build: {
        write: false, target: 'es2022', cssCodeSplit: false, modulePreload: false,
        rollupOptions: {
            input: join(root, 'src/strategy/guide.tsx'),
            output: { format: 'iife', inlineDynamicImports: true, exports: 'none' },
            preserveEntrySignatures: false,
        },
    },
});
const script = output.find(file => file.type === 'chunk' && file.isEntry);
const style = output.find(file => file.fileName.endsWith('.css'));
if (!script || !style || output.length !== 2) throw new Error('The guide requires a self-contained JS and CSS bundle.');
const page = readFileSync(join(root, 'strategy.html'), 'utf8')
    .replace('/favicon.png', 'data:image/png;base64,' + readFileSync(join(root, 'public/favicon.png'), 'base64'))
    .replace('</head>', () => '<style>' + style.source + '</style></head>')
    .replace(/<script type="module".*?<\/script>/, () => '<script>' + script.code.replaceAll('</script', '<\\/script') + '</script>');
for (const name of names) {
    const bytes = readFileSync(join(portraits, name + '.webp'));
    if (!page.includes(bytes.toString('base64'))) throw new Error('Missing embedded portrait for ' + name);
}
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/DM-Strategy.html'), page);
console.log('dist/DM-Strategy.html', Buffer.byteLength(page), 'bytes,', names.length, 'embedded portraits');
