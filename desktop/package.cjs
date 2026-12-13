const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { packager } = require('@electron/packager');
const manifest = require('./package.json');

async function build() {
  const platform = process.argv[2] ?? process.platform;
  const arch = process.argv[3] ?? process.arch;
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'chip-rl-studio-'));
  try {
    await fs.writeFile(path.join(staging, 'package.json'), JSON.stringify({
      name: manifest.name, productName: manifest.productName, version: manifest.version,
      main: manifest.main, author: manifest.author,
    }));
    await fs.copyFile(path.join(__dirname, manifest.main), path.join(staging, manifest.main));
    await fs.copyFile(path.join(__dirname, 'preload.cjs'), path.join(staging, 'preload.cjs'));
    const docs = path.join(__dirname, '..', 'docs');
    const site = path.join(staging, 'site');
    await fs.mkdir(path.join(site, 'figures'), { recursive: true });
    await fs.copyFile(path.join(docs, 'index.html'), path.join(site, 'index.html'));
    await fs.cp(path.join(docs, 'studio'), path.join(site, 'studio'), { recursive: true });
    for (const figure of ['layout_gallery.jpg', 'flow_stages.gif', 'rl_learning_vs_frozen.png']) {
      await fs.copyFile(path.join(docs, 'figures', figure), path.join(site, 'figures', figure));
    }
    const paths = await packager({
      dir: staging, platform, arch, out: path.join(__dirname, 'dist'),
      electronVersion: manifest.devDependencies.electron,
      name: manifest.productName, executableName: 'chip-rl-studio',
      asar: true, overwrite: true,
      appBundleId: 'dev.r800360.chiprl',
      appCopyright: 'Copyright Rohan Sachdeva',
      win32metadata: { FileDescription: manifest.productName, ProductName: manifest.productName },
    });
    if (paths.length === 0) throw new Error(`No package was created for ${platform}/${arch}`);
    console.log(paths.join('\n'));
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

build().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
