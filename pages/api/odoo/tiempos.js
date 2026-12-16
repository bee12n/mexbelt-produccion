// POST /api/odoo/tiempos — Manda a Odoo los tiempos reales de la app.
// Body: { logs: [{ i, j, woId, operador, inicio, fin }], terminar: [{ i, woId }] }
//  - cada log se vuelve un registro de tiempo en la orden de trabajo de Odoo, a nombre del operador
//    (de ahí sale el costo de mano de obra en el Análisis de costos de la OT)
//  - "terminar" marca la orden de trabajo como hecha en Odoo
import { odoo, fechaOdoo } from '../../../lib/odooServer';
import { empleadoOdoo } from '../../../lib/operadoresOdoo';

let lossProductivo = null;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  const { logs = [], terminar = [] } = req.body || {};
  try {
    if (!lossProductivo) {
      const l = await odoo('mrp.workcenter.productivity.loss', 'search', [[['loss_type', '=', 'productive']]], { limit: 1 });
      lossProductivo = l[0];
    }
    const ids = [...new Set([...logs.map((l) => l.woId), ...terminar.map((t) => t.woId)])];
    const wos = ids.length
      ? await odoo('mrp.workorder', 'read', [ids], { fields: ['id', 'workcenter_id', 'production_id', 'state'] })
      : [];
    const woMap = Object.fromEntries(wos.map((w) => [w.id, w]));

    const resLogs = [];
    for (const l of logs) {
      const wo = woMap[l.woId];
      const empleado = empleadoOdoo(l.operador);
      if (!wo) { resLogs.push({ i: l.i, j: l.j, error: 'Orden de trabajo no encontrada' }); continue; }
      if (wo.state === 'cancel') { resLogs.push({ i: l.i, j: l.j, error: 'Orden de trabajo cancelada' }); continue; }
      if (!empleado) { resLogs.push({ i: l.i, j: l.j, error: `Operador "${l.operador}" no está en Odoo` }); continue; }
      try {
        const id = await odoo('mrp.workcenter.productivity', 'create', [{
          workorder_id: wo.id,
          workcenter_id: wo.workcenter_id[0],
          employee_id: empleado,
          date_start: fechaOdoo(l.inicio),
          date_end: fechaOdoo(l.fin),
          loss_id: lossProductivo,
          description: 'App mexbelt-produccion',
        }]);
        resLogs.push({ i: l.i, j: l.j, id });
      } catch (e) {
        resLogs.push({ i: l.i, j: l.j, error: e.message });
      }
    }

    const terminadas = [];
    for (const t of terminar) {
      const wo = woMap[t.woId];
      if (!wo) continue;
      if (wo.state === 'done') { terminadas.push(t.i); continue; }
      try {
        await odoo('mrp.workorder', 'button_finish', [[wo.id]]);
        terminadas.push(t.i);
      } catch (e) {
        // si Odoo no la deja terminar, se reintenta en el siguiente guardado
      }
    }
    res.status(200).json({ logs: resLogs, terminadas });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
