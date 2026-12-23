'use client';

import { useState } from 'react';

// Casilla "Faltó": cuánto no entregó el proveedor de un insumo. Vacío = llegó
// todo. Guarda al salir de la casilla (o con Enter) y solo si cambió. Si no se
// pudo guardar (onSave devuelve false), vuelve a lo que estaba guardado para
// que no parezca anotado algo que no quedó. La usan el detalle del pedido y la
// pestaña Registrar de Faltantes.
export default function FaltoInput({ item, onSave, saving = false, disabled = false, width = '72px' }) {
    const guardado = item.cantidad_faltante != null ? String(item.cantidad_faltante) : '';
    const [draft, setDraft] = useState(guardado);
    // Si lo guardado cambia desde afuera, la casilla lo toma (ajuste en el render).
    const [base, setBase] = useState(guardado);
    if (base !== guardado) {
        setBase(guardado);
        setDraft(guardado);
    }

    const dirty = draft.trim().replace(',', '.') !== guardado;
    const falto = Number(item.cantidad_faltante) > 0;

    const alSalir = async () => {
        if (!dirty) return;
        const ok = await onSave(item, draft);
        if (ok === false) setDraft(guardado);
    };

    return (
        <input
            type="text"
            inputMode="decimal"
            placeholder="—"
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, ''))}
            onBlur={alSalir}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            disabled={disabled || saving}
            aria-label={`Cuánto faltó de ${item.nombre}`}
            title="Cuánto no entregó el proveedor. Vacío = llegó todo."
            style={{
                width,
                padding: '0.35rem 0.5rem',
                border: `1px solid ${falto ? '#FCA5A5' : 'var(--border-color)'}`,
                borderRadius: '6px',
                fontSize: '0.88rem',
                textAlign: 'center',
                color: falto ? 'var(--falto-fg)' : 'var(--text-main)',
                fontWeight: falto ? 700 : 400,
            }}
        />
    );
}
