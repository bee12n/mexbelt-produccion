// GET /api/odoo/ots — Órdenes de fabricación (OT) de Odoo listas para trabajarse en planta,
// con sus pasos (órdenes de trabajo) y el tiempo estimado de cada uno.
import { odoo } from '../../../lib/odooServer';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' });
  try {
    const ots = await odoo('mrp.production', 'search_read',
      [[['state', 'in', ['pre_cut', 'confirmed', 'progress', 'to_close']]]],
      {
        fields: ['name', 'origin', 'state', 'product_id', 'product_qty', 'width_mm_ssx', 'length_mm_ssx',
          'operation_type_id_ssx', 'workorder_ids', 'user_note_ssx', 'x_etq_cliente'],
        order: 'id desc',
        limit: 100,
      });
    const woIds = ots.flatMap((o) => o.workorder_ids);
    const wos = woIds.length
      ? await odoo('mrp.workorder', 'read', [woIds], { fields: ['id', 'production_id', 'workcenter_id', 'duration_expected', 'state'] })
      : [];
    const porOt = {};
    wos.forEach((w) => {
      const k = w.production_id[0];
      (porOt[k] = porOt[k] || []).push(w);
    });
    const salida = ots.map((o) => ({
      id: o.id,
      ot: o.name,
      pedido: o.origin || '',
      estado: o.state,
      cliente: o.x_etq_cliente || '',
      producto: o.product_id ? o.product_id[1] : '',
      piezas: o.product_qty,
      anchoMm: o.width_mm_ssx,
      largoMm: o.length_mm_ssx,
      tipo: o.operation_type_id_ssx ? o.operation_type_id_ssx[1] : '',
      indicaciones: o.user_note_ssx || '',
      pasos: (porOt[o.id] || [])
        .sort((a, b) => a.id - b.id)
        .map((w) => ({ woId: w.id, proc: w.workcenter_id[1], tiempoEstimado: w.duration_expected, estado: w.state })),
    }));
    res.status(200).json({ ots: salida });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
