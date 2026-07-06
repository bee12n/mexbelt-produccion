import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { formatDuration } from '../lib/time';

// Códigos de acceso de choferes. Agrega más líneas aquí conforme haga falta:
// 'CODIGO': 'Nombre del chofer'
const CODIGOS_CHOFER = {
  '5543': 'Chofer 5543',
};

function cerrarSegmentoAbierto(segmentos, now) {
  const out = [...segmentos];
  const last = out[out.length - 1];
  if (last && !last.fin) last.fin = now;
  return out;
}

function segundosPorTipo(segmentos, tipo) {
  const now = Date.now();
  return Math.floor(
    (segmentos || [])
      .filter((s) => s.tipo === tipo)
      .reduce((acc, s) => {
        const fin = s.fin ? new Date(s.fin).getTime() : now;
        return acc + Math.max(0, (fin - new Date(s.inicio).getTime()) / 1000);
      }, 0)
  );
}

export default function Chofer() {
  const [codigoInput, setCodigoInput] = useState('');
  const [errorLogin, setErrorLogin] = useState('');
  const [chofer, setChofer] = useState(null); // { codigo, nombre }
  const [registro, setRegistro] = useState(null);
  const [, forceTick] = useState(0);

  useEffect(() => {
    const guardado = typeof window !== 'undefined' ? sessionStorage.getItem('chofer_sesion') : null;
    if (guardado) {
      try { setChofer(JSON.parse(guardado)); } catch { /* ignora */ }
    }
  }, []);

  const cargarRegistro = useCallback(async (codigo) => {
    const { data } = await supabase
      .from('chofer_registros')
      .select('*')
      .eq('chofer_codigo', codigo)
      .neq('estado', 'finalizado')
      .order('creado_en', { ascending: false })
      .limit(1);
    setRegistro(data && data[0] ? data[0] : null);
  }, []);

  useEffect(() => {
    if (!chofer) return;
    cargarRegistro(chofer.codigo);
    const channel = supabase
      .channel('chofer-' + chofer.codigo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chofer_registros' }, () => cargarRegistro(chofer.codigo))
      .subscribe();
    const tick = setInterval(() => forceTick((t) => t + 1), 1000);
    return () => { supabase.removeChannel(channel); clearInterval(tick); };
  }, [chofer, cargarRegistro]);

  function entrar(e) {
    e.preventDefault();
    const nombre = CODIGOS_CHOFER[codigoInput.trim()];
    if (!nombre) {
      setErrorLogin('Código no válido.');
      return;
    }
    const sesion = { codigo: codigoInput.trim(), nombre };
    sessionStorage.setItem('chofer_sesion', JSON.stringify(sesion));
    setChofer(sesion);
    setErrorLogin('');
  }

  function salir() {
    sessionStorage.removeItem('chofer_sesion');
    setChofer(null);
    setRegistro(null);
  }

  async function iniciarRegistro(tipoInicial) {
    const now = new Date().toISOString();
    const { data, error } = await supabase.from('chofer_registros').insert([
      {
        chofer_codigo: chofer.codigo,
        chofer_nombre: chofer.nombre,
        estado: tipoInicial === 'en_ruta' ? 'en_ruta' : 'detenido',
        segmentos: [{ tipo: tipoInicial, inicio: now, fin: null }],
      },
    ]).select();
    if (error) { alert('No se pudo iniciar: ' + error.message); return; }
    setRegistro(data[0]);
  }

  async function cambiarEstado(tipoNuevo) {
    const now = new Date().toISOString();
    const segmentos = [...cerrarSegmentoAbierto(registro.segmentos, now), { tipo: tipoNuevo, inicio: now, fin: null }];
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: tipoNuevo })
      .eq('id', registro.id);
    if (error) { alert('No se pudo actualizar: ' + error.message); return; }
    cargarRegistro(chofer.codigo);
  }

  async function finalizarDia() {
    if (!confirm('¿Finalizar el día? Ya no podrás reanudar este registro.')) return;
    const now = new Date().toISOString();
    const segmentos = cerrarSegmentoAbierto(registro.segmentos, now);
    const { error } = await supabase.from('chofer_registros')
      .update({ segmentos, estado: 'finalizado', finalizado_en: now })
      .eq('id', registro.id);
    if (error) { alert('No se pudo finalizar: ' + error.message); return; }
    setRegistro(null);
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
  const detenido = registro ? segundosPorTipo(registro.segmentos, 'detenido') : 0;

  return (
    <div className="app" style={{ maxWidth: 420, margin: '40px auto' }}>
      <div className="stripe-bar" />
      <div className="section-head">
        <h2>Hola, {chofer.nombre}</h2>
        <button className="btn btn-outline btn-sm" onClick={salir}>Salir</button>
      </div>

      {!registro ? (
        <div className="card-proc">
          <p className="modal-sub">Aún no hay un registro activo hoy. Inicia tu jornada:</p>
          <button className="btn btn-orange" style={{ width: '100%' }} onClick={() => iniciarRegistro('en_ruta')}>
            ▶ Iniciar en ruta
          </button>
        </div>
      ) : (
        <div className="card-proc">
          <div className="card-status">
            <span className={`dot ${registro.estado === 'en_ruta' ? 'corriendo' : 'pausado'}`}></span>
            {registro.estado === 'en_ruta' ? 'En ruta' : 'Detenido'}
          </div>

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
            <button className="btn btn-outline" style={{ width: '100%' }} onClick={finalizarDia}>Finalizar día</button>
          </div>
        </div>
      )}
    </div>
  );
}
