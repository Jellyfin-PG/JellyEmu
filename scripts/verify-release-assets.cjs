const fs = require('node:fs');
const path = require('node:path');

const [artifact, dist] = process.argv.slice(2);
if (!artifact || !dist) throw new Error('Provide the published DLL and generated frontend directory');
const bytes = fs.readFileSync(artifact);
const entries = [
  'jellyemu.player.bundle.js',
  'jellyemu.index.bundle.css',
  'jellyemu.injection.bundle.js',
  'jellyemu.config.bundle.js'
];
function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const name = path.join(directory, entry.name);
    return entry.isDirectory() ? files(name) : [path.relative(dist, name)];
  });
}
const generated = files(dist);
for (const entry of entries) {
  if (!generated.includes(entry)) throw new Error(`Frontend build is missing ${entry}`);
}
for (const entry of generated) {
  const name = `JellyEmu.Web.dist.${entry.split(path.sep).join('.')}`;
  if (!bytes.includes(Buffer.from(name))) throw new Error(`Published plugin is missing ${name}`);
}
console.log(`Published plugin contains ${generated.length} frontend assets`);
