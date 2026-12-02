// Ícono de la PWA en Android (2026-12-02). Al agregar la app a la pantalla de
// inicio aparecía un ícono gris con una letra, por dos causas:
//   1. El middleware interceptaba /manifest.json y los íconos. Chrome los pide
//      SIN cookie, así que recibía el redirect al login (HTML) en vez del JSON
//      y del PNG.
//   2. icon-192.png e icon-512.png eran en realidad el logo horizontal de
//      250x80: Android descarta íconos que no son cuadrados ni del tamaño que
//      declaran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { unstable_doesMiddlewareMatch } = require('next/experimental/testing/server');
const sharp = require('sharp');

const raiz = new URL('../', import.meta.url);
const publico = (ruta) => fileURLToPath(new URL('public' + ruta, raiz));

// middleware.js importa con el alias '@/', que node --test no resuelve: se
// toma el matcher del texto del archivo, que es lo único que interesa acá.
function configDelMiddleware() {
    const fuente = readFileSync(new URL('src/middleware.js', raiz), 'utf8');
    const m = fuente.match(/matcher:\s*(\[[\s\S]*?\])\s*,?\s*\n\s*\}/);
    assert.ok(m, 'no se encontró el matcher en src/middleware.js');
    return { matcher: new Function(`return ${m[1]}`)() };
}

const pasaPorMiddleware = (url) =>
    unstable_doesMiddlewareMatch({ config: configDelMiddleware(), url });

test('el manifest, los íconos y el service worker NO pasan por el middleware', () => {
    for (const url of [
        '/manifest.json',
        '/manifest.webmanifest',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-512.png',
        '/apple-touch-icon.png',
        '/favicon.ico',
        '/favicon.png',
        '/sw.js',
        '/icons/cualquiera.png',
        '/icon',
        '/apple-icon',
        '/branding/logo-lasia-limpieza.png',
        '/next.svg',
        '/_next/static/chunks/main.js',
        '/_next/image?url=%2Fgota.png&w=64&q=75',
    ]) {
        assert.equal(pasaPorMiddleware(url), false, `${url} no debería pasar por el middleware`);
    }
});

test('las pantallas y la API SIGUEN pasando por el middleware', () => {
    for (const url of ['/', '/login', '/rrhh', '/operativo', '/api/employees', '/api/auth/login', '/api/cron/avisos']) {
        assert.equal(pasaPorMiddleware(url), true, `${url} tiene que seguir controlado`);
    }
});

const manifest = JSON.parse(readFileSync(publico('/manifest.json'), 'utf8'));

test('el manifest tiene lo que pide Android para instalar la app', () => {
    assert.equal(manifest.short_name, 'LASIA');
    assert.ok(manifest.name);
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.display, 'standalone');
    assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
    assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);

    const hay = (tam, purpose) =>
        manifest.icons.some((i) => i.sizes === tam && i.type === 'image/png' && (i.purpose || 'any') === purpose);
    assert.ok(hay('192x192', 'any'), 'falta PNG 192x192 any');
    assert.ok(hay('512x512', 'any'), 'falta PNG 512x512 any');
    assert.ok(hay('512x512', 'maskable'), 'falta PNG 512x512 maskable');
});

test('cada ícono del manifest existe y es un PNG cuadrado del tamaño que declara', async () => {
    for (const icono of manifest.icons) {
        const archivo = publico(icono.src);
        assert.ok(existsSync(archivo), `${icono.src} no existe en /public`);
        const meta = await sharp(archivo).metadata();
        assert.equal(meta.format, 'png', `${icono.src} no es PNG`);
        assert.equal(`${meta.width}x${meta.height}`, icono.sizes, `${icono.src} no mide lo que declara`);
    }
});

test('el maskable tiene fondo sólido (Android lo recorta en círculo o en gota)', async () => {
    const maskable = manifest.icons.find((i) => i.purpose === 'maskable');
    const { data, info } = await sharp(publico(maskable.src)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alfa = (x, y) => data[(y * info.width + x) * info.channels + 3];
    const ult = info.width - 1;
    for (const [x, y] of [[0, 0], [ult, 0], [0, ult], [ult, ult]]) {
        assert.equal(alfa(x, y), 255, `la esquina ${x},${y} del maskable es transparente`);
    }
});

test('el apple-touch-icon es de 180x180 y el layout lo usa', async () => {
    const layout = readFileSync(new URL('src/app/layout.js', raiz), 'utf8');
    assert.match(layout, /apple:\s*'\/apple-touch-icon\.png'/);
    const meta = await sharp(publico('/apple-touch-icon.png')).metadata();
    assert.equal(`${meta.width}x${meta.height}`, '180x180');
});
