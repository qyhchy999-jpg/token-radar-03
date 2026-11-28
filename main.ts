// Token launch radar, entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot (from /input/snapshot.json, or --input <file|dir>),
// fits the radar-4 model on the snapshot's own traded protocols, and writes
// the entry's outputs:
//
//   /output/board.json    the ranked board, one row per protocol
//   /output/data.js       the dashboard's dataset, as one script
//   /output/dashboard/   the static page (index.html, app.css, app.js)
//   /output/screenshots/ the board, detail and filtered screenshots
//   /output/dossier.json the judge's dossier, built by vendor/makefun-board.ts
//
// The program runs twice in grading and both runs must write the same bytes:
// nothing here reads the clock, the network or a random source, so the
// outputs are byte-for-byte deterministic. The model itself is fitted at
// run time from the snapshot, so on a new snapshot it refits and re-ranks
// without any hand-kept number: that is what makes the radar find a
// future launch early instead of repeating yesterday's board.
//
// The cover self-check is assembled in two steps: the seven data checks
// come from buildRadar, and the two output checks (dossier size,
// screenshots) are added here after the dossier is written. data.js is
// then rewritten with the complete nine-check panel. The dossier does
// not contain data.js (it holds the dashboard source and the images),
// so rewriting data.js does not change the dossier.
//
// Determinism notes, for the reader who runs it twice: every sort that
// could tie breaks on slug, every fold is by index, every split is by
// listed date, the bootstrap uses a fixed seed, and the JSON is written
// with the same key order each time, because the objects are built in
// the same order each time.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** Caps the scorer enforces on the dossier and its images. */
const TEXT_MAX_BYTES = 65_536;
const DOSSIER_MAX_BYTES = 1_572_864;
const DOSSIER_IMAGE_MAX = 4;
const DOSSIER_IMAGE_MAX_BYTES = 524_288;
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value of --name <value> (or --name=<value>), else `fallback`. */
function option(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}` && i + 1 < argv.length) return argv[i + 1]!;
    if (argv[i]!.startsWith(`--${name}=`)) return argv[i]!.slice(name.length + 3);
  }
  return fallback;
}

function fail(message: string): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(1);
}

const inputArg = option('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory>`);
}
const outDir = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a directory tree of plain files into `to`, skipping dot-names; returns the files copied. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyTree(src, dst).map((n) => `${entry.name}/${n}`));
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
      copied.push(entry.name);
    }
  }
  return copied;
}

const dashboardFiles = copyTree(join(here, 'dashboard'), join(outDir, 'dashboard'));
if (!dashboardFiles.includes('index.html')) fail('dashboard/ holds no index.html');
if (!dashboardFiles.some((n) => n.endsWith('.css'))) fail('dashboard/ holds no stylesheet');
if (!dashboardFiles.some((n) => n.endsWith('.js'))) fail('dashboard/ holds no script');

const shots = copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
if (shots.length > DOSSIER_IMAGE_MAX) fail(`screenshots/ holds ${shots.length} images: at most ${DOSSIER_IMAGE_MAX}`);
for (const name of shots) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const size = statSync(join(outDir, 'screenshots', name)).size;
  if (size > DOSSIER_IMAGE_MAX_BYTES) fail(`screenshots/${name} is ${size} bytes: at most ${DOSSIER_IMAGE_MAX_BYTES}`);
}

// The dossier is written last: the scorer rebuilds it from this output and compares bytes.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: DOSSIER_IMAGE_MAX, max_bytes: DOSSIER_IMAGE_MAX_BYTES },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

// The two output-level self-checks, added to the seven data checks
// buildRadar already ran. The dossier is rebuilt from dashboard/ and
// screenshots/ only, so rewriting data.js here does not change it.
const dossierBytes = statSync(join(outDir, 'dossier.json')).size;
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpgMagic = Buffer.from([0xff, 0xd8, 0xff]);
const shotsOk = shots.every((name) => {
  const bytes = readFileSync(join(outDir, 'screenshots', name));
  return bytes.length <= DOSSIER_IMAGE_MAX_BYTES && (bytes.subarray(0, 8).equals(pngMagic) || bytes.subarray(0, 3).equals(jpgMagic));
});
radar.self_check.checks.push(
  { label: 'Dossier under 1.5 MiB', pass: dossierBytes <= DOSSIER_MAX_BYTES, detail: `dossier.json is ${dossierBytes.toLocaleString('en-US')} bytes` },
  { label: 'Screenshots present', pass: shots.length >= 3 && shotsOk, detail: `${shots.length} images, each a whole PNG or JPEG under 512 KiB` },
);
radar.self_check.passed = radar.self_check.checks.filter((c) => c.pass).length;
radar.self_check.total = radar.self_check.checks.length;
if (radar.self_check.passed !== radar.self_check.total) {
  fail(`self-check ${radar.self_check.passed}/${radar.self_check.total}: ${radar.self_check.checks.filter((c) => !c.pass).map((c) => c.label).join(', ')}`);
}
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols in the snapshot, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.early_size} early, ${radar.extended_size} extended, ${radar.farm_count} farm verdicts)\n` +
    `token-radar: model ${radar.model_version}, walk-forward x${radar.validation.walk_forward_ratio}, five-fold x${radar.validation.five_fold_ratio} and LOO x${radar.validation.loo_ratio} over the flat multiple\n` +
    `token-radar: EV top 3: ${radar.ev_top.map((e) => `${e.name} $${e.expected_value_usd.toLocaleString('en-US')}`).join(', ')}\n` +
    `token-radar: self-check ${radar.self_check.passed}/${radar.self_check.total}, farm tiers ${radar.farm_tiers.farm_tier_plans}/${radar.farm_tiers.total_tier_plans} clear the bar, set aside ${radar.set_aside.length} priced protocols\n` +
    `token-radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, dashboard (${dashboardFiles.length} files), screenshots (${shots.length} images) and ${join(outDir, 'dossier.json')}\n`,
);
