// Cálculo de "cuánto tiempo cuesta producir un metro cuadrado", por tipo de proceso.
//
// El ancho y el largo se capturan en MILÍMETROS (ver lib/medidas.js). Se convierten
// a metros y se multiplican para obtener el área; el tiempo real trabajado se divide
// entre esa área.
//
// Los tiempos que se salen de la media se excluyen con el criterio de rango
// intercuartil (IQR), calculado por separado para cada tipo de proceso — no tiene
// sentido comparar una unión vulcanizada contra un tramo abierto.

import { procesoElapsedSeconds, tiempoMuertoSeconds, elapsedSeconds } from './time';
import { anchoMm, largoMm, metrosCuadrados } from './medidas';

// --- estadística ---

// Cuantil con interpolación lineal (mismo método que usa Excel en PERCENTIL.INC).
export function cuantil(valores, q) {
  const a = [...valores].sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  return a[base + 1] !== undefined ? a[base] + resto * (a[base + 1] - a[base]) : a[base];
}

export const mediana = (a) => cuantil(a, 0.5);
export const promedio = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

// Separa los índices que caen dentro del rango aceptable (Q1 - 1.5·IQR, Q3 + 1.5·IQR).
// Con menos de 4 datos no hay cuartiles confiables, así que no se descarta nada.
export function partirOutliers(valores) {
  if (valores.length < 4) return { dentro: valores.map((_, i) => i), limites: null };
  const q1 = cuantil(valores, 0.25);
  const q3 = cuantil(valores, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  const dentro = [];
  valores.forEach((v, i) => { if (v >= lo && v <= hi) dentro.push(i); });
  return { dentro, limites: { lo, hi, q1, q3 } };
}

const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null ? null : Math.round(v * 10000) / 10000);

// ------------------------------------------------------------------
// Construye el reporte completo a partir de los registros crudos de Supabase.
// Devuelve { resumen, porSubproceso, detalle, descartados, totales }.
export function construirReporteM2(registros) {
  const descartados = [];
  const usables = [];

  (registros || []).forEach((r) => {
    const m2 = metrosCuadrados(r);
    const minutos = procesoElapsedSeconds(r) / 60;
    const motivo =
      !r.proceso ? 'sin tipo de proceso'
      : r.estado !== 'finalizado' ? `no finalizado (estado: ${r.estado || 'vacío'})`
      : m2 == null ? 'ancho o largo vacío o inválido'
      : minutos <= 0 ? 'sin tiempo registrado'
      : null;
    if (motivo) {
      descartados.push({
        producto: r.producto_nombre, pedido: r.numero_pedido || '',
        proceso: r.proceso || '', motivo,
      });
      return;
    }
    usables.push({
      id: r.id,
      creado_en: r.creado_en,
      pedido: r.numero_pedido || '',
      proceso: r.proceso,
      producto: r.producto_nombre,
      material: r.material,
      operador: r.operador,
      piezas: r.cantidad_piezas || 0,
      anchoMM: anchoMm(r),
      largoMM: largoMm(r),
      m2,
      minutos,
      minPorM2: minutos / m2,
      muertoMin: tiempoMuertoSeconds(r) / 60,
      estimadoMin: Number(r.tiempo_estimado_min) || 0,
      subtareas: (r.subtareas || []).map((s) => ({
        proc: s.proc,
        estado: s.estado,
        minutos: elapsedSeconds(s) / 60,
      })),
    });
  });

  // --- agrupar por tipo de proceso y marcar los que se salen de la media ---
  const porTipo = {};
  usables.forEach((r) => { (porTipo[r.proceso] ||= []).push(r); });

  const resumen = [];
  Object.keys(porTipo).sort().forEach((tipo) => {
    const rs = porTipo[tipo];
    const { dentro, limites } = partirOutliers(rs.map((r) => r.minPorM2));
    const dentroSet = new Set(dentro);
    rs.forEach((r, i) => { r.outlier = !dentroSet.has(i); });

    const usados = rs.filter((r) => !r.outlier);
    const v = usados.map((r) => r.minPorM2);
    const med = mediana(v);
    resumen.push({
      tipo,
      total: rs.length,
      usados: usados.length,
      excluidos: rs.length - usados.length,
      medianaMinM2: med,
      promMinM2: promedio(v),
      m2PorHora: med ? 60 / med : null,
      minMinM2: v.length ? Math.min(...v) : null,
      maxMinM2: v.length ? Math.max(...v) : null,
      m2Prom: promedio(usados.map((r) => r.m2)),
      minProm: promedio(usados.map((r) => r.minutos)),
      m2Total: usados.reduce((s, r) => s + r.m2, 0),
      limites,
    });
  });
  resumen.sort((a, b) => (b.medianaMinM2 || 0) - (a.medianaMinM2 || 0));

  // --- desglose por subproceso dentro de cada tipo ---
  // Solo cuenta subtareas completadas de registros que no son outlier, y vuelve a
  // aplicar el filtro IQR al nivel de subproceso.
  const acumSub = {};
  usables.filter((r) => !r.outlier).forEach((r) => {
    r.subtareas.filter((s) => s.estado === 'completado' && s.minutos > 0).forEach((s) => {
      ((acumSub[r.proceso] ||= {})[s.proc] ||= []).push(s.minutos / r.m2);
    });
  });

  const porSubproceso = [];
  Object.keys(acumSub).sort().forEach((tipo) => {
    Object.keys(acumSub[tipo]).forEach((proc) => {
      const crudos = acumSub[tipo][proc];
      const { dentro } = partirOutliers(crudos);
      const v = dentro.map((i) => crudos[i]);
      porSubproceso.push({
        tipo, proc,
        total: crudos.length,
        usados: v.length,
        excluidos: crudos.length - v.length,
        medianaMinM2: mediana(v),
        promMinM2: promedio(v),
      });
    });
  });
  porSubproceso.sort((a, b) =>
    a.tipo.localeCompare(b.tipo) || (b.medianaMinM2 || 0) - (a.medianaMinM2 || 0));

  const detalle = [...usables].sort((a, b) =>
    a.proceso.localeCompare(b.proceso) || a.minPorM2 - b.minPorM2);

  return {
    resumen,
    porSubproceso,
    detalle,
    descartados,
    totales: {
      leidos: (registros || []).length,
      usados: usables.filter((r) => !r.outlier).length,
      outliers: usables.filter((r) => r.outlier).length,
      incompletos: descartados.length,
    },
  };
}

export { r2, r4 };
