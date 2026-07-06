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
  const [registro, setRegistro] = useState(null); // ruta activa (en_ruta o detenido)
  const [pendientes, setPendientes] = useState([]); // paradas del día que el chofer ya capturó, aún sin iniciar
  const [destinosInput, setDestinosInput] = useState('');
  const [, forceTick] = useState(0);

  useEffect(() => {
    const guardado = typeof window !== 'undefined' ? sessionStorage.getItem('chofer_sesion') : null;
    if (guardado) {
      try { setChofer(JSON.parse(guardado)); } catch { /* ignora */ }
    }
  }, []);

  const cargar = useCallback(async (codigo) => {
    const { data: activos } = await supabase
      .from('chofer_registros')
      .select('*')
      .eq('chofer_codigo', codigo)
      .in('estado', ['en_ruta', 'detenido'])
      .order('creado_en', { ascending: false })
      .limit(1);
    setRegistro(activos && activos[0] ? activos[0] : null);

    const { data: prog } = await supabase
      .from('chofer_registros')
      .select('*')
      .eq('chofer_codigo', codigo)
      .eq('estado', 'pendiente')
      .order('creado_en', { ascending: true })
      .order('orden', { ascending: true });
    setPendientes(prog || []);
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
    setRegistro(null);
    setPendientes([]);
  }

  // El chofer captura todas las paradas del día de un jalón (una por línea).
  // Esto solo GUARDA las paradas (estado 'pendiente'); no arranca ningún timer todavía.
  async function guardarRutasDelDia(e) {
    e.preventDefault();
    const destinos = destinosInput.split('\n').map((d) => d.trim()).filter(Boolean);
    if (destinos.length === 0) return;
    const baseOrden = pendientes.length; // para no chocar si ya había paradas sin usar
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

  async function cambiarEstado(tipoNuevo) {
    const now = new Date().toISOString();
    const segmentos = [...cerrarSegmentoAbierto(registro.segmentos, now), { tipo: tipoNuevo, inicio: now, fin: null }];
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: tipoNuevo })
      .eq('id', registro.id);
    if (error) { alert('No se pudo actualizar (' + (error.code || 's/c') + '): ' + error.message); return; }
    cargar(chofer.codigo);
  }

  async function finalizarRuta() {
    if (!confirm(`¿Finalizar la ruta a "${registro.destino}"?`)) return;
    const now = new Date().toISOString();
    const segmentos = cerrarSegmentoAbierto(registro.segmentos, now);
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: 'finalizado', finalizado_en: now })
      .eq('id', registro.id);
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

  const enRuta = registro ? segundosPorTipo(registro.segmentos, 'en_ruta') : 0;
  const detenido = registro ? segundosPorTipo(registro.segmentos, 'detenido', true) : 0;

  return (
    <div className="app" style={{ maxWidth: 420, margin: '40px auto' }}>
      <div className="stripe-bar" />
      <div className="section-head">
        <h2>Hola, {chofer.nombre}</h2>
        <button className="btn btn-outline btn-sm" onClick={salir}>Salir</button>
      </div>

      {registro ? (
        <div className="card-proc">
          <div className="card-status">
            <span className={`dot ${registro.estado === 'en_ruta' ? 'corriendo' : 'pausado'}`}></span>
            {registro.estado === 'en_ruta' ? 'En ruta' : 'Detenido'}
          </div>

          <div className="meta-strong" style={{ marginTop: 8 }}>Destino: {registro.destino}</div>

          <div className="timer mono" style={{ marginTop: 10 }}>{formatDuration(enRuta)}</div>
          <div className="timer-estimado">Tiempo en ruta</div>

          <div className="timer mono" style={{ marginTop: 10, color: 'var(--text-soft)' }}>{formatDuration(detenido)}</div>
          <div className="timer-estimado">Tiempo muerto (detenido)</div>

          <div className="card-actions" style={{ flexDirection: 'column', gap: 8, marginTop: 20 }}>
            {registro.estado === 'en_ruta' ? (
              <button className="btn btn-gray" style={{ width: '100%' }} onClick={() => cambiarEstado('detenido')}>⏸ Marcar detenido</button>
            ) : (
              <button className="btn btn-orange" style={{ width: '100%' }} onClick={() => cambiarEstado('en_ruta')}>▶ Volver a ruta</button>
            )}
            <button className="btn btn-outline" style={{ width: '100%' }} onClick={finalizarRuta}>Finalizar ruta</button>
          </div>
        </div>
      ) : (
        <>
          {pendientes.length > 0 && (
            <div className="card-proc" style={{ marginBottom: 16 }}>
              <p className="modal-sub">Tus rutas de hoy:</p>
              <div className="stops-list">
                {pendientes.map((p, i) => (
                  <div key={p.id} className={`stop-row ${i === 0 ? 'siguiente' : 'despues'}`}>
                    <div className={`stop-marker ${i === 0 ? 'siguiente' : 'despues'}`}>{i + 1}</div>
                    <div className="stop-body">
                      <div className={`stop-label ${i === 0 ? '' : 'despues'}`}>
                        {i === 0 ? 'Siguiente parada' : `Parada ${i + 1}`}
                      </div>
                      <div className="stop-destino">{p.destino}</div>
                      {i === 0 && (
                        <button className="btn btn-orange btn-sm" style={{ marginTop: 8 }} onClick={() => iniciarPendiente(p)}>
                          ▶ Iniciar esta ruta
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card-proc">
            <p className="modal-sub">
              {pendientes.length > 0 ? 'Agrega más paradas al día:' : 'Captura las rutas que harás hoy (una por línea, en el orden en que las harás). Solo se guardan — tú decides cuándo iniciar cada una.'}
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
                  autoFocus
                />
              </div>
              <button type="submit" className="btn btn-orange" style={{ width: '100%' }} disabled={!destinosInput.trim()}>
                Guardar ruta(s)
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
