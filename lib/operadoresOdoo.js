// Operadores de planta y su empleado en Odoo (hr.employee id).
// Son los que siguen trabajando y están dados de alta en las estaciones de Odoo (16-dic-2026).
// Para agregar a alguien: darlo de alta en Odoo (Empleados y en las estaciones de trabajo)
// y agregar aquí su nombre con el id del empleado.
const operadoresOdoo = {
  'Enoc Salazar': 120,
  'Jose Garibaldi': 128,
  'Erick Ramirez': 121,
  'Jesus Martinez': 125,
  'Cristopher Olvera': 118,
  'Raymundo Rodarte': 140,
  'Julio Cesar Martinez': 132,
  'Miguel Garcia': 137,
  'Alfredo Gonzalez': 127,
  'Andrea Alvarez': 116,
};

// Apodos que se han escrito a mano en la app, para no perder el historial.
const apodos = {
  ray: 'Raymundo Rodarte',
  raymundo: 'Raymundo Rodarte',
  mike: 'Miguel Garcia',
  miguel: 'Miguel Garcia',
  alfredo: 'Alfredo Gonzalez',
  cesar: 'Julio Cesar Martinez',
  'cesar rivera': 'Julio Cesar Martinez',
  'julio cesar': 'Julio Cesar Martinez',
  jose: 'Jose Garibaldi',
  eleazar: 'Jose Garibaldi',
  gael: 'Cristopher Olvera',
  cristopher: 'Cristopher Olvera',
  enoc: 'Enoc Salazar',
  erick: 'Erick Ramirez',
  jesus: 'Jesus Martinez',
};

function normalizar(t) {
  return (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Devuelve el id de empleado de Odoo para un nombre de operador (o null si no se reconoce).
export function empleadoOdoo(nombre) {
  const n = normalizar(nombre);
  if (!n) return null;
  for (const [k, id] of Object.entries(operadoresOdoo)) {
    if (normalizar(k) === n) return id;
  }
  if (apodos[n]) return operadoresOdoo[apodos[n]];
  return null;
}

export default operadoresOdoo;
