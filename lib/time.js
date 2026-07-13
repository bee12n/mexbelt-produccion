export function elapsedSeconds(r) {
  let total = 0;
  const now = Date.now();
  (r.segmentos || []).forEach((s) => {
    const fin = s.fin ? new Date(s.fin).getTime() : now;
    total += Math.max(0, (fin - new Date(s.inicio).getTime()) / 1000);
  });
  return Math.floor(total);
}

export function formatDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

// Tiempo real total de un proceso = suma del tiempo real de cada una de sus subtareas.
// Funciona aunque una subtarea esté corriendo (sigue sumando hasta "ahora").
// Si el registro es de antes de este cambio (no tiene subtareas, solo el "segmentos" viejo
// a nivel proceso), cae de vuelta a ese cálculo para no perder el historial.
export function procesoElapsedSeconds(r) {
  if (r.subtareas && r.subtareas.length) {
    return r.subtareas.reduce((acc, s) => acc + elapsedSeconds(s), 0);
  }
  return elapsedSeconds(r);
}

// Convierte minutos estimados (enteros) a la misma máscara HH:MM:SS que usan los timers reales.
export function formatMinutos(totalMinutos) {
  return formatDuration(Math.round(totalMinutos * 60));
}

// --- Horario laboral (hora de Monterrey, N.L. — UTC-6 fijo, sin horario de verano) ---
const MEXICO_UTC_OFFSET_HORAS = 6; // Monterrey = UTC - 6 todo el año, desde la reforma de 2022
// Jornada de producción: 8:00–13:00 y 14:00–18:00. La hora de comida (1–2pm) no
// cuenta ni como trabajo ni como tiempo muerto: simplemente no es parte de la jornada.
const VENTANAS_LABORALES = [
  [8, 13],
  [14, 18],
];

// Segundos "hábiles" entre dos fechas: solo cuenta el tiempo dentro de la jornada
// laboral (8am-1pm y 2pm-6pm, hora de Monterrey) de cada día, excluyendo sábados
// y domingos por completo. La noche, la hora de comida y el fin de semana NO se
// contabilizan como tiempo muerto.
export function segundosHabilesEntre(inicioDate, finDate) {
  const OFFSET_MS = MEXICO_UTC_OFFSET_HORAS * 3600 * 1000;
  const DIA_MS = 24 * 3600 * 1000;
  const HORA_MS = 3600 * 1000;

  // Restamos el offset para "leer" la hora de Monterrey usando los métodos UTC de Date.
  const inicioMx = inicioDate.getTime() - OFFSET_MS;
  const finMx = finDate.getTime() - OFFSET_MS;
  if (finMx <= inicioMx) return 0;

  let total = 0;
  let diaCursor = Math.floor(inicioMx / DIA_MS) * DIA_MS;

  while (diaCursor < finMx) {
    const diaSemana = new Date(diaCursor).getUTCDay(); // 0 = domingo, 6 = sábado
    const esFinDeSemana = diaSemana === 0 || diaSemana === 6;
    if (!esFinDeSemana) {
      for (const [horaIni, horaFin] of VENTANAS_LABORALES) {
        const laboralInicio = diaCursor + horaIni * HORA_MS;
        const laboralFin = diaCursor + horaFin * HORA_MS;
        const solapeInicio = Math.max(inicioMx, laboralInicio);
        const solapeFin = Math.min(finMx, laboralFin);
        if (solapeFin > solapeInicio) total += (solapeFin - solapeInicio);
      }
    }
    diaCursor += DIA_MS;
  }
  return Math.max(0, Math.floor(total / 1000));
}

// Igual que elapsedSeconds, pero solo cuenta los segundos de cada segmento que caen
// DENTRO de la jornada laboral (ver segundosHabilesEntre). Existe para que, al calcular
// tiempo muerto, "trabajado" se mida con la misma vara que "transcurrido": si alguien
// deja una subtarea corriendo en la hora de comida, en la noche o en fin de semana, esos
// minutos no cuentan como trabajo — pero tampoco deben "regalar" tiempo muerto, que es
// justo lo que pasaba antes al restar un trabajado sin filtrar contra un transcurrido
// que sí estaba filtrado por jornada.
export function elapsedSecondsHabiles(r) {
  let total = 0;
  const now = new Date();
  (r.segmentos || []).forEach((s) => {
    const fin = s.fin ? new Date(s.fin) : now;
    total += segundosHabilesEntre(new Date(s.inicio), fin);
  });
  return total;
}

// Versión "hábil" de procesoElapsedSeconds — mismo criterio de fallback para no perder
// historial de registros anteriores a este cambio.
export function procesoElapsedSecondsHabiles(r) {
  if (r.subtareas && r.subtareas.length) {
    return r.subtareas.reduce((acc, s) => acc + elapsedSecondsHabiles(s), 0);
  }
  return elapsedSecondsHabiles(r);
}

// Encuentra el timestamp del primer "play" dado en cualquier subtarea del proceso
// (el inicio del segmento más antiguo). Si nadie le ha dado play todavía, regresa null.
function primerPlaySubtarea(r) {
  let min = null;
  (r.subtareas || []).forEach((s) => {
    (s.segmentos || []).forEach((seg) => {
      const t = new Date(seg.inicio).getTime();
      if (min === null || t < min) min = t;
    });
  });
  return min !== null ? new Date(min) : null;
}

// Tiempo muerto de un proceso: tiempo HÁBIL transcurrido desde que se le dio play
// a la primera subtarea hasta ahora (o hasta que se finalizó), menos el tiempo HÁBIL
// trabajado (suma de segmentos, filtrada por la misma jornada laboral). Esto captura
// pausas, cambios de turno, o huecos donde nadie trabajó esa banda DENTRO de jornada.
// Importante: "trabajado" se filtra por jornada igual que "transcurrido" — si no
// filtráramos, una subtarea corriendo en la hora de comida o fuera de horario le
// restaría tiempo muerto a la tarjeta sin haber tapado ningún hueco real (porque el
// transcurrido no avanza en esas horas, pero el trabajado sí avanzaría). Con ambos
// medidos igual, la comida, la noche y el fin de semana quedan neutrales: ni suman
// ni restan tiempo muerto. Si aún no se le ha dado play a ninguna subtarea, el
// tiempo muerto es 0 — no cuenta el tiempo que la tarjeta esperó sin empezar.
export function tiempoMuertoSeconds(r) {
  const inicio = primerPlaySubtarea(r);
  if (!inicio) return 0;
  const fin = r.finalizado_en ? new Date(r.finalizado_en) : new Date();
  const transcurrido = segundosHabilesEntre(inicio, fin);
  const trabajado = procesoElapsedSecondsHabiles(r);
  return Math.max(0, Math.floor(transcurrido - trabajado));
}

// Desglosa el tiempo trabajado en un proceso por operador Y por subproceso, usando
// el nombre guardado en cada segmento (para capturar rotación de personal entre
// bandas). Si un segmento es de antes de este cambio y no tiene operador guardado,
// se le atribuye al operador principal de la tarjeta para no perder ese historial.
// Devuelve un arreglo de { operador, subproceso, segundos } — una fila por cada
// combinación operador+subproceso que tuvo tiempo registrado.
export function tiempoPorOperadorYSubtarea(r) {
  const mapa = {};
  (r.subtareas || []).forEach((s) => {
    (s.segmentos || []).forEach((seg) => {
      const nombre = seg.operador || r.operador;
      const clave = nombre + '||' + s.proc;
      const fin = seg.fin ? new Date(seg.fin).getTime() : Date.now();
      const secs = Math.max(0, (fin - new Date(seg.inicio).getTime()) / 1000);
      if (!mapa[clave]) mapa[clave] = { operador: nombre, subproceso: s.proc, segundos: 0 };
      mapa[clave].segundos += secs;
    });
  });
  return Object.values(mapa);
}

// Desglosa el tiempo trabajado en un proceso por operador, usando el nombre guardado
// en cada segmento (para capturar rotación de personal entre bandas). Si un segmento
// es de antes de este cambio y no tiene operador guardado, se le atribuye al operador
// principal de la tarjeta para no perder ese historial.
export function tiempoPorOperador(r) {
  const mapa = {};
  (r.subtareas || []).forEach((s) => {
    (s.segmentos || []).forEach((seg) => {
      const nombre = seg.operador || r.operador;
      const fin = seg.fin ? new Date(seg.fin).getTime() : Date.now();
      const secs = Math.max(0, (fin - new Date(seg.inicio).getTime()) / 1000);
      mapa[nombre] = (mapa[nombre] || 0) + secs;
    });
  });
  return mapa;
}

export function formatFecha(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('es-MX', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
