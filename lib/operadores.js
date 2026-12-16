// Catálogo de operadores de planta, mostrados como "Primer nombre Primer apellido".
// 16-dic-2026: solo los que siguen trabajando y existen en Odoo (ver lib/operadoresOdoo.js).
// Para agregar o quitar gente, edita lib/operadoresOdoo.js.
import operadoresOdoo from './operadoresOdoo';

const operadores = Object.keys(operadoresOdoo);

export default operadores;
