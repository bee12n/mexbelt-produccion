import { useState } from 'react';
import operadores from '../lib/operadores';

export default function SeleccionOperadorModal({ subtareaNombre, operadorDefault, onConfirm, onCancel }) {
  const [seleccionado, setSeleccionado] = useState(operadorDefault || '');

  function confirmar() {
    if (!seleccionado) return;
    onConfirm(seleccionado);
  }

  return (
    <div className="overlay">
      <div className="modal">
        <h3>¿Quién va a trabajar esto?</h3>
        <p className="modal-sub">{subtareaNombre}</p>

        <div className="field">
          <label>OPERADOR</label>
          <select value={seleccionado} onChange={(e) => setSeleccionado(e.target.value)} autoFocus>
            <option value="">Selecciona...</option>
            {operadores.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCancel}>Cancelar</button>
          <button type="button" className="btn btn-orange" disabled={!seleccionado} onClick={confirmar}>Iniciar</button>
        </div>
      </div>
    </div>
  );
}
