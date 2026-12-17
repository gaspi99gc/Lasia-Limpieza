// Dotación por servicio (services.dotacion_equivalente) desde el operativo ya
// cargado en operativo_puestos / operativo_dias. Regla del 2026-11-17: por cada
// puesto activo titular o adicional_fijo, horas por día trabajado / 8, sumado
// por servicio. Correrlo DESPUÉS de scripts/actualizar_operativo.mjs.
//
// Uso (desde la raíz del proyecto), con una semana normal del operativo nuevo
// (sin feriados ni las fiestas):
//   node --env-file=.env.local scripts/actualizar_dotacion.mjs 2026-12-15 2026-12-21            simulación
//   node --env-file=.env.local scripts/actualizar_dotacion.mjs 2026-12-15 2026-12-21 --aplicar
//
// No toca los servicios que no están en el operativo (quedan con su valor) ni
// KEMINI depósito, OFICINA y AMC GRABACIÓN. El respaldo queda en la carpeta
// temporal del sistema (la ruta se imprime al aplicar).
import { createRequire } from 'node:module'; import path from 'node:path'; import fs from 'node:fs'; import os from 'node:os';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const { createClient } = require('@supabase/supabase-js');
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
async function all(q) { let r = [], f = 0; for (;;) { const { data, error } = await q().range(f, f + 999); if (error) throw error; r = r.concat(data); if (data.length < 1000) break; f += 1000; } return r; }
const [DESDE, HASTA] = [process.argv[2], process.argv[3]];
const APLICAR = process.argv.includes('--aplicar');
const horas = (hi, he) => { if (typeof hi !== 'number' || typeof he !== 'number') return 0; let h = he - hi; if (h <= 0) h += 24; return h > 16 ? 0 : h; };
const N = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
function reasignar(p) {
  const s = N(p.servicio_excel), d = N(p.direccion_excel);
  if (s.includes("D'ARC") && d.includes('TRIUNVIRATO 3524')) return 207;
  if (d.includes('GAINZA 8')) return 291;
  if (s.includes('ALCEMAR') && d.includes('PARQUE INDUSTRIAL QUILMES')) return 143;
  if (s.includes('IGALTEX') || d.includes('IGALTEX')) {
    if (d.includes('SARGENTO DIAZ 8194')) return 219;
    if (d.includes('ROBERTO LAGE 441')) return 220;
    if (d.includes('LAS HERAS 1639')) return 221;
    if (d.includes('LACROZE 960')) return 218;
  }
  return p.service_id;
}
const excluir = (p) => /BAJA \d|REFUERZO HASTA/.test(N(p.servicio_excel)) || /BAJA \d|REFUERZO HASTA/.test(N(p.nombre_excel));
const puestos = (await all(() => sb.from('operativo_puestos').select('id,servicio_excel,direccion_excel,nombre_excel,service_id,tipo').eq('activo', true).order('id')))
  .filter((p) => ['titular', 'adicional_fijo'].includes(p.tipo) && !excluir(p));
const dias = await all(() => sb.from('operativo_dias').select('puesto_id,fecha,hi,he').gte('fecha', DESDE).lte('fecha', HASTA).order('id'));
const porPuesto = new Map();
for (const d of dias) { const h = horas(d.hi, d.he); if (h <= 0) continue; const a = porPuesto.get(d.puesto_id) || { h: 0, d: 0 }; a.h += h; a.d++; porPuesto.set(d.puesto_id, a); }
const calc = new Map();
for (const p of puestos) { const a = porPuesto.get(p.id); if (!a) continue; const sid = reasignar(p); if (!sid) continue; calc.set(sid, (calc.get(sid) || 0) + a.h / a.d / 8); }
const svcs = await all(() => sb.from('services').select('id,name,dotacion_equivalente').order('id'));
const NOTOCAR = new Set([227, 242, 282]);   // KEMINI deposito, OFICINA, AMC GRABACION
const filas = [];
let iguales = 0;
for (const s of svcs) {
  if (NOTOCAR.has(s.id) || !calc.has(s.id)) continue;
  const nuevo = Math.round(calc.get(s.id) * 100) / 100, viejo = s.dotacion_equivalente == null ? null : Number(s.dotacion_equivalente);
  if (viejo != null && Math.abs(nuevo - viejo) < 0.01) { iguales++; continue; }
  filas.push({ id: s.id, name: s.name, viejo, nuevo, dif: viejo == null ? null : Math.round((nuevo - viejo) * 100) / 100 });
}
const sinCalc = svcs.filter((s) => Number(s.dotacion_equivalente) > 0 && !calc.has(s.id) && !NOTOCAR.has(s.id));
console.log(`Ventana ${DESDE}..${HASTA} | servicios calculados ${calc.size} | iguales ${iguales} | cambian ${filas.length}`);
filas.sort((a, b) => Math.abs(b.dif ?? 99) - Math.abs(a.dif ?? 99));
console.table(filas);
console.log('Con dotacion cargada pero fuera del operativo (no se tocan):', sinCalc.map((s) => `${s.id} ${s.name} (${s.dotacion_equivalente})`));
if (APLICAR) {
  const bk = path.join(os.tmpdir(), `backup_dotacion_${new Date().toISOString().slice(0, 10)}.json`); console.log('Respaldo:', bk); fs.writeFileSync(bk, JSON.stringify(svcs.map(({ id, dotacion_equivalente }) => ({ id, dotacion_equivalente })), null, 1));
  for (const f of filas) { const { error } = await sb.from('services').update({ dotacion_equivalente: f.nuevo }).eq('id', f.id); if (error) throw error; }
  console.log(`APLICADO: ${filas.length} servicios`);
}
