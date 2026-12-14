import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";

const release = "v0.3.0";
const archive = `Xialifornia-Playtest-${release}`;
const url = `https://github.com/6Yolo6/Xialifornia/releases/download/${release}/${archive}.zip`;
const sha256 = "3e946d6f9c253e2316968fd93d9de59e1601713d1b595a80e91db9112e48cd0a";
const directory = new URL("../public/data/", import.meta.url);
const files = ["city.json", "height.bin", "landcover.bin", "roads.bin", "buildings.bin", "districts.bin", "ground.jpg"];
const missing = files.filter(name => !statSync(new URL(name, directory), { throwIfNoEntry: false })?.size);

if (missing.length) {
  console.log(`Fetching ${missing.length} missing map files from ${release}...`);
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Map download failed: HTTP ${response.status} from ${url}`);
  const zip = new Uint8Array(await response.arrayBuffer());
  if (createHash("sha256").update(zip).digest("hex") !== sha256) {
    throw new Error(`Map archive SHA-256 mismatch for ${release}`);
  }

  const paths = files.map(name => `${archive}/www/data/${name}`);
  const contents = unzipSync(zip, { filter: entry => paths.includes(entry.name) });
  for (const name of files) {
    const bytes = contents[`${archive}/www/data/${name}`];
    if (!bytes?.length) throw new Error(`Missing ${name} in ${archive}.zip`);
    if (!missing.includes(name) && !readFileSync(new URL(name, directory)).equals(bytes)) {
      throw new Error(`Local ${name} differs from ${release}. Refusing to mix map versions.`);
    }
  }

  mkdirSync(directory, { recursive: true });
  for (const name of missing) {
    writeFileSync(new URL(name, directory), contents[`${archive}/www/data/${name}`]);
  }
}
console.log(`Map ready (${files.length} files).`);
