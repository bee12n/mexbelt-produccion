import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabaseClient';
import procesosPlanta, { tiempoEstimadoTotalMin } from '../lib/procesosPlanta';
import { insertarProcesoConMedidas } from '../lib/medidas';
import operadores from '../lib/operadores';

const TIPOS_PROCESO = Object.keys(procesosPlanta);

// "Unión con guía" (Odoo) -> "Union con guia" (app)
function sinAcentos(t) {
  return (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
function tipoApp(tipoOdoo) {
  return TIPOS_PROCESO.find((t) => sinAcentos(t) === sinAcentos(tipoOdoo)) || '';
}

const MATERIALES = ['PVC', 'PU', 'Hule', 'Neopreno', 'Poliuretano', 'Otro'];

export default function NuevoProcesoModal({ onClose, onCreated }) {
    const [operador, setOperador] = useState('');
    const [operador2, setOperador2] = useState('');
    const [capacitacion, setCapacitacion] = useState(false);
    const [tipoProceso, setTipoProceso] = useState('');
    const [productoNombre, setProductoNombre] = useState('');
    const [anchoMm, setAnchoMm] = useState('');
    const [largoMm, setLargoMm] = useState('');
    const [material, setMaterial] = useState('PVC');
    const [tiempoEstimadoMin, setTiempoEstimadoMin] = useState('');
    const [tiempoEditadoManual, setTiempoEditadoManual] = useState(false);
    const [numeroPedido, setNumeroPedido] = useState('');
        const [cantidadPiezas, setCantidadPiezas] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState('');
    // OT de Odoo
    const [ots, setOts] = useState([]);
    const [otsEstado, setOtsEstado] = useState('cargando'); // cargando | ok | error
    const [otSel, setOtSel] = useState(null);

  useEffect(() => {
    fetch('/api/odoo/ots')
      .then((r) => r.json())
      .then((j) => {
        if (j.error) throw new Error(j.error);
        setOts(j.ots || []);
        setOtsEstado('ok');
      })
      .catch(() => setOtsEstado('error'));
  }, []);

  function elegirOt(id) {
    const ot = ots.find((o) => String(o.id) === String(id)) || null;
    setOtSel(ot);
    if (!ot) return;
    setNumeroPedido(ot.pedido ? `${ot.pedido} · ${ot.ot}` : ot.ot);
    const tipo = tipoApp(ot.tipo);
    setTipoProceso(tipo);
    setProductoNombre(ot.producto);
    setAnchoMm(ot.anchoMm ? String(Math.round(ot.anchoMm)) : '');
    setLargoMm(ot.largoMm ? String(Math.round(ot.largoMm)) : '');
    setCantidadPiezas(ot.piezas ? String(ot.piezas) : '');
    if (!tiempoEditadoManual) {
      const total = ot.pasos.reduce((a, p) => a + (p.tiempoEstimado || 0), 0);
      setTiempoEstimadoMin(total ? String(Math.round(total)) : (tipo ? String(tiempoEstimadoTotalMin(tipo)) : ''));
    }
  }

  function handleTipoChange(valor) {
        setTipoProceso(valor);
        if (!tiempoEditadoManual) {
                setTiempoEstimadoMin(valor ? String(tiempoEstimadoTotalMin(valor)) : '');
        }
  }

  async function handleSubmit(e) {
        e.preventDefault();
        setError('');

      if (!operador || !tipoProceso || !productoNombre) {
              setError('Por favor completa todos los campos obligatorios.');
              return;
      }

      // Con OT de Odoo: los pasos son sus órdenes de trabajo (con su id para mandar los tiempos).
      // Sin OT: el checklist de siempre por tipo de proceso.
      const pasosOt = otSel ? otSel.pasos.filter((p) => p.estado !== 'done' && p.estado !== 'cancel') : [];
      const subtareas = pasosOt.length
        ? pasosOt.map((p) => ({
                proc: p.proc,
                tiempoEstimado: p.tiempoEstimado,
                estado: 'pendiente',
                segmentos: [],
                odoo_wo_id: p.woId,
          }))
        : (procesosPlanta[tipoProceso] || []).map((s) => ({
                proc: s.proc,
                tiempoEstimado: s.tiempoEstimado,
                estado: 'pendiente',
                segmentos: [],
          }));

      setGuardando(true);
        const { error: dbError } = await insertarProcesoConMedidas(
                supabase,
          {
                    proceso: tipoProceso,
                    material,
                    producto_nombre: productoNombre,
                    operador,
                    operador_2: operador2 || null,
                    capacitacion,
                    estado: 'corriendo',
                    segmentos: [],
                    subtareas,
                    tiempo_estimado_min: parseFloat(tiempoEstimadoMin) || 0,
                              cantidad_piezas: parseInt(cantidadPiezas) || 0,
                    numero_pedido: numeroPedido,
          },
                {
                    anchoMm: parseFloat(anchoMm) || 0,
                    largoMm: parseFloat(largoMm) || 0,
                },
              );

      setGuardando(false);

      if (dbError) {
              setError(dbError.message);
              return;
      }

      if (onCreated) onCreated();
        onClose();
  }

  return (
        <div className="overlay">
          <div className="modal">
            <h3>Nuevo proceso</h3>
          <p className="modal-sub">
              Registra el proceso que vas a iniciar. El cronometro de la primera
            subtarea arranca al guardar.
              </p>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>ORDEN DE TRABAJO (ODOO)</label>
            <select value={otSel ? otSel.id : ''} onChange={(e) => elegirOt(e.target.value)}>
              <option value="">
                {otsEstado === 'cargando' ? 'Cargando OT de Odoo...' : otsEstado === 'error' ? 'No se pudo conectar con Odoo (captura a mano)' : 'Sin OT (captura a mano)'}
              </option>
              {ots.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.ot}{o.pedido ? ` · ${o.pedido}` : ''}{o.cliente ? ` · ${o.cliente}` : ''} · {o.piezas} pza · {o.tipo || 'sin tipo'}
                </option>
              ))}
            </select>
            {otSel && otSel.indicaciones && <p className="modal-sub">{otSel.indicaciones}</p>}
          </div>

                        <div className="field">
                          <label>OPERADOR</label>
              <select value={operador} onChange={(e) => setOperador(e.target.value)}>
                <option value="">Selecciona...</option>
                {operadores.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
                  </div>

          <div className="field">
                              <label>OPERADOR 2 (OPCIONAL)</label>
              <input
                placeholder="Si son dos personas en esta banda"
                value={operador2}
                onChange={(e) => setOperador2(e.target.value)}
              />
                  </div>

          <div className="field">
                              <label>NÚMERO DE PEDIDO</label>
              <input
                placeholder="Ej. 12345"
                value={numeroPedido}
                onChange={(e) => setNumeroPedido(e.target.value)}
              />
                  </div>

          <div className="field">
                              <label>TIPO DE PROCESO</label>
              <select
                value={tipoProceso}
                onChange={(e) => handleTipoChange(e.target.value)}
              >
                                <option value="">Selecciona...</option>
  {TIPOS_PROCESO.map((t) => (
                    <option key={t} value={t}>{t}</option>
                                   ))}
  </select>
    </div>

          <div className="field">
                <label>PRODUCTO (NOMBRE)</label>
              <input
                placeholder="Ej. Banda transportadora lisa"
                value={productoNombre}
                onChange={(e) => setProductoNombre(e.target.value)}
              />
                  </div>

          <div className="field-row">
                              <div className="field">
                                <label>ANCHO (MM)</label>
                <input
                  type="number"
                  placeholder="0"
                  value={anchoMm}
                  onChange={(e) => setAnchoMm(e.target.value)}
                />
                    </div>

            <div className="field">
                                  <label>LARGO (MM)</label>
                <input
                  type="number"
                  placeholder="0"
                  value={largoMm}
                  onChange={(e) => setLargoMm(e.target.value)}
                />
                    </div>
                    </div>

          <div className="field-row">
                                <div className="field">
                                  <label>MATERIAL</label>
                <select
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                >
                  {MATERIALES.map((m) => (
                                      <option key={m} value={m}>{m}</option>
                                                  ))}
</select>
  </div>

            <div className="field">
                <label>TIEMPO TOTAL ESTIMADO (MIN)</label>
              <input
                type="number"
                placeholder="Ej. 90"
                value={tiempoEstimadoMin}
                onChange={(e) => {
                                    setTiempoEstimadoMin(e.target.value);
                                    setTiempoEditadoManual(true);
                }}
              />
                  </div>
                  </div>

                <div className="field">
                                        <label>CANTIDAD DE PIEZAS A FABRICAR</label>
                    <input
                        type="number"
                        placeholder="Ej. 10"
                        min="1"
                        value={cantidadPiezas}
                        onChange={(e) => setCantidadPiezas(e.target.value)}
                    />
                            </div>

                <div className="field field-checkbox">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={capacitacion}
                        onChange={(e) => setCapacitacion(e.target.checked)}
                      />
                      Es capacitación
                    </label>
                            </div>

{otSel && otSel.pasos.length > 0 && (
              <div className="subtask-preview">
                <div className="subtask-preview-head">
                  <span>Pasos de {otSel.ot} ({otSel.pasos.length})</span>
                  <span className="subtask-preview-total mono">
                    ~{Math.round(otSel.pasos.reduce((a, p) => a + (p.tiempoEstimado || 0), 0))} min
                  </span>
                </div>
                <ul className="subtask-preview-list">
                  {otSel.pasos.map((p) => (
                    <li key={p.woId}>
                      <span>{p.proc}{p.estado === 'done' ? ' ✓' : ''}</span>
                      <span className="mono">{Math.round(p.tiempoEstimado || 0)} min</span>
                    </li>
                  ))}
                </ul>
              </div>
          )}

{tipoProceso && !(otSel && otSel.pasos.length > 0) && (
              <div className="subtask-preview">
                <div className="subtask-preview-head">
                  <span>Checklist ({procesosPlanta[tipoProceso].length} subtareas)</span>
                <span className="subtask-preview-total mono">
                    ~{tiempoEstimadoTotalMin(tipoProceso)} min
  </span>
  </div>

              <ul className="subtask-preview-list">
{procesosPlanta[tipoProceso].map((s) => (
                    <li key={s.proc}>
                      <span>{s.proc}</span>
                                                     <span className="mono">{s.tiempoEstimado} min</span>
  </li>
                                                 ))}
</ul>
  </div>
          )}

{error && <p className="form-error">{error}</p>}

          <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={onClose}>
                Cancelar
  </button>
             <button type="submit" className="btn btn-orange" disabled={guardando}>
{guardando ? 'Guardando...' : 'Iniciar proceso'}
</button>
  </div>
  </form>
  </div>
  </div>
  );
}
