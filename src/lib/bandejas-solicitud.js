// Las dos bandejas de RRHH en la Solicitud de Personal (2026-12-01).
//
// En RRHH trabajan de dos maneras y reparten los pedidos para no cargar a una
// sola persona: la jefa operativa elige al crear la solicitud si va a la
// bandeja principal (la mayoría) o a la segunda. No es privacidad: todos ven
// todo. Lo que cambia es la pestaña donde aparece y a quién le sale "Nota
// nueva".
//
// Los nombres de cada bandeja y quiénes están en cada una viven en la tabla
// staff_request_bandejas (el repo es público). Si falta, se usan nombres de
// respaldo y nadie es miembro.
// Sin imports de framework, para que lo usen la API, la pantalla y `npm test`.
import { notaNueva } from './nota-solicitud.js';

export const CLAVES = ['principal', 'segunda'];
const RESPALDO = { principal: 'RRHH', segunda: 'Segunda bandeja' };

export function limpiarBandeja(v) {
    return v === 'segunda' ? 'segunda' : 'principal';
}

// Las solicitudes de antes de la columna son de la principal.
export function bandejaDe(r) {
    return limpiarBandeja(r?.bandeja);
}

// filas: lo que hay en staff_request_bandejas ({clave, nombre, miembros}).
// mia: la bandeja de la que es miembro quien pregunta (por su id de app_users).
export function armarBandejas(filas, appUserId) {
    const porClave = new Map((Array.isArray(filas) ? filas : []).map(f => [f?.clave, f]));
    const bandejas = CLAVES.map(clave => ({
        clave,
        nombre: (typeof porClave.get(clave)?.nombre === 'string' && porClave.get(clave).nombre.trim()) || RESPALDO[clave],
    }));
    const mia = appUserId
        ? CLAVES.find(clave => (porClave.get(clave)?.miembros || []).includes(appUserId)) || null
        : null;
    return { bandejas, mia };
}

// La nota la marca como leída solo alguien de la bandeja de esa solicitud.
export function puedeMarcarNota(filas, solicitud, appUserId) {
    return !!appUserId && armarBandejas(filas, appUserId).mia === bandejaDe(solicitud);
}

// Solicitudes y Vacaciones son de la principal; la pestaña de la segunda junta
// todo lo suyo (las de vacaciones también).
export function dePestana(solicitudes, pestana) {
    const rs = solicitudes || [];
    if (pestana === 'segunda') return rs.filter(r => bandejaDe(r) === 'segunda');
    if (pestana === 'solicitudes' || pestana === 'vacaciones') {
        const vac = pestana === 'vacaciones';
        return rs.filter(r => bandejaDe(r) === 'principal' && !!r.por_vacaciones === vac);
    }
    return [];
}

export function pestanaDe(r) {
    if (bandejaDe(r) === 'segunda') return 'segunda';
    return r?.por_vacaciones ? 'vacaciones' : 'solicitudes';
}

// "Nota nueva" para quien mira: solo si es de su bandeja.
export function notaNuevaPara(r, mia) {
    return !!mia && bandejaDe(r) === mia && notaNueva(r);
}
