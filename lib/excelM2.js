// Arma y descarga el Excel de "tiempo por metro cuadrado".
// exceljs se carga con import dinámico para que no engorde el bundle del panel:
// solo se descarga cuando alguien aprieta el botón.

import { construirReporteM2, r2, r4 } from './reporteM2';

const AZUL = 'FF1F3864';
const ROJO = 'FF9C0006';

function encabezar(ws, anchos) {
  const fila = ws.getRow(1);
  fila.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  fila.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
  fila.alignment = { vertical: 'middle', wrapText: true };
  fila.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: anchos.length } };
  anchos.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}

const fechaCorta = (ts) => (ts ? new Date(ts).toLocaleString('es-MX', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
}) : '');

export async function descargarExcelM2(registros) {
  const { default: ExcelJS } = await import('exceljs');
  const rep = construirReporteM2(registros);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mexbelt — Control de Producción';
  wb.created = new Date();

  // ---------- Hoja 1: resumen por tipo de proceso ----------
  const h1 = wb.addWorksheet('Resumen por unión');
  h1.columns = [
    { header: 'Tipo de unión', key: 'tipo' },
    { header: 'Min / m² (MEDIANA)', key: 'med' },
    { header: 'Min / m² (promedio)', key: 'prom' },
    { header: 'm² por hora', key: 'm2h' },
    { header: 'Registros usados', key: 'usados' },
    { header: 'Excluidos por salirse de la media', key: 'exc' },
    { header: 'Total registros', key: 'total' },
    { header: 'm² promedio por banda', key: 'm2prom' },
    { header: 'Min promedio por banda', key: 'minprom' },
    { header: 'Min/m² más rápido', key: 'mn' },
    { header: 'Min/m² más lento', key: 'mx' },
    { header: 'm² totales analizados', key: 'm2tot' },
  ];
  encabezar(h1, [26, 18, 18, 13, 12, 18, 12, 16, 16, 14, 14, 16]);
  rep.resumen.forEach((s) => h1.addRow({
    tipo: s.tipo, med: r2(s.medianaMinM2), prom: r2(s.promMinM2), m2h: r4(s.m2PorHora),
    usados: s.usados, exc: s.excluidos, total: s.total,
    m2prom: r4(s.m2Prom), minprom: r2(s.minProm),
    mn: r2(s.minMinM2), mx: r2(s.maxMinM2), m2tot: r4(s.m2Total),
  }));
  h1.getColumn('med').font = { bold: true };

  // ---------- Hoja 2: desglose por subproceso ----------
  const h2 = wb.addWorksheet('Por subproceso');
  h2.columns = [
    { header: 'Tipo de unión', key: 'tipo' },
    { header: 'Subproceso', key: 'proc' },
    { header: 'Min / m² (MEDIANA)', key: 'med' },
    { header: 'Min / m² (promedio)', key: 'prom' },
    { header: 'Mediciones usadas', key: 'usados' },
    { header: 'Excluidas', key: 'exc' },
  ];
  encabezar(h2, [26, 36, 18, 18, 16, 12]);
  rep.porSubproceso.forEach((s) => h2.addRow({
    tipo: s.tipo, proc: s.proc, med: r2(s.medianaMinM2), prom: r2(s.promMinM2),
    usados: s.usados, exc: s.excluidos,
  }));

  // ---------- Hoja 3: detalle banda por banda ----------
  const h3 = wb.addWorksheet('Detalle');
  h3.columns = [
    { header: 'Fecha', key: 'fecha' },
    { header: 'Pedido', key: 'pedido' },
    { header: 'Tipo de unión', key: 'tipo' },
    { header: 'Producto', key: 'producto' },
    { header: 'Material', key: 'material' },
    { header: 'Operador', key: 'operador' },
    { header: 'Ancho (mm)', key: 'ammm' },
    { header: 'Largo (mm)', key: 'lmm' },
    { header: 'Ancho (m)', key: 'am' },
    { header: 'Largo (m)', key: 'lm' },
    { header: 'Metros cuadrados', key: 'm2' },
    { header: 'Tiempo real (min)', key: 'min' },
    { header: 'Min / m²', key: 'minm2' },
    { header: 'Tiempo muerto (min)', key: 'muerto' },
    { header: '¿Contado en el promedio?', key: 'usado' },
  ];
  encabezar(h3, [17, 13, 24, 26, 15, 16, 11, 11, 10, 10, 15, 15, 11, 15, 20]);
  rep.detalle.forEach((r) => {
    const fila = h3.addRow({
      fecha: fechaCorta(r.creado_en), pedido: r.pedido, tipo: r.proceso,
      producto: r.producto, material: r.material, operador: r.operador,
      ammm: r.anchoMM, lmm: r.largoMM,
      am: r4(r.anchoMM / 1000), lm: r4(r.largoMM / 1000),
      m2: r4(r.m2), min: r2(r.minutos), minm2: r2(r.minPorM2), muerto: r2(r.muertoMin),
      usado: r.outlier ? 'NO — se salió de la media' : 'Sí',
    });
    if (r.outlier) fila.font = { color: { argb: ROJO }, italic: true };
  });

  // ---------- Hoja 4: metodología ----------
  const h4 = wb.addWorksheet('Metodología');
  h4.getColumn(1).width = 112;
  const escribir = (txt, opts) => {
    const f = h4.addRow([txt]);
    if (opts) f.font = opts;
    return f;
  };
  escribir('CÓMO SE CALCULÓ ESTE REPORTE', { bold: true, size: 14, color: { argb: AZUL } });
  [
    '',
    '1) El ancho y el largo se capturan en milímetros; se dividen entre 1000 para pasarlos a metros.',
    '2) Metros cuadrados = ancho (m) × largo (m).',
    '3) Minutos por m² = tiempo real trabajado (min) ÷ metros cuadrados.',
    '   El tiempo real es la suma de los segmentos con "play" de cada subtarea; NO incluye tiempo muerto.',
    '4) Se excluyen los tiempos que se salen de la media con el criterio de rango intercuartil (IQR),',
    '   aplicado por separado a cada tipo de unión: se descarta lo que cae por debajo de Q1 − 1.5×IQR',
    '   o por encima de Q3 + 1.5×IQR. Con menos de 4 registros de un tipo no se descarta nada,',
    '   porque no hay datos suficientes para saber qué es un tiempo atípico.',
    '5) La cifra principal es la MEDIANA, que es más estable que el promedio cuando hay pocos datos.',
    '   El promedio se incluye al lado, por si se prefiere esa referencia.',
    '6) Solo entran procesos FINALIZADOS. Los que siguen corriendo o pausados tienen un tiempo parcial',
    '   y ensuciarían el promedio.',
    '',
  ].forEach((t) => escribir(t));

  escribir('NÚMEROS DE ESTE CORTE', { bold: true });
  escribir(`   Fecha del reporte: ${new Date().toLocaleString('es-MX')}`);
  escribir(`   Registros leídos: ${rep.totales.leidos}`);
  escribir(`   Registros usados en el análisis: ${rep.totales.usados}`);
  escribir(`   Excluidos por salirse de la media: ${rep.totales.outliers}`);
  escribir(`   Excluidos por estar incompletos o no finalizados: ${rep.totales.incompletos}`);
  escribir('');

  escribir('RANGO ACEPTADO EN CADA TIPO DE UNIÓN (minutos por m²)', { bold: true });
  rep.resumen.forEach((s) => escribir(
    s.limites
      ? `   ${s.tipo}: se aceptó entre ${r2(s.limites.lo)} y ${r2(s.limites.hi)} min/m²`
      : `   ${s.tipo}: sin filtro (solo ${s.total} registro${s.total === 1 ? '' : 's'})`
  ));
  escribir('');

  escribir('REGISTROS QUE NO ENTRARON AL ANÁLISIS', { bold: true });
  if (!rep.descartados.length) escribir('   Ninguno.');
  rep.descartados.forEach((d) => escribir(
    `   ${d.pedido ? d.pedido + ' — ' : ''}${d.producto || '(sin nombre)'} — ${d.proceso || '(sin tipo)'} — ${d.motivo}`
  ));

  // ---------- descargar ----------
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tiempo_por_m2_mexbelt_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return rep;
}
