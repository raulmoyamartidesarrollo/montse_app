const test = require('node:test');
const assert = require('node:assert/strict');

const {
  appointmentMinutesToTime,
  calculateAppointmentEndTime,
  validateAppointmentTimeRange,
  doAppointmentTimesOverlap,
  appointmentBlocksAvailability,
  isValidAppointmentStatus,
  isValidAppointmentRecurrenceInterval,
  validateAppointmentNotes,
} = require('../lib/appointments/appointmentValidation.js');

const {
  addAppointmentDays,
  validateAppointmentBookingDate,
  validateAppointmentRecurrence,
  generateAppointmentDates,
} = require('../lib/appointments/appointmentRecurrence.js');

const TODAY = '2026-12-02';

const range = (startTime, endTime) => ({
  startTime,
  endTime,
});

const recurrence = (intervalWeeks, count) => ({
  intervalWeeks,
  end: {
    type: 'count',
    count,
  },
});

// ==================================================
// CONVERSIÓN DE HORAS
// ==================================================

test('Convierte 540 minutos en 09:00', () => {
  assert.equal(appointmentMinutesToTime(540), '09:00');
});

test('Convierte 570 minutos en 09:30', () => {
  assert.equal(appointmentMinutesToTime(570), '09:30');
});

test('Rechaza minutos negativos', () => {
  assert.throws(() => appointmentMinutesToTime(-1));
});

test('Rechaza minutos superiores al día', () => {
  assert.throws(() => appointmentMinutesToTime(1440));
});

test('Rechaza minutos decimales', () => {
  assert.throws(() => appointmentMinutesToTime(540.5));
});

// ==================================================
// DURACIÓN DE CITAS
// ==================================================

test('Calcula una cita de 60 minutos', () => {
  assert.equal(calculateAppointmentEndTime('09:00'), '10:00');
});

test('Calcula una cita que comienza a las 09:30', () => {
  assert.equal(calculateAppointmentEndTime('09:30'), '10:30');
});

test('Rechaza una hora incorrecta', () => {
  assert.throws(() => calculateAppointmentEndTime('25:00'));
});

test('Rechaza citas que terminan a medianoche', () => {
  assert.throws(() => calculateAppointmentEndTime('23:00'));
});

test('Acepta una duración de 60 minutos', () => {
  assert.deepEqual(
    validateAppointmentTimeRange(range('09:00', '10:00')),
    range('09:00', '10:00')
  );
});

test('Rechaza una duración de 30 minutos', () => {
  assert.throws(() =>
    validateAppointmentTimeRange(range('09:00', '09:30'))
  );
});

test('Rechaza una duración de 90 minutos', () => {
  assert.throws(() =>
    validateAppointmentTimeRange(range('09:00', '10:30'))
  );
});

// ==================================================
// SOLAPAMIENTOS
// ==================================================

test('Permite una cita inmediatamente anterior', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('09:00', '10:00')
    ),
    false
  );
});

test('Permite una cita inmediatamente posterior', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('11:00', '12:00')
    ),
    false
  );
});

test('Detecta dos citas a la misma hora', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('10:00', '11:00')
    ),
    true
  );
});

test('Detecta un solapamiento anterior', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('09:30', '10:30')
    ),
    true
  );
});

test('Detecta un solapamiento posterior', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('10:30', '11:30')
    ),
    true
  );
});

test('Detecta un solapamiento de un minuto', () => {
  assert.equal(
    doAppointmentTimesOverlap(
      range('10:00', '11:00'),
      range('10:59', '11:59')
    ),
    true
  );
});

// ==================================================
// OCUPACIÓN SEGÚN ESTADO
// ==================================================

for (const status of [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'no_show',
]) {
  test(`La cita ${status} ocupa el horario`, () => {
    assert.equal(
      appointmentBlocksAvailability({
        ...range('10:00', '11:00'),
        status,
        deleted: false,
      }),
      true
    );
  });
}

test('Una cita cancelada libera el horario', () => {
  assert.equal(
    appointmentBlocksAvailability({
      ...range('10:00', '11:00'),
      status: 'cancelled',
      deleted: false,
    }),
    false
  );
});

test('Una cita eliminada libera el horario', () => {
  assert.equal(
    appointmentBlocksAvailability({
      ...range('10:00', '11:00'),
      status: 'confirmed',
      deleted: true,
    }),
    false
  );
});

// ==================================================
// ESTADOS Y OBSERVACIONES
// ==================================================

test('Acepta un estado válido', () => {
  assert.equal(isValidAppointmentStatus('confirmed'), true);
});

test('Rechaza un estado desconocido', () => {
  assert.equal(isValidAppointmentStatus('unknown'), false);
});

test('Normaliza las observaciones', () => {
  assert.equal(
    validateAppointmentNotes('  Primera visita  '),
    'Primera visita'
  );
});

test('Acepta observaciones vacías', () => {
  assert.equal(validateAppointmentNotes(''), '');
});

test('Acepta 1000 caracteres', () => {
  assert.equal(
    validateAppointmentNotes('a'.repeat(1000)).length,
    1000
  );
});

test('Rechaza más de 1000 caracteres', () => {
  assert.throws(() =>
    validateAppointmentNotes('a'.repeat(1001))
  );
});

test('Rechaza observaciones que no sean texto', () => {
  assert.throws(() => validateAppointmentNotes(null));
});

// ==================================================
// FECHAS
// ==================================================

test('Calcula correctamente el cambio de mes', () => {
  assert.equal(
    addAppointmentDays('2026-12-30', 7),
    '2027-01-06'
  );
});

test('Calcula correctamente un año bisiesto', () => {
  assert.equal(
    addAppointmentDays('2028-02-28', 1),
    '2028-02-29'
  );
});

test('Rechaza una fecha inexistente', () => {
  assert.throws(() =>
    addAppointmentDays('2026-02-30', 7)
  );
});

test('Permite reservar en la fecha actual', () => {
  assert.equal(
    validateAppointmentBookingDate(TODAY, TODAY),
    TODAY
  );
});

test('Rechaza fechas pasadas', () => {
  assert.throws(() =>
    validateAppointmentBookingDate('2026-12-01', TODAY)
  );
});

test('Permite reservar con 365 días de antelación', () => {
  assert.equal(
    validateAppointmentBookingDate('2027-12-02', TODAY),
    '2027-12-02'
  );
});

test('Rechaza reservas con más de 365 días', () => {
  assert.throws(() =>
    validateAppointmentBookingDate('2027-12-03', TODAY)
  );
});

// ==================================================
// FRECUENCIAS RECURRENTES
// ==================================================

for (const interval of [1, 2, 3, 4]) {
  test(`Acepta una frecuencia de ${interval} semanas`, () => {
    assert.equal(
      isValidAppointmentRecurrenceInterval(interval),
      true
    );
  });

  test(`Genera citas cada ${interval} semanas`, () => {
    const dates = generateAppointmentDates(
      TODAY,
      recurrence(interval, 3),
      TODAY
    );

    assert.deepEqual(dates, [
      TODAY,
      addAppointmentDays(TODAY, interval * 7),
      addAppointmentDays(TODAY, interval * 14),
    ]);
  });
}

test('Rechaza una frecuencia de 5 semanas', () => {
  assert.throws(() =>
    validateAppointmentRecurrence(recurrence(5, 3))
  );
});

test('Rechaza una frecuencia enviada como texto', () => {
  assert.throws(() =>
    validateAppointmentRecurrence(recurrence('2', 3))
  );
});

test('Rechaza una serie de una sola cita', () => {
  assert.throws(() =>
    validateAppointmentRecurrence(recurrence(1, 1))
  );
});

test('Rechaza una serie de 53 citas', () => {
  assert.throws(() =>
    validateAppointmentRecurrence(recurrence(1, 53))
  );
});

test('Rechaza un número decimal de citas', () => {
  assert.throws(() =>
    validateAppointmentRecurrence(recurrence(1, 2.5))
  );
});

test('Rechaza campos adicionales', () => {
  assert.throws(() =>
    validateAppointmentRecurrence({
      ...recurrence(1, 3),
      unexpected: true,
    })
  );
});

// ==================================================
// GENERACIÓN DE SERIES
// ==================================================

test('Genera una cita sin recurrencia', () => {
  assert.deepEqual(
    generateAppointmentDates(TODAY, undefined, TODAY),
    [TODAY]
  );
});

test('Genera una serie de 52 citas semanales', () => {
  const dates = generateAppointmentDates(
    TODAY,
    recurrence(1, 52),
    TODAY
  );

  assert.equal(dates.length, 52);
  assert.equal(dates[0], TODAY);
  assert.equal(dates[51], '2027-11-24');
});

test('Rechaza una serie que supera la antelación máxima', () => {
  assert.throws(() =>
    generateAppointmentDates(
      TODAY,
      recurrence(4, 52),
      TODAY
    )
  );
});

test('Genera una serie hasta una fecha inclusiva', () => {
  assert.deepEqual(
    generateAppointmentDates(
      TODAY,
      {
        intervalWeeks: 1,
        end: {
          type: 'date',
          endDateISO: '2026-12-16',
        },
      },
      TODAY
    ),
    [
      '2026-12-02',
      '2026-12-09',
      '2026-12-16',
    ]
  );
});

test('No añade citas posteriores a la fecha límite', () => {
  assert.deepEqual(
    generateAppointmentDates(
      TODAY,
      {
        intervalWeeks: 1,
        end: {
          type: 'date',
          endDateISO: '2026-12-15',
        },
      },
      TODAY
    ),
    [
      '2026-12-02',
      '2026-12-09',
    ]
  );
});

test('Rechaza una fecha final anterior al inicio', () => {
  assert.throws(() =>
    generateAppointmentDates(
      '2026-12-10',
      {
        intervalWeeks: 1,
        end: {
          type: 'date',
          endDateISO: '2026-12-05',
        },
      },
      TODAY
    )
  );
});

test('Rechaza una serie por fecha con una sola cita', () => {
  assert.throws(() =>
    generateAppointmentDates(
      TODAY,
      {
        intervalWeeks: 1,
        end: {
          type: 'date',
          endDateISO: '2026-12-05',
        },
      },
      TODAY
    )
  );
});

test('Mantiene las fechas durante el cambio horario', () => {
  assert.deepEqual(
    generateAppointmentDates(
      '2027-03-21',
      recurrence(1, 3),
      TODAY
    ),
    [
      '2027-03-21',
      '2027-03-28',
      '2027-04-04',
    ]
  );
});
