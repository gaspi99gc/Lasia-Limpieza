'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import MainLayout from '@/components/MainLayout';
import SearchableSelect from '@/components/SearchableSelect';
import TextoConMails from '@/components/TextoConMails';
import { notify } from '@/lib/toast';
import { getSessionUser } from '@/lib/session';
import { buscarClientes } from '@/lib/clientes';

// Clientes (2026-12-02): el Excel de contactos de Compras pasado a la app, con
// las mismas columnas y texto libre para que se siga manejando igual. Cada
// cliente tiene sus servicios, y el detalle de cada servicio muestra su
// cliente. Editan Compras y el admin; la jefa operativa y Operaciones
// consultan. No se vuelve a subir el Excel: se edita acá.

const ROLES_EDITAN = ['admin', 'purchases'];
const VACIO = { nombre: '', contacto: '', contacto_2: '', mails: '', cuit: '', direccion: '', service_ids: [] };
const fieldLabel = { display: 'flex', flexDirection: 'column', gap: '0.3rem', margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 };
const input = { margin: 0, fontWeight: 'normal', width: '100%', boxSizing: 'border-box' };
const texto = { whiteSpace: 'pre-line', overflowWrap: 'anywhere' };

export default function ClientesPage() {
    const [datos, setDatos] = useState({ clientes: [], servicios: [] });
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState('');
    const [busqueda, setBusqueda] = useState('');
    const [puedeEditar, setPuedeEditar] = useState(false);
    const [form, setForm] = useState(null); // null = cerrado; con id = editar
    const [guardando, setGuardando] = useState(false);

    useEffect(() => { setPuedeEditar(ROLES_EDITAN.includes(getSessionUser()?.role)); }, []);

    const cargar = useCallback(async () => {
        try {
            const res = await fetch('/api/clients', { credentials: 'include', cache: 'no-store' });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'No se pudieron cargar los clientes.');
            setDatos(json);
            setError('');
        } catch (e) {
            setError(e.message || 'Error de red.');
        } finally {
            setCargando(false);
        }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const visibles = useMemo(() => buscarClientes(datos.clientes, busqueda), [datos.clientes, busqueda]);
    const sinCliente = useMemo(() => datos.servicios.filter((s) => s.client_id == null).length, [datos.servicios]);

    const abrir = (c) => setForm(c
        ? { id: c.id, ...Object.fromEntries(Object.keys(VACIO).map((k) => [k, c[k] ?? ''])), service_ids: c.servicios.map((s) => s.id) }
        : { ...VACIO });
    const cerrar = () => { if (!guardando) setForm(null); };

    const guardar = async () => {
        if (!form.nombre.trim()) { notify.error('Poné el nombre del cliente.'); return; }
        setGuardando(true);
        try {
            const res = await fetch(form.id ? `/api/clients/${form.id}` : '/api/clients', {
                method: form.id ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(form),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || 'No se pudo guardar.');
            notify.success(form.id ? 'Cliente guardado' : 'Cliente creado');
            setForm(null);
            cargar();
        } catch (e) {
            notify.error(e.message || 'Error de red.');
        } finally {
            setGuardando(false);
        }
    };

    const borrar = async () => {
        const n = form.service_ids.length;
        if (!confirm(`¿Borrar ${form.nombre}?${n ? `\n\n${n === 1 ? 'Su servicio queda' : `Sus ${n} servicios quedan`} sin cliente.` : ''}`)) return;
        setGuardando(true);
        try {
            const res = await fetch(`/api/clients/${form.id}`, { method: 'DELETE', credentials: 'include' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(json.error || 'No se pudo borrar.');
            notify.success('Cliente borrado');
            setForm(null);
            cargar();
        } catch (e) {
            notify.error(e.message || 'Error de red.');
        } finally {
            setGuardando(false);
        }
    };

    if (cargando) {
        return <MainLayout><div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando…</div></MainLayout>;
    }
    if (error) {
        return <MainLayout><div className="card" style={{ padding: '2rem', color: 'var(--error)' }}>{error}</div></MainLayout>;
    }

    const columnas = puedeEditar ? 6 : 5;

    return (
        <MainLayout>
            <div className="config-view">
                <header className="page-header" style={{ marginBottom: '1.5rem', display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px' }}>
                        <h1>Clientes</h1>
                        <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                            {datos.clientes.length} {datos.clientes.length === 1 ? 'cliente' : 'clientes'} con sus contactos y servicios.
                            {puedeEditar && sinCliente > 0 && <> Hay <strong>{sinCliente}</strong> {sinCliente === 1 ? 'servicio' : 'servicios'} sin cliente.</>}
                        </p>
                    </div>
                    {puedeEditar && (
                        <button className="btn btn-primary" onClick={() => abrir(null)}>+ Nuevo cliente</button>
                    )}
                </header>

                <input
                    type="text"
                    className="card"
                    style={{ width: '100%', boxSizing: 'border-box', margin: '0 0 1rem', fontWeight: 'normal' }}
                    placeholder="🔍 Buscar por cliente, contacto, mail, CUIT o servicio…"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                />

                <div className="card" style={{ padding: 0 }}>
                    <div className="table-container">
                        <table className="table mobile-cards-table">
                            <thead>
                                <tr>
                                    <th>Cliente</th>
                                    <th>Contacto</th>
                                    <th>Mail</th>
                                    <th>CUIT</th>
                                    <th>Servicios</th>
                                    {puedeEditar && <th style={{ width: '1%' }} />}
                                </tr>
                            </thead>
                            <tbody>
                                {visibles.map((c) => (
                                    <tr key={c.id}>
                                        <td data-label="Cliente">
                                            <div style={{ fontWeight: 600, ...texto }}>{c.nombre}</div>
                                            {c.direccion && <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', ...texto }}>{c.direccion}</div>}
                                        </td>
                                        <td data-label="Contacto" style={{ fontSize: '0.88rem' }}>
                                            {c.contacto || c.contacto_2 ? (
                                                <>
                                                    {c.contacto && <div style={texto}>{c.contacto}</div>}
                                                    {c.contacto_2 && c.contacto_2 !== c.contacto && <div style={{ ...texto, marginTop: c.contacto ? '0.2rem' : 0 }}>{c.contacto_2}</div>}
                                                </>
                                            ) : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                                        </td>
                                        <td data-label="Mail" style={{ fontSize: '0.85rem', maxWidth: '280px' }}>
                                            {c.mails ? <div style={texto}><TextoConMails texto={c.mails} /></div> : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                                        </td>
                                        <td data-label="CUIT" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                                            {c.cuit || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                                        </td>
                                        <td data-label="Servicios" style={{ fontSize: '0.82rem' }}>
                                            {c.servicios.length ? (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                                                    {c.servicios.map((s) => <span key={s.id} className="cli-servicio">{s.name}</span>)}
                                                </div>
                                            ) : <span style={{ color: 'var(--text-muted)' }}>Sin servicios</span>}
                                        </td>
                                        {puedeEditar && (
                                            <td data-label="">
                                                <button className="btn btn-secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem' }} onClick={() => abrir(c)}>Editar</button>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                                {!visibles.length && (
                                    <tr><td colSpan={columnas} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                                        {datos.clientes.length ? 'Ningún cliente coincide con la búsqueda.' : 'Todavía no hay clientes cargados.'}
                                    </td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {form && (
                <FormCliente
                    form={form}
                    setForm={setForm}
                    servicios={datos.servicios}
                    clientes={datos.clientes}
                    guardando={guardando}
                    onGuardar={guardar}
                    onBorrar={borrar}
                    onCerrar={cerrar}
                />
            )}
        </MainLayout>
    );
}

function FormCliente({ form, setForm, servicios, clientes, guardando, onGuardar, onBorrar, onCerrar }) {
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const nombreCliente = useMemo(() => new Map(clientes.map((c) => [c.id, c.nombre])), [clientes]);
    const porId = useMemo(() => new Map(servicios.map((s) => [s.id, s])), [servicios]);

    // Los que todavía no tiene. Si un servicio es de otro cliente se avisa en la
    // opción: al guardar pasa a este.
    const opciones = useMemo(() => servicios
        .filter((s) => !form.service_ids.includes(s.id))
        .map((s) => {
            const otro = s.client_id != null && s.client_id !== form.id ? nombreCliente.get(s.client_id) : null;
            return { value: s.id, label: otro ? `${s.name} (hoy de ${otro})` : s.name };
        }), [servicios, form.service_ids, form.id, nombreCliente]);

    const agregar = (id) => { if (id) setForm((f) => ({ ...f, service_ids: [...f.service_ids, Number(id)] })); };
    const sacar = (id) => setForm((f) => ({ ...f, service_ids: f.service_ids.filter((x) => x !== id) }));

    return (
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
            <div className="modal-content" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: '600px' }}>
                <h2 style={{ margin: 0 }}>{form.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>

                <div style={{ display: 'grid', gap: '0.8rem', marginTop: '1rem' }}>
                    <label style={fieldLabel}>
                        Cliente
                        <input type="text" className="card" style={input} value={form.nombre} onChange={set('nombre')} autoFocus />
                    </label>
                    <div className="cli-form-2">
                        <label style={fieldLabel}>
                            Contacto
                            <textarea className="card" rows={2} style={{ ...input, resize: 'vertical' }} value={form.contacto} onChange={set('contacto')} placeholder="Nombre y teléfono" />
                        </label>
                        <label style={fieldLabel}>
                            Otro contacto
                            <textarea className="card" rows={2} style={{ ...input, resize: 'vertical' }} value={form.contacto_2} onChange={set('contacto_2')} />
                        </label>
                    </div>
                    <label style={fieldLabel}>
                        Mail
                        <textarea className="card" rows={2} style={{ ...input, resize: 'vertical' }} value={form.mails} onChange={set('mails')} placeholder="Si son varios, separalos con ;" />
                    </label>
                    <div className="cli-form-2">
                        <label style={fieldLabel}>
                            CUIT
                            <input type="text" className="card" style={input} value={form.cuit} onChange={set('cuit')} />
                        </label>
                        <label style={fieldLabel}>
                            Dirección
                            <input type="text" className="card" style={input} value={form.direccion} onChange={set('direccion')} />
                        </label>
                    </div>

                    <div>
                        <div style={{ ...fieldLabel, marginBottom: '0.4rem' }}>Servicios</div>
                        {form.service_ids.length > 0 ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.5rem' }}>
                                {form.service_ids.map((id) => (
                                    <span key={id} className="cli-servicio cli-servicio-editable">
                                        {porId.get(id)?.name || `Servicio ${id}`}
                                        <button type="button" onClick={() => sacar(id)} aria-label={`Sacar ${porId.get(id)?.name || 'servicio'}`} title="Sacar">×</button>
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <p style={{ margin: '0 0 0.5rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>Todavía no tiene servicios.</p>
                        )}
                        <SearchableSelect
                            key={form.service_ids.length}
                            options={opciones}
                            value=""
                            onChange={agregar}
                            placeholder="Agregar un servicio…"
                            searchPlaceholder="Escribí 3 letras del servicio..."
                            minChars={3}
                        />
                    </div>
                </div>

                <div className="config-modal-actions" style={{ marginTop: '1.4rem', flexWrap: 'wrap' }}>
                    {form.id && (
                        <button className="btn btn-secondary" style={{ marginRight: 'auto', color: 'var(--error)' }} onClick={onBorrar} disabled={guardando}>
                            Borrar cliente
                        </button>
                    )}
                    <button className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>Cancelar</button>
                    <button className="btn btn-primary" onClick={onGuardar} disabled={guardando}>
                        {guardando ? 'Guardando…' : 'Guardar cliente'}
                    </button>
                </div>
            </div>
        </div>
    );
}
