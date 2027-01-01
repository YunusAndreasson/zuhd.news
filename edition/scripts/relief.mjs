// The terrain under every story map, made once and kept in the repository:
//   node scripts/relief.mjs path/to/GRAY_HR_SR_OB.tif
// from naturalearthdata.com, "Gray Earth with Shaded Relief and Ocean Bottom", public domain.
import sharp from 'sharp'
console.log(
  await sharp(process.argv[2], { limitInputPixels: false })
    .greyscale()
    .resize(16200, 8100)
    .webp({ quality: 62, effort: 5 })
    .toFile('assets/relief.webp'),
)
