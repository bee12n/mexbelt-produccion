import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import Header from '../components/Header';
import ProcesoCard from '../components/ProcesoCard';
import NuevoProcesoModal from '../components/NuevoProcesoModal';
import SeleccionOperadorModal from '../components/SeleccionOperadorModal';

export default function Home() {
  const [registros, setRegistros] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [seleccionPendiente, setSeleccionPendiente] = useState(null); // { r, idx }
  const [, forceTick] = useState(0);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase
      .from('procesos')
      .select('*')
      .neq('estado', 'finalizado')
      .order('creado_en', { ascending: false });
    if (!error) setRegistros(data || []);
  }, []);

  useEffect(() => {
    cargar();

    const channel = supabase
      .channel('procesos-operador')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'procesos' }, () => cargar())
      .subscribe();

    const tick = setInterval(() => forceTick((t) => t + 1), 1000);
    const poll = setInterval(cargar, 10000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [cargar]);

  function cerrarSegmentoAbierto(segmentos, now) {
    const out = [...segmentos];
    const last = out[out.length - 1];
    if (last && !last.fin) last.fin = now;
    return out;
  }

  async function guardarSubtareas(r, subtareas, extra = {}) {
    const todasCompletas = subtareas.every((s) => s.estado === 'completado');
    const algunaCorriendo = subtareas.some((s) => s.estado === 'corriendo');
    const payload = {
      subtareas,
      estado: todasCompletas ? 'finalizado' : algunaCorriendo ? 'corriendo' : 'pausado',
      ...(todasCompletas ? { finalizado_en: new Date().toISOString() } : {}),
      ...extra,
    };
    const { error } = await supabase.from('procesos').update(payload).eq('id', r.id);
    if (error) {
      alert('No se pudo actualizar el proceso. Revisa tu conexión e intenta de nuevo.\n' + error.message);
      return;
    }
    cargar();
    sincronizarOdoo(r.id);
  }

  // Manda a Odoo los tramos de tiempo ya cerrados de los pasos que vienen de una OT
  // (los que traen odoo_wo_id) y marca como hechos en Odoo los pasos completados.
  // Cada tramo enviado se marca con odoo_id para no mandarlo dos veces. Si Odoo
  // no contesta, se reintenta solo en el siguiente guardado.
  async function sincronizarOdoo(id) {
    const { data: fila } = await supabase.from('procesos').select('*').eq('id', id).single();
    if (!fila || !fila.subtareas) return;
    const logs = [];
    const terminar = [];
    fila.subtareas.forEach((s, i) => {
      if (!s.odoo_wo_id) return;
      (s.segmentos || []).forEach((seg, j) => {
        if (seg.fin && !seg.odoo_id) {
          logs.push({ i, j, woId: s.odoo_wo_id, operador: seg.operador || fila.operador, inicio: seg.inicio, fin: seg.fin });
        }
      });
      if (s.estado === 'completado' && !s.odoo_terminado) terminar.push({ i, woId: s.odoo_wo_id });
    });
    if (!logs.length && !terminar.length) return;
    try {
      const res = await fetch('/api/odoo/tiempos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logs, terminar }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      // Volver a leer la fila (pudo cambiar en otra tablet) y solo agregar las marcas.
      const { data: actual } = await supabase.from('procesos').select('subtareas').eq('id', id).single();
      if (!actual) return;
      const subtareas = actual.subtareas.map((s, i) => ({
        ...s,
        segmentos: (s.segmentos || []).map((seg, jj) => {
          const hit = j.logs.find((x) => x.i === i && x.j === jj && x.id && seg.inicio === logs.find((l) => l.i === i && l.j === jj)?.inicio);
          return hit ? { ...seg, odoo_id: hit.id } : seg;
        }),
        ...(j.terminadas.includes(i) ? { odoo_terminado: true } : {}),
      }));
      await supabase.from('procesos').update({ subtareas }).eq('id', id);
      const errores = j.logs.filter((x) => x.error);
      if (errores.length) console.warn('Odoo no aceptó algunos tiempos:', errores);
    } catch (e) {
      console.warn('No se pudo mandar el tiempo a Odoo (se reintenta en el siguiente guardado):', e.message);
    }
  }

  // Iniciar (o reanudar) una subtarea: pausa automáticamente cualquier otra que esté corriendo,
  // porque solo una subtarea puede estar activa a la vez dentro del mismo proceso.
  // Antes de arrancar, se pide elegir de la lista quién la va a trabajar (para
  // capturar rotación de personal entre bandas).
  function iniciarSubtarea(r, idx) {
    setSeleccionPendiente({ r, idx });
  }

  function confirmarInicioSubtarea(nombreOperador) {
    const { r, idx } = seleccionPendiente;
    const now = new Date().toISOString();
    const subtareas = r.subtareas.map((s, i) => {
      if (i === idx) return { ...s, estado: 'corriendo', segmentos: [...s.segmentos, { inicio: now, fin: null, operador: nombreOperador }] };
      if (s.estado === 'corriendo') return { ...s, estado: 'pausado', segmentos: cerrarSegmentoAbierto(s.segmentos, now) };
      return s;
    });
    setSeleccionPendiente(null);
    guardarSubtareas(r, subtareas);
  }

  function pausarSubtarea(r, idx) {
    const now = new Date().toISOString();
    const subtareas = r.subtareas.map((s, i) => (i === idx ? { ...s, estado: 'pausado', segmentos: cerrarSegmentoAbierto(s.segmentos, now) } : s));
    guardarSubtareas(r, subtareas);
  }

  function completarSubtarea(r, idx) {
    const now = new Date().toISOString();
    const subtareas = r.subtareas.map((s, i) => (i === idx ? { ...s, estado: 'completado', segmentos: cerrarSegmentoAbierto(s.segmentos, now) } : s));
    guardarSubtareas(r, subtareas);
  }

  function finalizar(r) {
    const faltan = r.subtareas.filter((s) => s.estado !== 'completado').length;
    const msg = faltan
      ? `Aún quedan ${faltan} subtarea(s) sin completar. ¿Finalizar el proceso de todos modos?`
      : '¿Finalizar este proceso? Ya no podrás reanudarlo.';
    if (!confirm(msg)) return;
    const now = new Date().toISOString();
    const subtareas = r.subtareas.map((s) => (s.estado === 'corriendo' ? { ...s, estado: 'pausado', segmentos: cerrarSegmentoAbierto(s.segmentos, now) } : s));
    guardarSubtareas(r, subtareas, { estado: 'finalizado', finalizado_en: now });
  }

  return (
    <div className="app">
      <Header />
      <div className="section-head">
        <h2>Procesos en curso</h2>
        <button className="btn btn-orange" onClick={() => setModalOpen(true)}>+ Nuevo proceso</button>
      </div>
      <div className="grid-cards">
        {registros.length === 0 && (
          <div className="empty-state">Sin procesos activos.<br />Inicia uno para comenzar a medir tiempos.</div>
        )}
        {registros.map((r) => (
          <ProcesoCard
            key={r.id}
            r={r}
            onIniciarSub={(idx) => iniciarSubtarea(r, idx)}
            onPausarSub={(idx) => pausarSubtarea(r, idx)}
            onCompletarSub={(idx) => completarSubtarea(r, idx)}
            onFinalizar={() => finalizar(r)}
          />
        ))}
      </div>
      {modalOpen && <NuevoProcesoModal onClose={() => setModalOpen(false)} onCreated={cargar} />}
      {seleccionPendiente && (
        <SeleccionOperadorModal
          subtareaNombre={seleccionPendiente.r.subtareas[seleccionPendiente.idx].proc}
          operadorDefault={seleccionPendiente.r.operador}
          onConfirm={confirmarInicioSubtarea}
          onCancel={() => setSeleccionPendiente(null)}
        />
      )}
    </div>
  );
}

