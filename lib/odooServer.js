// Conexión a Odoo — SOLO SERVIDOR (se usa desde pages/api/odoo/*).
// La llave vive en variables de entorno (Vercel > Settings > Environment Variables
// o .env.local en la compu); nunca se manda al navegador.
//   ODOO_URL      https://sansanjo-tech-mexbelt.odoo.com
//   ODOO_DB       sansanjo-tech-mexbelt-main-43078009
//   ODOO_USER     correo del usuario de Odoo con el que se conecta la app
//   ODOO_API_KEY  llave de API de ese usuario (Preferencias > Seguridad > Llaves de API)

const URL_ODOO = process.env.ODOO_URL;
const DB = process.env.ODOO_DB;
const USER = process.env.ODOO_USER;
const KEY = process.env.ODOO_API_KEY;

let uidCache = null;

async function rpc(service, method, args) {
  if (!URL_ODOO || !DB || !USER || !KEY) {
    throw new Error('Faltan las variables ODOO_URL / ODOO_DB / ODOO_USER / ODOO_API_KEY.');
  }
  const res = await fetch(`${URL_ODOO}/jsonrpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }),
  });
  const j = await res.json();
  if (j.error) throw new Error((j.error.data && j.error.data.message) || j.error.message);
  return j.result;
}

async function uid() {
  if (uidCache) return uidCache;
  uidCache = await rpc('common', 'authenticate', [DB, USER, KEY, {}]);
  if (!uidCache) throw new Error('Odoo rechazó el usuario o la llave de API.');
  return uidCache;
}

export async function odoo(model, method, args = [], kw = {}) {
  return rpc('object', 'execute_kw', [DB, await uid(), KEY, model, method, args, kw]);
}

// "2026-12-16T15:00:00.000Z" -> "2026-12-16 15:00:00" (Odoo guarda en UTC)
export function fechaOdoo(iso) {
  return new Date(iso).toISOString().slice(0, 19).replace('T', ' ');
}
