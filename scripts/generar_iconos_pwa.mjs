// Genera los íconos de la PWA a partir de la gota del logo (public/gota.png).
//
//   node scripts/generar_iconos_pwa.mjs                       -> escribe en public/
//   node scripts/generar_iconos_pwa.mjs --fondo=#ffffff --salida=<carpeta>
//
// Android solo acepta PNG cuadrados del tamaño que declara el manifest. Antes
// icon-192.png e icon-512.png eran el logo horizontal de 250x80 y el celular
// los descartaba (quedaba un ícono gris con una letra).
//
//   icon-192.png / icon-512.png  "any": la gota sola sobre transparente. Es la
//                                que usa la PC y el badge de las notificaciones
//                                (Android toma solo la silueta).
//   icon-maskable-512.png        "maskable": fondo sólido y la gota dentro del
//                                círculo central del 80%, que es lo que nunca
//                                recorta el launcher (círculo, gota o squircle).
//   apple-touch-icon.png         180x180 para el iPhone, que no acepta
//                                transparencia (la pinta de negro).
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(
    process.argv.slice(2).map((a) => a.replace(/^--/, '').split('='))
);
const FONDO = args.fondo || '#0f172a'; // el theme_color del manifest
const SALIDA = args.salida || 'public';
const ORIGEN = 'public/gota.png';

// Los dos colores planos de la gota. El PNG original no tiene transparencia:
// la gota está sobre blanco, con los bordes suavizados contra el blanco.
const BLANCO = [255, 255, 255];
const COLORES = [
    [156, 185, 201], // gris
    [2, 177, 234], // celeste
];

// Saca el blanco de alrededor (y la franja blanca que separa las dos partes,
// que es parte del dibujo). Para cada pixel busca cuál de los dos colores,
// mezclado con blanco, lo explica mejor; esa proporción es la opacidad. Así
// los bordes quedan suaves en vez de dentados o con un halo blanco.
async function gotaTransparente() {
    const { data, info } = await sharp(ORIGEN)
        .flatten({ background: '#ffffff' })
        .trim({ background: '#ffffff', threshold: 10 })
        .raw()
        .toBuffer({ resolveWithObject: true });

    const salida = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0, j = 0; i < data.length; i += info.channels, j += 4) {
        const p = [data[i], data[i + 1], data[i + 2]];
        let mejor = { alfa: 0, error: Infinity };
        for (const c of COLORES) {
            const d = c.map((v, k) => v - BLANCO[k]);
            const q = p.map((v, k) => v - BLANCO[k]);
            const alfa = Math.min(1, Math.max(0, q.reduce((s, v, k) => s + v * d[k], 0) / d.reduce((s, v) => s + v * v, 0)));
            const error = q.reduce((s, v, k) => s + (v - alfa * d[k]) ** 2, 0);
            if (error < mejor.error) mejor = { alfa, error };
        }
        const alfa = mejor.alfa > 0.97 ? 1 : mejor.alfa < 0.03 ? 0 : mejor.alfa;
        for (let k = 0; k < 3; k++) {
            // "Des-mezcla" el blanco: el color real del borde, sin el blanco.
            salida[j + k] = alfa === 0 ? 0 : Math.round(Math.min(255, Math.max(0, BLANCO[k] + (p[k] - BLANCO[k]) / alfa)));
        }
        salida[j + 3] = Math.round(alfa * 255);
    }
    return sharp(salida, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

// La gota centrada en un cuadrado de `lado`, ocupando `alto` de la altura.
async function icono(gota, lado, alto, fondo) {
    const altoGota = Math.round(lado * alto);
    const g = await sharp(gota).resize({ height: altoGota, kernel: 'lanczos3' }).toBuffer({ resolveWithObject: true });
    return sharp({
        create: {
            width: lado,
            height: lado,
            channels: 4,
            background: fondo || { r: 0, g: 0, b: 0, alpha: 0 },
        },
    })
        .composite([{ input: g.data, left: Math.round((lado - g.info.width) / 2), top: Math.round((lado - g.info.height) / 2) }])
        .png({ compressionLevel: 9 });
}

const gota = await gotaTransparente();
mkdirSync(SALIDA, { recursive: true });

const iconos = [
    ['icon-192.png', 192, 0.88, null],
    ['icon-512.png', 512, 0.88, null],
    // 0.60 de alto: la gota (más alta que ancha) entra con margen en el
    // círculo del 80%.
    ['icon-maskable-512.png', 512, 0.6, FONDO],
    ['apple-touch-icon.png', 180, 0.66, FONDO],
];
for (const [nombre, lado, alto, fondo] of iconos) {
    const ruta = join(SALIDA, nombre);
    await (await icono(gota, lado, alto, fondo)).toFile(ruta);
    console.log(`${ruta}  ${lado}x${lado}`);
}
