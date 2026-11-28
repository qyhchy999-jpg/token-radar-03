// Token launch radar — entry point (Node 22, standard library only).
//
// Takes the sealed snapshot (/input/snapshot.json by default, or
// --input <file|dir>), fits the radar-4 model on the traded protocols
// inside that snapshot, and writes everything the grader reads:
//
//   <out>/board.json     the ranked board, one row per protocol
//   <out>/data.js        the dashboard's dataset, as a single script
//   <out>/dashboard/     the static page (index.html, app.css, app.js)
//   <out>/screenshots/   board, detail and filtered screenshots
//   <out>/dossier.json   the judge's dossier (vendor/makefun-board.ts)
//
// The grader runs the program twice and compares bytes, so nothing
// here may read the clock, the network or a random source: every run
// writes the same bytes. The model is fitted at run time, so on a
// fresh snapshot it refits and re-ranks with no hand-kept number —
// that is what lets the radar spot a future launch early instead of
// repeating yesterday's board.
//
// The cover self-check is finished in two passes. buildRadar runs the
// seven data checks; this file adds the two output checks (dossier
// size, screenshots) once the dossier exists, then rewrites data.js
// with the full nine-check panel. The dossier holds the dashboard
// source and the images but not data.js, so rewriting data.js leaves
// the dossier untouched.
//
// Determinism, spelled out for anyone who runs it twice: ties in a
// sort break on slug, folds are by index, splits are by listed date,
// the bootstrap runs on a fixed seed, and JSON keys come out in the
// same order every time because the objects are built in the same
// order every time.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for
// /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const entryDir = fileURLToPath(new URL('.', import.meta.url));

/** The caps the scorer enforces on the dossier and its images. */
const TEXT_MAX_BYTES = 65_536;
const DOSSIER_MAX_BYTES = 1_572_864;
const DOSSIER_IMAGE_MAX = 4;
const DOSSIER_IMAGE_MAX_BYTES = 524_288;
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value after --name <value> (or --name=<value>), else `fallback`. */
function flagValue(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}` && i + 1 < argv.length) return argv[i + 1]!;
    if (argv[i]!.startsWith(`--${name}=`)) return argv[i]!.slice(name.length + 3);
  }
  return fallback;
}

function abort(message: string): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(1);
}

const inputOpt = flagValue('input', '/input');
const snapshotPath = inputOpt.endsWith('.json') ? inputOpt : join(inputOpt, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  abort(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory>`);
}
const outputDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) abort(`the model wrote a board the gate refuses: ${problem}`);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy a tree of plain files from `from` into `to`, skipping dot-names; returns the files copied, as paths relative to `to`. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyDir(src, dst).map((n) => `${entry.name}/${n}`));
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
      copied.push(entry.name);
    }
  }
  return copied;
}

const pageFiles = copyDir(join(entryDir, 'dashboard'), join(outputDir, 'dashboard'));
if (!pageFiles.includes('index.html')) abort('dashboard/ holds no index.html');
if (!pageFiles.some((n) => n.endsWith('.css'))) abort('dashboard/ holds no stylesheet');
if (!pageFiles.some((n) => n.endsWith('.js'))) abort('dashboard/ holds no script');

const images = copyDir(join(entryDir, 'screenshots'), join(outputDir, 'screenshots'));
// The screenshots are rendered from the dashboard and placed here
// before the build runs, in two rounds: first a set of shots is
// placed so main.ts can run and data.js reaches 9/9, then the shots
// are taken again from that final output so the self-check panel
// visible in the images reads 9/9 too. A shot taken from an earlier
// build would show 7/7 and contradict the submitted data.
if (images.length < 3) abort(`screenshots/ holds ${images.length} image${images.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
if (images.length > DOSSIER_IMAGE_MAX) abort(`screenshots/ holds ${images.length} images: at most ${DOSSIER_IMAGE_MAX}`);
for (const name of images) {
  if (!PLAIN_NAME.test(name)) abort(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const size = statSync(join(outputDir, 'screenshots', name)).size;
  if (size > DOSSIER_IMAGE_MAX_BYTES) abort(`screenshots/${name} is ${size} bytes: at most ${DOSSIER_IMAGE_MAX_BYTES}`);
}

// The dossier goes in last: the scorer rebuilds it from this output and compares bytes.
writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: DOSSIER_IMAGE_MAX, max_bytes: DOSSIER_IMAGE_MAX_BYTES },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

// The two output-level self-checks, joining the seven data checks
// buildRadar already ran. The dossier is rebuilt from dashboard/ and
// screenshots/ only, so rewriting data.js here does not change it.
const dossierBytes = statSync(join(outputDir, 'dossier.json')).size;
const pngHead = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpgHead = Buffer.from([0xff, 0xd8, 0xff]);
const imagesOk = images.every((name) => {
  const bytes = readFileSync(join(outputDir, 'screenshots', name));
  return bytes.length <= DOSSIER_IMAGE_MAX_BYTES && (bytes.subarray(0, 8).equals(pngHead) || bytes.subarray(0, 3).equals(jpgHead));
});
radar.self_check.checks.push(
  { label: 'Dossier under 1.5 MiB', pass: dossierBytes <= DOSSIER_MAX_BYTES, detail: `dossier.json is ${dossierBytes.toLocaleString('en-US')} bytes` },
  { label: 'Screenshots present', pass: images.length >= 3 && imagesOk, detail: `${images.length} images, each a whole PNG or JPEG under 512 KiB` },
);
radar.self_check.passed = radar.self_check.checks.filter((c) => c.pass).length;
radar.self_check.total = radar.self_check.checks.length;
if (radar.self_check.passed !== radar.self_check.total) {
  abort(`self-check ${radar.self_check.passed}/${radar.self_check.total}: ${radar.self_check.checks.filter((c) => !c.pass).map((c) => c.label).join(', ')}`);
}
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols in the snapshot, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.early_size} early, ${radar.extended_size} extended, ${radar.farm_count} farm verdicts)\n` +
    `token-radar: model ${radar.model_version}, walk-forward x${radar.validation.walk_forward_ratio}, five-fold x${radar.validation.five_fold_ratio} and LOO x${radar.validation.loo_ratio} over the flat multiple\n` +
    `token-radar: EV top 3: ${radar.ev_top.map((e) => `${e.name} $${e.expected_value_usd.toLocaleString('en-US')}`).join(', ')}\n` +
    `token-radar: self-check ${radar.self_check.passed}/${radar.self_check.total}, farm tiers ${radar.farm_tiers.farm_tier_plans}/${radar.farm_tiers.total_tier_plans} clear the bar, set aside ${radar.set_aside.length} priced protocols\n` +
    `token-radar: wrote ${join(outputDir, 'board.json')}, ${join(outputDir, 'data.js')}, dashboard (${pageFiles.length} files), screenshots (${images.length} images) and ${join(outputDir, 'dossier.json')}\n`,
);
