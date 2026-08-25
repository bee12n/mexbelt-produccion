// El ancho y el largo de una banda SIEMPRE se capturan y se guardan en milímetros.
//
// Históricamente las columnas de la base se llamaban `ancho_in` y `largo_m`, nombres
// heredados de una versión anterior que sugerían pulgadas y metros. El dato nunca fue
// eso: siempre fueron milímetros. La migración al final de supabase_schema.sql las
// renombra a `ancho_mm` y `largo_mm`.
//
// Este módulo existe para que el renombre no tenga que ser simultáneo con el deploy:
// la app lee cualquiera de los dos nombres, y al escribir intenta con los nuevos y
// cae de vuelta a los viejos si la base todavía no está migrada. Así el orden entre
// "correr el SQL" y "publicar el código" deja de importar.
//
// Una vez migrada la base y con el código desplegado, el fallback deja de usarse;
// se puede quitar sin prisa.

// Postgres: 42703 = undefined_column. PostgREST responde PGRST204 cuando el cliente
// manda una columna que no existe en su caché de esquema.
const CODIGOS_COLUMNA_INEXISTENTE = ['42703', 'PGRST204'];

function esColumnaInexistente(error) {
  if (!error) return false;
  if (CODIGOS_COLUMNA_INEXISTENTE.includes(error.code)) return true;
  const msg = `${error.message || ''} ${error.details || ''}`.toLowerCase();
  return msg.includes('ancho_mm') || msg.includes('largo_mm');
}

// --- lectura ---

const aNumero = (v) => {
  const n = Number(v);
  return isFinite(n) ? n : null;
};

// Ancho en milímetros, venga de la columna nueva o de la vieja.
export function anchoMm(r) {
  return aNumero(r?.ancho_mm ?? r?.ancho_in);
}

// Largo en milímetros, venga de la columna nueva o de la vieja.
export function largoMm(r) {
  return aNumero(r?.largo_mm ?? r?.largo_in ?? r?.largo_m);
}

// Área en metros cuadrados: se pasa cada medida de mm a m y se multiplican.
// Devuelve null si falta alguna medida o no es positiva.
export function metrosCuadrados(r) {
  const a = anchoMm(r);
  const l = largoMm(r);
  if (a == null || l == null || a <= 0 || l <= 0) return null;
  return (a / 1000) * (l / 1000);
}

// Texto "600 x 3000 mm" para las tarjetas y tablas.
export function medidasTexto(r) {
  const a = anchoMm(r);
  const l = largoMm(r);
  if (a == null || l == null) return 'sin medidas';
  return `${a} x ${l} mm`;
}

// --- escritura ---

// Inserta un proceso usando los nombres de columna nuevos; si la base todavía no está
// migrada, reintenta una sola vez con los viejos. `fila` va sin las medidas: se le
// añaden aquí con el nombre que corresponda.
export async function insertarProcesoConMedidas(supabase, fila, { anchoMm: a, largoMm: l }) {
  const nuevo = { ...fila, ancho_mm: a, largo_mm: l };
  const { error } = await supabase.from('procesos').insert([nuevo]);
  if (!error) return { error: null };
  if (!esColumnaInexistente(error)) return { error };

  // Base sin migrar: usa los nombres heredados.
  const viejo = { ...fila, ancho_in: a, largo_m: l };
  return supabase.from('procesos').insert([viejo]);
}
