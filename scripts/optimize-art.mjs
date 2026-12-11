import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const RAW_DIR = path.resolve('raw-art');
const OUT_DIR = path.resolve('public', 'img');
fs.mkdirSync(OUT_DIR, { recursive: true });

const ITEMS = [
  { name: 'wave-hero', src: 'wave-hero.jpg', maxW: 1600, q: 78, tone: 'white' },
  { name: 'split-crest', src: 'split-crest.jpg', maxW: 1600, q: 78, tone: 'white' },
  { name: 'vacuum-abyss', src: 'vacuum-abyss.jpg', maxW: 1600, q: 80, tone: 'dark' },
];

async function run() {
  let totalBytes = 0;
  for (const item of ITEMS) {
    const src = path.join(RAW_DIR, item.src);
    if (!fs.existsSync(src)) {
      console.warn(`Missing ${src}`);
      continue;
    }
    const outLg = path.join(OUT_DIR, `${item.name}.webp`);
    const outSm = path.join(OUT_DIR, `${item.name}-sm.webp`);

    const makePipe = (w) => {
      let p = sharp(src).resize({ width: w, withoutEnlargement: true });
      if (item.tone === 'white') {
        // Ensure crisp cool-neutral gallery white (no warm paper yellow tint)
        p = p.grayscale().linear(1.06, -6);
      }
      return p;
    };

    await makePipe(item.maxW).webp({ quality: item.q, effort: 6 }).toFile(outLg);
    await makePipe(960).webp({ quality: 74, effort: 6 }).toFile(outSm);

    const szLg = fs.statSync(outLg).size;
    const szSm = fs.statSync(outSm).size;
    totalBytes += szLg;
    console.log(`${item.name}.webp: ${(szLg / 1024).toFixed(1)} KB | -sm: ${(szSm / 1024).toFixed(1)} KB`);
  }

  // Synthesize still-water.webp as the daylight mirror counterpart of vacuum-abyss.jpg:
  // Inverted concentric ripple on calm horizontal water, graded to crisp gallery white (#FAFAFA) + sumi ink
  const vacSrc = path.join(RAW_DIR, 'vacuum-abyss.jpg');
  if (fs.existsSync(vacSrc)) {
    const makeStill = (w) =>
      sharp(vacSrc)
        .resize({ width: w, withoutEnlargement: true })
        .grayscale()
        .negate({ alpha: false })
        .linear(1.22, -48); // lifts dark void to crisp #FAFAFA while deepening silver ripple to sumi black ink

    const outLg = path.join(OUT_DIR, 'still-water.webp');
    const outSm = path.join(OUT_DIR, 'still-water-sm.webp');
    await makeStill(1600).webp({ quality: 78, effort: 6 }).toFile(outLg);
    await makeStill(960).webp({ quality: 74, effort: 6 }).toFile(outSm);

    const szLg = fs.statSync(outLg).size;
    const szSm = fs.statSync(outSm).size;
    totalBytes += szLg;
    console.log(`still-water.webp: ${(szLg / 1024).toFixed(1)} KB | -sm: ${(szSm / 1024).toFixed(1)} KB`);
  }

  console.log(`Total desktop WebP weight (all 4 paintings): ${(totalBytes / 1024).toFixed(1)} KB`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
