import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { formatDuration, segundosHabilesEntre } from '../lib/time';
import choferes from '../lib/choferes';

function cerrarSegmentoAbierto(segmentos, now) {
  const out = [...segmentos];
  const last = out[out.length - 1];
  if (last && !last.fin) last.fin = now;
  return out;
}

function segundosPorTipo(segmentos, tipo, limitarHorario = false) {
  const now = Date.now();
  return Math.floor(
    (segmentos || [])
      .filter((s) => s.tipo === tipo)
      .reduce((acc, s) => {
        const inicio = new Date(s.inicio);
        const fin = s.fin ? new Date(s.fin) : new Date(now);
        if (limitarHorario) return acc + segundosHabilesEntre(inicio, fin);
        return acc + Math.max(0, (fin.getTime() - inicio.getTime()) / 1000);
      }, 0)
  );
}

export default function Chofer() {
  const [codigoInput, setCodigoInput] = useState('');
  const [errorLogin, setErrorLogin] = useState('');
  const [chofer, setChofer] = useState(null); // { codigo, nombre }
  const [rutaHoy, setRutaHoy] = useState([]); // TODAS las paradas de hoy (finalizadas + activa + pendientes), en orden
  const [destinosInput, setDestinosInput] = useState('');
  const [, forceTick] = useState(0);

  useEffect(() => {
    const guardado = typeof window !== 'undefined' ? sessionStorage.getItem('chofer_sesion') : null;
    if (guardado) {
      try { setChofer(JSON.parse(guardado)); } catch { /* ignora */ }
    }
  }, []);

  // Trae TODAS las paradas de hoy del chofer en una sola consulta, ordenadas
  // por 'orden' (el orden en que las capturó). Cada fila conserva su propio
  // estado y sus propios segmentos, así que el tiempo de cada parada sigue
  // siendo individual aunque ahora se muestren juntas.
  const cargar = useCallback(async (codigo) => {
    const inicioDia = new Date();
    inicioDia.setHours(0, 0, 0, 0);

    const { data, error } = await supabase
      .from('chofer_registros')
      .select('*')
      .eq('chofer_codigo', codigo)
      .gte('creado_en', inicioDia.toISOString())
      .order('orden', { ascending: true })
      .order('creado_en', { ascending: true });

    if (!error) setRutaHoy(data || []);
  }, []);

  useEffect(() => {
    if (!chofer) return;
    cargar(chofer.codigo);
    const channel = supabase
      .channel('chofer-' + chofer.codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chofer_registros' }, () => cargar(chofer.codigo))
      .subscribe();
    const tick = setInterval(() => forceTick((t) => t + 1), 1000);
    return () => { supabase.removeChannel(channel); clearInterval(tick); };
  }, [chofer, cargar]);

  function entrar(e) {
    e.preventDefault();
    const encontrado = choferes.find((c) => c.codigo === codigoInput.trim());
    if (!encontrado) {
      setErrorLogin('Código no válido.');
      return;
    }
    sessionStorage.setItem('chofer_sesion', JSON.stringify(encontrado));
    setChofer(encontrado);
    setErrorLogin('');
  }

  function salir() {
    sessionStorage.removeItem('chofer_sesion');
    setChofer(null);
    setRutaHoy([]);
  }

  // El chofer captura todas las paradas del día de un jalón (una por línea).
  // Esto solo GUARDA las paradas (estado 'pendiente'); no arranca ningún timer todavía.
  async function guardarRutasDelDia(e) {
    e.preventDefault();
    const destinos = destinosInput.split('\n').map((d) => d.trim()).filter(Boolean);
    if (destinos.length === 0) return;
    const baseOrden = rutaHoy.length; // para no chocar con las que ya había hoy
    const filas = destinos.map((destino, i) => ({
      chofer_codigo: chofer.codigo,
      chofer_nombre: chofer.nombre,
      destino,
      estado: 'pendiente',
      segmentos: [],
      orden: baseOrden + i,
    }));
    const { error } = await supabase.from('chofer_registros').insert(filas);
    if (error) { alert('No se pudieron guardar las rutas: ' + error.message); return; }
    setDestinosInput('');
    cargar(chofer.codigo);
  }

  // Arranca una parada ya guardada (estado 'pendiente' -> 'en_ruta').
  async function iniciarPendiente(rutaPendiente) {
    const now = new Date().toISOString();
    const { error } = await supabase.from('chofer_registros')
      .update({ estado: 'en_ruta', segmentos: [{ tipo: 'en_ruta', inicio: now, fin: null }] })
      .eq('id', rutaPendiente.id);
    if (error) { alert('No se pudo iniciar la ruta: ' + error.message); return; }
    cargar(chofer.codigo);
  }

  async function cambiarEstado(registroActivo, tipoNuevo) {
    const now = new Date().toISOString();
    const segmentos = [...cerrarSegmentoAbierto(registroActivo.segmentos, now), { tipo: tipoNuevo, inicio: now, fin: null }];
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: tipoNuevo })
      .eq('id', registroActivo.id);
    if (error) { alert('No se pudo actualizar (' + (error.code || 's/c') + '): ' + error.message); return; }
    cargar(chofer.codigo);
  }

  async function finalizarRuta(registroActivo) {
    if (!confirm(`¿Finalizar la ruta a "${registroActivo.destino}"?`)) return;
    const now = new Date().toISOString();
    const segmentos = cerrarSegmentoAbierto(registroActivo.segmentos, now);
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: 'finalizado', finalizado_en: now })
      .eq('id', registroActivo.id);
    if (error) { alert('No se pudo finalizar (' + (error.code || 's/c') + '): ' + error.message); return; }
    cargar(chofer.codigo);
  }

  if (!chofer) {
    return (
      <div className="app" style={{ maxWidth: 360, margin: '80px auto' }}>
        <div className="stripe-bar" />
        <h2 style={{ textAlign: 'center' }}>Acceso Chofer</h2>
        <form onSubmit={entrar} className="modal" style={{ boxShadow: 'none', border: '1.5px solid var(--gray-light)' }}>
          <div className="field">
            <label>CÓDIGO</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Tu código"
              value={codigoInput}
              onChange={(e) => setCodigoInput(e.target.value)}
              autoFocus
            />
          </div>
          {errorLogin && <p className="form-error">{errorLogin}</p>}
          <button type="submit" className="btn btn-orange" style={{ width: '100%' }}>Entrar</button>
        </form>
      </div>
    );
  }

  const registroActivo = rutaHoy.find((r) => r.estado === 'en_ruta' || r.estado === 'detenido') || null;
  const primerPendiente = !registroActivo ? rutaHoy.find((r) => r.estado === 'pendiente') : null;
  const hayParadasHoy = rutaHoy.length > 0;

  return (
    <div className="app" style={{ maxWidth: 420, margin: '40px auto' }}>
      <div className="stripe-bar" />
      <div className="section-head">
        <h2>Hola, {chofer.nombre}</h2>
        <button className="btn btn-outline btn-sm" onClick={salir}>Salir</button>
      </div>

      {hayParadasHoy && (
        <div className="card-proc" style={{ marginBottom: 16 }}>
          <p className="modal-sub">Tu ruta de hoy:</p>
          <div className="stops-list">
            {rutaHoy.map((r) => {
              // --- parada finalizada ---
              if (r.estado === 'finalizado') {
                const enRutaR = segundosPorTipo(r.segmentos, 'en_ruta');
                const detenidoR = segundosPorTipo(r.segmentos, 'detenido', true);
                return (
                  <div key={r.id} className="stop-row despues">
                    <div className="stop-marker hecha">✓</div>
                    <div className="stop-body">
                      <div className="stop-label despues">Finalizada</div>
                      <div className="stop-destino tachado">{r.destino}</div>
                      <div className="stop-tiempos-mini">
                        {formatDuration(enRutaR)} en ruta · {formatDuration(detenidoR)} detenido
                      </div>
                    </div>
                  </div>
                );
              }

              // --- parada activa (en_ruta o detenido): su propio timer y sus propios botones ---
              if (r.estado === 'en_ruta' || r.estado === 'detenido') {
                const enRutaR = segundosPorTipo(r.segmentos, 'en_ruta');
                const detenidoR = segundosPorTipo(r.segmentos, 'detenido', true);
                return (
                  <div key={r.id} className="stop-row">
                    <div className="stop-marker activa">•</div>
                    <div className="stop-body">
                      <div className="stop-body-activa">
                        <div className="card-status">
                          <span className={`dot ${r.estado === 'en_ruta' ? 'corriendo' : 'pausado'}`}></span>
                          {r.estado === 'en_ruta' ? 'En ruta' : 'Detenido'}
                        </div>
                        <div className="meta-strong" style={{ marginTop: 6 }}>{r.destino}</div>

                        <div className="timer mono" style={{ marginTop: 8 }}>{formatDuration(enRutaR)}</div>
                        <div className="timer-estimado">Tiempo en ruta</div>

                        <div className="timer mono" style={{ marginTop: 8, color: 'var(--text-soft)' }}>{formatDuration(detenidoR)}</div>
                        <div className="timer-estimado">Tiempo muerto (detenido)</div>

                        <div className="card-actions" style={{ flexDirection: 'column', gap: 8, marginTop: 12 }}>
                          {r.estado === 'en_ruta' ? (
                            <button className="btn btn-gray" style={{ width: '100%' }} onClick={() => cambiarEstado(r, 'detenido')}>⏸ Marcar detenido</button>
                          ) : (
                            <button className="btn btn-orange" style={{ width: '100%' }} onClick={() => cambiarEstado(r, 'en_ruta')}>▶ Volver a ruta</button>
                          )}
                          <button className="btn btn-outline" style={{ width: '100%' }} onClick={() => finalizarRuta(r)}>Finalizar ruta</button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              // --- parada pendiente ---
              const esSiguiente = primerPendiente && r.id === primerPendiente.id;
              return (
                <div key={r.id} className={`stop-row ${esSiguiente ? 'siguiente' : 'despues'}`}>
                  <div className={`stop-marker ${esSiguiente ? 'siguiente' : 'despues'}`}>{esSiguiente ? '▶' : '•'}</div>
                  <div className="stop-body">
                    <div className={`stop-label ${esSiguiente ? '' : 'despues'}`}>
                      {esSiguiente ? 'Siguiente parada' : 'En espera'}
                    </div>
                    <div className="stop-destino">{r.destino}</div>
                    {esSiguiente && (
                      <button className="btn btn-orange btn-sm" style={{ marginTop: 8 }} onClick={() => iniciarPendiente(r)}>
                        ▶ Iniciar esta ruta
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card-proc">
        <p className="modal-sub">
          {hayParadasHoy ? 'Agrega más paradas al día:' : 'Captura las rutas que harás hoy (una por línea, en el orden en que las harás). Solo se guardan — tú decides cuándo iniciar cada una.'}
        </p>
        <form onSubmit={guardarRutasDelDia}>
          <div className="field">
            <label>DESTINOS DE HOY</label>
            <textarea
              rows={4}
              placeholder={'Cliente ABC, Apodaca\nCliente XYZ, García\nAlmacén central, Monterrey'}
              value={destinosInput}
              onChange={(e) => setDestinosInput(e.target.value)}
              style={{ width: '100%', border: '1.5px solid var(--gray-light)', borderRadius: 8, padding: '10px 11px', fontSize: 14, fontFamily: 'inherit', color: 'var(--text)', resize: 'vertical' }}
              autoFocus={!hayParadasHoy}
            />
          </div>
          <button type="submit" className="btn btn-orange" style={{ width: '100%' }} disabled={!destinosInput.trim()}>
            Guardar ruta(s)
          </button>
        </form>
      </div>
    </div>
  );
}
