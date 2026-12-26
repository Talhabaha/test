import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Puts the script and the styles into the page, so that the build is one file that needs no server. */
function singleFile(): Plugin {
  return {
    name: 'single-file',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('index.html is missing from the build');
      let html = String(page.source);
      let script = '';
      for (const [name, file] of Object.entries(bundle)) {
        if (file === page) continue;
        if (file.type === 'chunk') script += file.code;
        else if (name.endsWith('.css')) html = html.replace('</head>', () => `<style>${file.source}</style></head>`);
        else throw new Error(`${name} was not inlined`);
        delete bundle[name];
      }
      html = html.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet"[^>]*>/, '');
      page.source = html.replace('</body>', () => `<script type="module">${script.replaceAll('</script', '<\\/script')}</script></body>`);
    },
  };
}

export default defineConfig({
  root: 'src/client',
  resolve: { alias: [{ find: /^\.\/online\.ts$/, replacement: fileURLToPath(new URL('./src/client/solo.ts', import.meta.url)) }] },
  build: { outDir: '../../dist-solo', emptyOutDir: true, assetsInlineLimit: Infinity, cssCodeSplit: false, modulePreload: false },
  plugins: [
    singleFile(),
    {
      name: 'describe',
      transformIndexHtml: (html) => html.replace('</title>', '</title>\n    <meta name="claude:search" content="A single-player test build of a survivors-like action game seen from above. The player moves with a touch joystick or the keyboard, weapons fire by themselves, and level-ups, chests and dropped powers make the character stronger until a boss arrives at ten minutes." />'),
    },
  ],
});
