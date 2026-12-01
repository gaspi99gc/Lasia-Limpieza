'use client';

import { useState, useRef, useEffect } from 'react';
import MainLayout from '@/components/MainLayout';
import { useCatalog } from '@/lib/CatalogContext';
import { dniFromCuil } from '@/lib/cuil';
import { downloadWorkbook } from '@/lib/xlsx-download';
import UniformeLineas from '@/components/UniformeLineas';
import { ingresosSinAlta, partirNombre } from '@/lib/ingresos-solicitud';

const hoyAR = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export default function AltaPersonalPage() {
    const { services, loading: catalogLoading, refetch: refetchCatalog } = useCatalog();
    // Red de seguridad: si el catálogo quedó vacío (el fetch inicial falló, ej.
    // un 401 transitorio al entrar), se reintenta al montar. Sin esto el
    // selector de Servicio Asignado mostraba solo "Ninguno".
    useEffect(() => {
        if (!catalogLoading && services.length === 0) refetchCatalog();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [showForm, setShowForm] = useState(false);
    const [dniPreview, setDniPreview] = useState('');
    const [nextLegajo, setNextLegajo] = useState('');
    const [loadingLegajo, setLoadingLegajo] = useState(false);
    const [saving, setSaving] = useState(false);
    const [importing, setImporting] = useState(false);
    const [importProgress, setImportProgress] = useState({ current: 0, total: 0 });
    const fileInputRef = useRef(null);
    const formRef = useRef(null);

    // Las personas que tomó RRHH y todavía no tienen legajo (Solicitud de
    // Personal, 2026-12-01). Elegir una completa el formulario y, al guardar,
    // la deja enganchada a su solicitud. null = todavía no llegaron.
    const [pendientes, setPendientes] = useState(null);
    const [elegido, setElegido] = useState(null);
    // La que viene elegida desde "Dar de alta" de Ingresos del mes (?ingreso=).
    const [aElegir, setAElegir] = useState(null);

    // El uniforme que se le da al entrar (opcional). Queda como entrega a su
    // nombre y sale del stock del armario. null = quien carga no tiene acceso
    // a uniformes, y la sección no se muestra.
    const [uniPrendas, setUniPrendas] = useState(null);
    const [uniLineas, setUniLineas] = useState([]);
    const [uniEstado, setUniEstado] = useState('nuevo');
    const [uniFecha, setUniFecha] = useState(hoyAR);

    const handleOpenForm = async () => {
        setDniPreview('');
        setUniLineas([]);
        setUniEstado('nuevo');
        setUniFecha(hoyAR());
        setElegido(null);
        setPendientes(null);
        fetch('/api/staff-requests', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : []))
            .then((rows) => setPendientes(ingresosSinAlta(Array.isArray(rows) ? rows : [], hoyAR())))
            .catch(() => setPendientes([]));
        fetch('/api/uniformes/prendas', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => setUniPrendas(Array.isArray(j) ? j : null))
            .catch(() => setUniPrendas(null));
        setLoadingLegajo(true);
        try {
            const res = await fetch('/api/employees/next-legajo');
            const json = await res.json();
            setNextLegajo(String(json.nextLegajo ?? ''));
        } catch {
            setNextLegajo('');
        } finally {
            setLoadingLegajo(false);
        }
        setShowForm(true);
    };

    // Completa apellido, nombre, servicio y fecha de ingreso con lo que cargó
    // RRHH. Los campos no son controlados: se escriben directo en el form.
    // Tocar de nuevo la misma persona la desmarca y deja lo escrito.
    const elegir = (p) => {
        if (elegido === p.key) { setElegido(null); return; }
        setElegido(p.key);
        const f = formRef.current?.elements;
        if (!f) return;
        const { apellido, nombre } = partirNombre(p.nombre);
        f.apellido.value = apellido;
        f.nombre.value = nombre;
        f.fecha_ingreso.value = p.dia;
        const hay = [...f.servicio_id.options].some((o) => o.value === String(p.service_id));
        f.servicio_id.value = hay ? String(p.service_id) : '';
    };

    // Viene de "Dar de alta" en Ingresos del mes: abre el formulario con esa
    // persona elegida. Se saca de la URL para que recargar no la vuelva a elegir.
    useEffect(() => {
        const key = new URLSearchParams(window.location.search).get('ingreso');
        if (!key) return;
        window.history.replaceState(null, '', window.location.pathname);
        setAElegir(key);
        handleOpenForm();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        if (!aElegir || !showForm || pendientes === null || catalogLoading) return;
        const p = pendientes.find((x) => x.key === aElegir);
        setAElegir(null);
        if (p) elegir(p);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [aElegir, showForm, pendientes, catalogLoading]);

    const handleSave = async (e) => {
        e.preventDefault();
        const { default: Swal } = await import('sweetalert2');
        // Se frena ANTES de crear el legajo si alguna prenda no tiene stock:
        // crear el legajo y que después falle el uniforme deja media carga.
        if (uniLineas.length && uniPrendas) {
            const porId = new Map(uniPrendas.map((p) => [p.id, p]));
            const falta = uniLineas.map((l) => {
                const p = porId.get(l.prenda_id);
                const hay = (uniEstado === 'usado' ? p?.stock_usado : p?.stock_nuevo) || 0;
                return p && l.cantidad > hay ? `${p.prenda} ${p.talle}: hay ${hay}, estás entregando ${l.cantidad}` : null;
            }).filter(Boolean);
            if (falta.length) {
                await Swal.fire({ title: 'No alcanza el stock', html: falta.join('<br>'), icon: 'warning', confirmButtonColor: '#1f3a4a' });
                return;
            }
        }
        setSaving(true);
        try {
            const formData = new FormData(e.target);
            const empData = {
                legajo: formData.get('legajo'),
                nombre: formData.get('nombre'),
                apellido: formData.get('apellido'),
                dni: formData.get('dni'),
                cuil: formData.get('cuil'),
                celular: formData.get('celular') || null,
                direccion: formData.get('direccion') || null,
                mail: formData.get('mail') || null,
                contacto_emergencia_telefono: formData.get('contacto_emergencia_telefono') || null,
                contacto_emergencia_vinculo: (formData.get('contacto_emergencia_vinculo') || '').trim().toUpperCase() || null,
                fecha_ingreso: formData.get('fecha_ingreso') || null,
                fecha_nacimiento: formData.get('fecha_nacimiento') || null,
                servicio_id: formData.get('servicio_id') || null,
            };
            const ingreso = elegido && pendientes?.find((p) => p.key === elegido);
            if (ingreso) empData.solicitud_ingreso = { solicitud_id: ingreso.solicitud_id, idx: ingreso.idx };

            const res = await fetch('/api/employees', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(empData),
            });

            const result = await res.json();
            if (!res.ok) throw new Error(result.error || 'Error al guardar');

            // El uniforme, ya con el legajo creado: queda a su nombre.
            let avisoUniforme = '';
            if (uniLineas.length && result.id) {
                const resU = await fetch('/api/uniformes/movimientos', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        tipo: 'entrega', estado: uniEstado, fecha: uniFecha,
                        employee_id: result.id, para_nombre: 'Oficina',
                        nota: 'Uniforme del alta', movimientos: uniLineas,
                    }),
                });
                const jsonU = await resU.json().catch(() => ({}));
                const n = uniLineas.reduce((a, l) => a + l.cantidad, 0);
                avisoUniforme = resU.ok
                    ? ` Se le entregaron ${n} ${n === 1 ? 'prenda' : 'prendas'} de uniforme.`
                    : ` OJO: el uniforme no se pudo cargar (${jsonU.error || 'error'}). Cargalo desde Uniformes > Entregar.`;
            }

            const avisoSolicitud = result.enganche === 'ok'
                ? ' Quedó enganchado a su solicitud.'
                : result.enganche_error
                    ? ` OJO: no quedó enganchado a su solicitud (${result.enganche_error}).`
                    : '';

            setShowForm(false);

            const { isConfirmed } = await Swal.fire({
                title: `Legajo ${empData.legajo} creado`,
                text: `${empData.apellido}, ${empData.nombre} fue dado de alta correctamente.${avisoSolicitud}${avisoUniforme}`,
                icon: 'success',
                showCancelButton: true,
                confirmButtonText: 'Ir a Nómina',
                cancelButtonText: 'Agregar otro',
                confirmButtonColor: '#1f3a4a',
            });

            if (isConfirmed) {
                window.location.href = '/rrhh?tab=personal';
            } else {
                handleOpenForm();
            }
        } catch (err) {
            const { default: Swal } = await import('sweetalert2');
            await Swal.fire({ title: 'Error', text: err.message, icon: 'error', confirmButtonColor: '#ef4444' });
        } finally {
            setSaving(false);
        }
    };

    const handleDownloadTemplate = async () => {
        const XLSX = await import('xlsx');
        const headers = ['LEGAJO', 'CUIT', 'NOMBRE COMPLETO', 'FECHA DE INGRESO', 'FECHA DE NACIMIENTO', 'TELEFONO', 'DIRECCION', 'MAIL', 'TELEFONO EMERGENCIA', 'CONTACTO EMERGENCIA'];
        const example = ['1901', '20123456780', 'GARCIA JUAN CARLOS', '19/6/2024', '3/2/1990', '1133603291', 'Av. Corrientes 1234 (CABA)', 'juan.garcia@gmail.com', '1156781234', 'MADRE'];
        const ws = XLSX.utils.aoa_to_sheet([headers, example]);
        ws['!cols'] = [10, 16, 28, 16, 18, 14, 32, 28, 20, 20].map(w => ({ wch: w }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Personal');
        downloadWorkbook(XLSX, wb, 'Modelo_Alta_Personal.xlsx');
    };

    const parseImportDate = (raw) => {
        if (!raw) return null;
        // xlsx with cellDates:true gives a Date object
        if (raw instanceof Date) return raw.toISOString().split('T')[0];
        const s = String(raw).trim();
        // DD/MM/YYYY or D/M/YYYY
        const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        return s || null;
    };

    const handleFileUpload = async (e) => {
        const { default: Swal } = await import('sweetalert2');
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';

        setImporting(true);
        try {
            const XLSX = await import('xlsx');
            const bstr = await file.arrayBuffer();
            const wb = XLSX.read(bstr, { type: 'array', cellDates: true });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(ws);

            let added = 0;
            let incomplete = 0;
            const errors = [];
            const cuitDuplicados = [];

            setImportProgress({ current: 0, total: rows.length });

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const rowNum = i + 2; // Excel row number (1 = header)

                // Support both new format (NOMBRE COMPLETO) and old (Nombre/Apellido)
                const nombreCompleto = String(row['NOMBRE COMPLETO'] || '').trim();
                let apellido, nombre;
                if (nombreCompleto) {
                    const parts = nombreCompleto.split(' ');
                    apellido = parts[0] || '';
                    nombre = parts.slice(1).join(' ') || '';
                } else {
                    apellido = String(row.Apellido || row.apellido || '').trim();
                    nombre = String(row.Nombre || row.nombre || '').trim();
                }

                if (!nombre || !apellido) {
                    errors.push(`Fila ${rowNum}: sin nombre/apellido`);
                    continue;
                }

                const legajo = String(row.LEGAJO || row.Legajo || row.legajo || '').trim();
                const cuil = String(row.CUIT || row.CUIL || row.cuil || '').trim() || null;
                const celular = String(row.TELEFONO || row.Celular || row.celular || '').trim() || null;
                const fechaIngreso = parseImportDate(row['FECHA DE INGRESO'] || row['Fecha Ingreso'] || row.fecha_ingreso);
                // Para el Excel del banco. Opcional: los archivos viejos no la traen.
                const fechaNacimiento = parseImportDate(row['FECHA DE NACIMIENTO'] || row['Fecha de nacimiento'] || row.fecha_nacimiento);

                const direccion = String(row.DIRECCION || row.Direccion || row.direccion || '').trim() || null;
                const mail = String(row.MAIL || row.Mail || row.mail || '').trim() || null;
                // Contacto de emergencia: opcional, si la columna no está el alta
                // sigue funcionando igual que antes.
                const emergTel = String(row['TELEFONO EMERGENCIA'] || row['Telefono Emergencia'] || '').trim() || null;
                const emergVinculo = String(row['CONTACTO EMERGENCIA'] || row['Contacto Emergencia'] || '').trim().toUpperCase() || null;

                const empData = {
                    legajo: legajo || null,
                    nombre,
                    apellido,
                    cuil,
                    celular,
                    direccion,
                    mail,
                    contacto_emergencia_telefono: emergTel,
                    contacto_emergencia_vinculo: emergVinculo,
                    fecha_ingreso: fechaIngreso,
                    fecha_nacimiento: fechaNacimiento,
                };

                // Count missing optional fields (those that should be there but aren't)
                const missing = [];
                if (!legajo) missing.push('legajo');
                if (!cuil) missing.push('CUIT');
                if (!celular) missing.push('teléfono');
                if (!fechaIngreso) missing.push('fecha ingreso');
                if (!direccion) missing.push('dirección');
                if (!mail) missing.push('mail');

                const res = await fetch('/api/employees', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(empData),
                });

                if (res.ok) {
                    added++;
                    if (missing.length > 0) incomplete++;
                } else {
                    const err = await res.json().catch(() => ({}));
                    if (err.code === 'DUPLICATE_CUIT') {
                        cuitDuplicados.push(`Fila ${rowNum} — ${apellido}, ${nombre} (CUIT ${cuil || '—'})`);
                    } else {
                        errors.push(`Fila ${rowNum} (${apellido}, ${nombre}): ${err.error || 'error desconocido'}`);
                    }
                }

                setImportProgress({ current: i + 1, total: rows.length });
            }

            const cuitListHtml = cuitDuplicados.length > 0
                ? `<details open style="text-align:left;margin-top:1rem;background:#fff7ed;border:1px solid #fed7aa;padding:0.75rem;border-radius:6px;font-size:0.85rem;max-height:200px;overflow:auto"><summary style="cursor:pointer;font-weight:600;color:#b45309">${cuitDuplicados.length} no cargados por CUIT ya existente (click para ver)</summary><ul style="margin:0.5rem 0 0 1.2rem;padding:0">${cuitDuplicados.map(e => `<li>${e}</li>`).join('')}</ul></details>`
                : '';

            const errorListHtml = errors.length > 0
                ? `<details style="text-align:left;margin-top:1rem;background:#f8f8f8;padding:0.75rem;border-radius:6px;font-size:0.85rem;max-height:200px;overflow:auto"><summary style="cursor:pointer;font-weight:600;color:#c00">${errors.length} con error (click para ver)</summary><ul style="margin:0.5rem 0 0 1.2rem;padding:0">${errors.map(e => `<li>${e}</li>`).join('')}</ul></details>`
                : '';

            await Swal.fire({
                title: 'Importación completa',
                html: `
                    <div style="text-align:left;padding:0.5rem 0">
                        <div style="display:flex;justify-content:space-between;padding:0.4rem 0"><span>✅ Cargados:</span><strong>${added}</strong></div>
                        <div style="display:flex;justify-content:space-between;padding:0.4rem 0;color:#d97706"><span>⚠️ Cargados con campos incompletos:</span><strong>${incomplete}</strong></div>
                        ${cuitDuplicados.length > 0 ? `<div style="display:flex;justify-content:space-between;padding:0.4rem 0;color:#b45309"><span>🚫 No cargados (CUIT ya existe):</span><strong>${cuitDuplicados.length}</strong></div>` : ''}
                        ${errors.length > 0 ? `<div style="display:flex;justify-content:space-between;padding:0.4rem 0;color:#c00"><span>❌ Con error:</span><strong>${errors.length}</strong></div>` : ''}
                    </div>
                    ${cuitListHtml}
                    ${errorListHtml}
                `,
                icon: 'success',
                confirmButtonColor: '#1f3a4a',
                confirmButtonText: 'Ver Nómina',
                showCancelButton: true,
                cancelButtonText: 'Cerrar',
                width: 560,
            }).then(r => { if (r.isConfirmed) window.location.href = '/rrhh?tab=personal'; });
        } catch (err) {
            await Swal.fire({ title: 'Error al importar', text: err.message, icon: 'error', confirmButtonColor: '#ef4444' });
        } finally {
            setImporting(false);
        }
    };

    return (
        <MainLayout>
            {showForm && (
                <div className="modal-overlay" onClick={() => setShowForm(false)}>
                    <div className="modal-content alta-modal-wide" onClick={e => e.stopPropagation()}>
                        <h2>Alta de Nuevo Legajo</h2>
                        <form ref={formRef} onSubmit={handleSave} style={{ marginTop: '1.25rem' }}>
                            {pendientes?.length > 0 && (
                                <div className="alta-ingresos">
                                    <div className="alta-ingresos-titulo">¿Es alguien que tomó RRHH?</div>
                                    <p className="alta-ingresos-ayuda">
                                        Tocá a la persona y se completan nombre, servicio y fecha de ingreso. Queda enganchada a su solicitud.
                                    </p>
                                    <div className="alta-ingresos-lista">
                                        {pendientes.map((p) => (
                                            <button
                                                type="button"
                                                key={p.key}
                                                className="alta-ingreso"
                                                aria-pressed={elegido === p.key}
                                                onClick={() => elegir(p)}
                                            >
                                                <span className="alta-ingreso-nombre">{p.nombre}</span>
                                                <span className="alta-ingreso-dato">
                                                    entra {ddmm(p.dia)}{p.service_name ? ` · ${p.service_name}` : ''}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div className="alta-form-grid">
                                {/* El número lo asigna el sistema tomando el último
                                    registrado: si se pudiera editar a mano se pisan
                                    legajos o quedan huecos. Bloqueado, como el DNI. */}
                                <div className="form-group">
                                    <label>Legajo <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(se asigna solo)</span></label>
                                    <input name="legajo" required value={nextLegajo} readOnly placeholder={loadingLegajo ? 'Calculando…' : ''} style={{ cursor: 'not-allowed', opacity: 0.7 }} />
                                </div>
                                <div className="form-group">
                                    <label>DNI <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(se completa solo del CUIL)</span></label>
                                    <input name="dni" value={dniPreview} readOnly placeholder="Se toma del CUIL" style={{ cursor: 'not-allowed', opacity: 0.7 }} />
                                </div>
                                <div className="form-group">
                                    <label>Fecha Ingreso</label>
                                    <input name="fecha_ingreso" type="date" required />
                                </div>
                                {/* Apellido y Nombre van pegados: antes quedaban partidos
                                    entre dos filas de la grilla y se leía mal. */}
                                <div className="form-group">
                                    <label>Apellido</label>
                                    <input name="apellido" required />
                                </div>
                                <div className="form-group">
                                    <label>Nombre</label>
                                    <input name="nombre" required />
                                </div>
                                <div className="form-group">
                                    <label>CUIL</label>
                                    <input name="cuil" required onChange={(e) => setDniPreview(dniFromCuil(e.target.value) || '')} />
                                </div>
                                <div className="form-group">
                                    <label>Celular</label>
                                    <input name="celular" type="tel" placeholder="Ej: 11 1234-5678" />
                                </div>
                                <div className="form-group">
                                    <label>Mail</label>
                                    <input name="mail" type="email" placeholder="Ej: juan@gmail.com" />
                                </div>
                                <div className="form-group">
                                    <label>Servicio Asignado</label>
                                    <select name="servicio_id" defaultValue="">
                                        <option value="">Ninguno</option>
                                        {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                    </select>
                                </div>
                                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                                    <label>Dirección</label>
                                    <input name="direccion" placeholder="Ej: Av. Corrientes 1234 (CABA)" />
                                </div>
                                {/* Contacto de emergencia: a quién avisarle si pasa algo.
                                    Cargarlo en el alta evita tener que relevarlo después. */}
                                <div className="form-group">
                                    <label>Teléfono de emergencia</label>
                                    <input name="contacto_emergencia_telefono" type="tel" placeholder="Ej: 11 5678-1234" />
                                </div>
                                <div className="form-group">
                                    <label>¿De quién es ese contacto?</label>
                                    <input name="contacto_emergencia_vinculo" placeholder="Ej: MADRE, ESPOSO, HERMANA" />
                                </div>
                                {/* La pide el banco para abrir la cuenta: sin ella el
                                    Excel de altas salía con "-" (2026-10-27). Va en el
                                    lugar libre de la grilla para no mover lo demás. */}
                                <div className="form-group">
                                    <label>Fecha de nacimiento</label>
                                    <input name="fecha_nacimiento" type="date" required max={hoyAR()} />
                                </div>
                            </div>

                            {/* Opcional: el uniforme que se le da al entrar. Queda a
                                su nombre y se descuenta del armario. */}
                            {uniPrendas && (
                                <div style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                                        <strong style={{ fontSize: '0.95rem' }}>Uniforme entregado</strong>
                                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>opcional</span>
                                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                            {['nuevo', 'usado'].map((est) => (
                                                <button
                                                    type="button"
                                                    key={est}
                                                    onClick={() => setUniEstado(est)}
                                                    className={uniEstado === est ? 'btn btn-primary' : 'btn btn-secondary'}
                                                    style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }}
                                                >
                                                    {est === 'nuevo' ? 'Nuevo' : 'Usado'}
                                                </button>
                                            ))}
                                            <input
                                                type="date"
                                                value={uniFecha}
                                                onChange={(ev) => setUniFecha(ev.target.value)}
                                                title="Día de la entrega"
                                                style={{ padding: '0.3rem 0.5rem', fontSize: '0.8rem' }}
                                            />
                                        </div>
                                    </div>
                                    <UniformeLineas prendas={uniPrendas} estado={uniEstado} lineas={uniLineas} onChange={setUniLineas} />
                                </div>
                            )}

                            <div className="config-modal-actions" style={{ marginTop: '1.5rem' }}>
                                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancelar</button>
                                <button type="submit" className="btn btn-primary" disabled={saving}>
                                    {saving ? 'Guardando...' : 'Guardar Legajo'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <div className="panel-max-wide">
                <header className="page-header" style={{ marginBottom: '2rem' }}>
                    <div>
                        <h1>Alta de Personal</h1>
                        <p style={{ color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                            Registrá nuevos empleados de forma individual o importá una tanda desde Excel.
                        </p>
                    </div>
                </header>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
                    {/* Alta individual */}
                    <div className="card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                            <div style={{
                                width: '40px', height: '40px', borderRadius: '10px',
                                background: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M20 8v6" /><path d="M23 11h-6" />
                                </svg>
                            </div>
                            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Alta Individual</h2>
                        </div>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.75rem', lineHeight: 1.6 }}>
                            Cargá un empleado a la vez. El número de legajo se genera automáticamente tomando el último registrado como base.
                        </p>
                        <button
                            className="btn btn-primary"
                            onClick={handleOpenForm}
                            disabled={loadingLegajo}
                            style={{ width: '100%' }}
                        >
                            {loadingLegajo ? 'Calculando legajo...' : '+ Nuevo Legajo'}
                        </button>
                    </div>

                    {/* Importación masiva */}
                    <div className="card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                            <div style={{
                                width: '40px', height: '40px', borderRadius: '10px',
                                background: 'var(--color-surface-raised, #2a3a4a)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                border: '1px solid var(--border-color)',
                            }}>
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="var(--text-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                                </svg>
                            </div>
                            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Importación Masiva</h2>
                        </div>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.75rem', lineHeight: 1.6 }}>
                            Subí un Excel con múltiples empleados a la vez. Descargá el modelo para ver el formato esperado de las columnas.
                        </p>

                        <div style={{ background: 'var(--color-muted-surface)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '1rem', marginBottom: '1.25rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                            <strong style={{ color: 'var(--text-main)', display: 'block', marginBottom: '0.4rem' }}>Columnas esperadas:</strong>
                            LEGAJO · CUIT · NOMBRE COMPLETO · FECHA DE INGRESO · TELEFONO · DIRECCION · MAIL · TELEFONO EMERGENCIA · CONTACTO EMERGENCIA
                        </div>

                        <input type="file" ref={fileInputRef} hidden onChange={handleFileUpload} accept=".xlsx,.csv" />

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                            <button
                                className="btn btn-secondary"
                                onClick={handleDownloadTemplate}
                                style={{ width: '100%' }}
                            >
                                📥 Descargar Modelo Excel
                            </button>
                            <button
                                className="btn btn-primary"
                                onClick={() => fileInputRef.current.click()}
                                disabled={importing}
                                style={{ width: '100%' }}
                            >
                                {importing
                                ? `Importando... ${importProgress.current}/${importProgress.total}`
                                : '📤 Subir Excel'
                            }
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </MainLayout>
    );
}
