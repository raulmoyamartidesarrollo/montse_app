const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createEmptyWeeklySchedule,
} = require('../lib/schedules/weeklySchedule.js');

const {
  getAppointmentWeekDay,
  getAppointmentCurrentDateTime,
  isAppointmentSlotPast,
  calculateDayAvailability,
  assertAppointmentSlotAvailable,
} = require('../lib/appointments/appointmentAvailability.js');

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const DATE = '2026-12-10';

const NOW = new Date('2026-12-02T08:00:00Z');

function createInput(overrides = {}) {
  const weekly = createEmptyWeeklySchedule();

  weekly.thursday = {
    closed: false,
    periods: [
      { start: '09:00', end: '14:00' },
      { start: '16:00', end: '20:00' },
    ],
  };

  return {
    dateISO: DATE,
    weeklyConfigured: true,
    weekly,
    specialSchedules: [],
    vacations: [],
    appointments: [],
    ...overrides,
  };
}

function appointment(overrides = {}) {
  return {
    id: 'appointment-1',
    dateISO: DATE,
    startTime: '10:00',
    endTime: '11:00',
    status: 'confirmed',
    deleted: false,
    ...overrides,
  };
}

function calculate(overrides = {}, now = NOW) {
  return calculateDayAvailability(
    createInput(overrides),
    now
  );
}

function getSlot(result, startTime) {
  return result.slots.find(
    (slot) => slot.startTime === startTime
  );
}

// ==================================================
// FECHAS Y ZONA HORARIA
// ==================================================

test('Identifica correctamente el jueves', () => {
  assert.equal(
    getAppointmentWeekDay(DATE),
    'thursday'
  );
});

test('Identifica correctamente el domingo', () => {
  assert.equal(
    getAppointmentWeekDay('2026-12-13'),
    'sunday'
  );
});

test('Rechaza fechas inexistentes', () => {
  assert.throws(() =>
    getAppointmentWeekDay('2026-02-30')
  );
});

test('Obtiene la hora española en invierno', () => {
  assert.deepEqual(
    getAppointmentCurrentDateTime(
      new Date('2026-12-10T09:00:00Z')
    ),
    {
      dateISO: DATE,
      time: '10:00',
    }
  );
});

test('Obtiene la hora española en verano', () => {
  assert.deepEqual(
    getAppointmentCurrentDateTime(
      new Date('2027-07-01T09:00:00Z')
    ),
    {
      dateISO: '2027-07-01',
      time: '11:00',
    }
  );
});

test('Detecta el cambio de día en España', () => {
  assert.deepEqual(
    getAppointmentCurrentDateTime(
      new Date('2026-12-09T23:30:00Z')
    ),
    {
      dateISO: DATE,
      time: '00:30',
    }
  );
});

// ==================================================
// HORARIOS SEMANALES
// ==================================================

test('Genera nueve huecos de una hora', () => {
  const result = calculate();

  assert.equal(result.closed, false);
  assert.equal(result.source, 'weekly');
  assert.equal(result.slots.length, 9);
});

test('Genera los horarios de inicio correctos', () => {
  assert.deepEqual(
    calculate().slots.map(
      (slot) => slot.startTime
    ),
    [
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '16:00',
      '17:00',
      '18:00',
      '19:00',
    ]
  );
});

test('Todos los huecos están inicialmente disponibles', () => {
  assert.ok(
    calculate().slots.every(
      (slot) => slot.status === 'available'
    )
  );
});

test('No genera citas durante el descanso', () => {
  const result = calculate();

  assert.equal(getSlot(result, '14:00'), undefined);
  assert.equal(getSlot(result, '15:00'), undefined);
});

test('No genera citas después del cierre', () => {
  assert.equal(
    getSlot(calculate(), '20:00'),
    undefined
  );
});

test('Respeta los días cerrados del horario semanal', () => {
  const result = calculate({
    dateISO: '2026-12-13',
  });

  assert.equal(result.closed, true);
  assert.equal(result.slots.length, 0);
});

test('Bloquea reservas si no hay horario configurado', () => {
  const result = calculate({
    weeklyConfigured: false,
  });

  assert.equal(result.closed, true);
  assert.equal(result.source, 'unconfigured');
  assert.equal(result.slots.length, 0);
});

// ==================================================
// HORARIOS ESPECIALES
// ==================================================

test('El horario especial sustituye al semanal', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: DATE,
        closed: false,
        reason: 'Horario especial',
        periods: [
          { start: '10:00', end: '12:00' },
        ],
      },
    ],
  });

  assert.equal(result.source, 'special');

  assert.deepEqual(
    result.slots.map((slot) => slot.startTime),
    ['10:00', '11:00']
  );
});

test('Un festivo cerrado bloquea todo el día', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: DATE,
        closed: true,
        reason: 'Festivo',
        periods: [],
      },
    ],
  });

  assert.equal(result.closed, true);
  assert.equal(result.source, 'special');
  assert.equal(result.slots.length, 0);
});

test('Un horario especial puede abrir un domingo', () => {
  const result = calculate({
    dateISO: '2026-12-13',
    specialSchedules: [
      {
        dateISO: '2026-12-13',
        closed: false,
        reason: 'Apertura especial',
        periods: [
          { start: '09:00', end: '11:00' },
        ],
      },
    ],
  });

  assert.equal(result.closed, false);
  assert.equal(result.slots.length, 2);
});

test('Ignora horarios especiales de otras fechas', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: '2026-12-11',
        closed: true,
        reason: 'Cierre',
        periods: [],
      },
    ],
  });

  assert.equal(result.source, 'weekly');
  assert.equal(result.slots.length, 9);
});

test('Genera intervalos desde las 09:30', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: DATE,
        closed: false,
        reason: '',
        periods: [
          { start: '09:30', end: '13:30' },
        ],
      },
    ],
  });

  assert.deepEqual(
    result.slots.map((slot) => slot.startTime),
    ['09:30', '10:30', '11:30', '12:30']
  );
});

test('Descarta los minutos sobrantes', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: DATE,
        closed: false,
        reason: '',
        periods: [
          { start: '09:00', end: '11:30' },
        ],
      },
    ],
  });

  assert.equal(result.slots.length, 2);
  assert.equal(result.slots[1].endTime, '11:00');
});

test('No genera citas en tramos inferiores a una hora', () => {
  const result = calculate({
    specialSchedules: [
      {
        dateISO: DATE,
        closed: false,
        reason: '',
        periods: [
          { start: '09:00', end: '09:45' },
        ],
      },
    ],
  });

  assert.equal(result.slots.length, 0);
});

// ==================================================
// VACACIONES
// ==================================================

const vacation = {
  startDateISO: '2026-12-09',
  endDateISO: '2026-12-11',
  reason: 'Vacaciones',
};

test('Las vacaciones bloquean el día completo', () => {
  const result = calculate({
    vacations: [vacation],
  });

  assert.equal(result.closed, true);
  assert.equal(result.source, 'vacation');
  assert.equal(result.slots.length, 0);
});

test('Las vacaciones incluyen el primer día', () => {
  const result = calculate({
    dateISO: vacation.startDateISO,
    vacations: [vacation],
  });

  assert.equal(result.source, 'vacation');
});

test('Las vacaciones incluyen el último día', () => {
  const result = calculate({
    dateISO: vacation.endDateISO,
    vacations: [vacation],
  });

  assert.equal(result.source, 'vacation');
});

test('Ignora vacaciones de otras fechas', () => {
  const result = calculate({
    vacations: [
      {
        startDateISO: '2026-12-20',
        endDateISO: '2026-12-30',
        reason: '',
      },
    ],
  });

  assert.equal(result.slots.length, 9);
});

test('Las vacaciones prevalecen sobre horarios especiales', () => {
  const result = calculate({
    vacations: [vacation],
    specialSchedules: [
      {
        dateISO: DATE,
        closed: false,
        reason: 'Apertura especial',
        periods: [
          { start: '09:00', end: '12:00' },
        ],
      },
    ],
  });

  assert.equal(result.source, 'vacation');
  assert.equal(result.slots.length, 0);
});

// ==================================================
// CITAS Y SOLAPAMIENTOS
// ==================================================

test('Una cita confirmada ocupa su intervalo', () => {
  const result = calculate({
    appointments: [appointment()],
  });

  assert.equal(
    getSlot(result, '10:00').status,
    'occupied'
  );
});

test('Una cita no bloquea el intervalo anterior', () => {
  const result = calculate({
    appointments: [appointment()],
  });

  assert.equal(
    getSlot(result, '09:00').status,
    'available'
  );
});

test('Una cita no bloquea el intervalo posterior', () => {
  const result = calculate({
    appointments: [appointment()],
  });

  assert.equal(
    getSlot(result, '11:00').status,
    'available'
  );
});

test('Una cita desalineada bloquea ambos huecos afectados', () => {
  const result = calculate({
    appointments: [
      appointment({
        startTime: '09:30',
        endTime: '10:30',
      }),
    ],
  });

  assert.equal(
    getSlot(result, '09:00').status,
    'occupied'
  );

  assert.equal(
    getSlot(result, '10:00').status,
    'occupied'
  );
});

test('Una cita cancelada libera su intervalo', () => {
  const result = calculate({
    appointments: [
      appointment({ status: 'cancelled' }),
    ],
  });

  assert.equal(
    getSlot(result, '10:00').status,
    'available'
  );
});

test('Una cita eliminada libera su intervalo', () => {
  const result = calculate({
    appointments: [
      appointment({ deleted: true }),
    ],
  });

  assert.equal(
    getSlot(result, '10:00').status,
    'available'
  );
});

test('Las citas de otras fechas no bloquean el día', () => {
  const result = calculate({
    appointments: [
      appointment({ dateISO: '2026-12-11' }),
    ],
  });

  assert.equal(
    getSlot(result, '10:00').status,
    'available'
  );
});

test('Permite excluir la propia cita durante la edición', () => {
  const result = calculate({
    appointments: [appointment()],
    excludedAppointmentId: 'appointment-1',
  });

  assert.equal(
    getSlot(result, '10:00').status,
    'available'
  );
});

test('Excluir una cita no libera otras citas', () => {
  const result = calculate({
    appointments: [
      appointment(),
      appointment({
        id: 'appointment-2',
        startTime: '11:00',
        endTime: '12:00',
      }),
    ],
    excludedAppointmentId: 'appointment-1',
  });

  assert.equal(
    getSlot(result, '11:00').status,
    'occupied'
  );
});

for (const status of [
  'pending',
  'in_progress',
  'completed',
  'no_show',
]) {
  test(`La cita ${status} bloquea el hueco`, () => {
    const result = calculate({
      appointments: [appointment({ status })],
    });

    assert.equal(
      getSlot(result, '10:00').status,
      'occupied'
    );
  });
}

test('Rechaza citas con estados desconocidos', () => {
  assert.throws(() =>
    calculate({
      appointments: [
        appointment({ status: 'invalid' }),
      ],
    })
  );
});

test('Rechaza citas con duración incorrecta', () => {
  assert.throws(() =>
    calculate({
      appointments: [
        appointment({ endTime: '10:30' }),
      ],
    })
  );
});

// ==================================================
// HORAS PASADAS
// ==================================================

const SAME_DAY_NOW =
  new Date('2026-12-10T09:30:00Z');

test('Bloquea las horas anteriores a la hora actual', () => {
  const result = calculate({}, SAME_DAY_NOW);

  assert.equal(
    getSlot(result, '09:00').status,
    'past'
  );

  assert.equal(
    getSlot(result, '10:00').status,
    'past'
  );
});

test('Permite reservar horas futuras del mismo día', () => {
  const result = calculate({}, SAME_DAY_NOW);

  assert.equal(
    getSlot(result, '11:00').status,
    'available'
  );
});

test('Bloquea un hueco que comienza en la hora actual', () => {
  assert.equal(
    isAppointmentSlotPast(
      DATE,
      '10:30',
      SAME_DAY_NOW
    ),
    true
  );
});

test('Bloquea todos los huecos de fechas pasadas', () => {
  const result = calculate(
    {},
    new Date('2026-12-11T08:00:00Z')
  );

  assert.ok(
    result.slots.every(
      (slot) => slot.status === 'past'
    )
  );
});

test('Conserva el estado ocupado de citas pasadas', () => {
  const result = calculate(
    {
      appointments: [appointment()],
    },
    SAME_DAY_NOW
  );

  assert.equal(
    getSlot(result, '10:00').status,
    'occupied'
  );
});

// ==================================================
// VALIDACIÓN FINAL DE RESERVA
// ==================================================

test('Permite reservar un hueco disponible', () => {
  assert.deepEqual(
    assertAppointmentSlotAvailable(
      calculate(),
      '09:00'
    ),
    {
      startTime: '09:00',
      endTime: '10:00',
      status: 'available',
    }
  );
});

test('Impide reservar un hueco ocupado', () => {
  const result = calculate({
    appointments: [appointment()],
  });

  assert.throws(
    () => assertAppointmentSlotAvailable(
      result,
      '10:00'
    ),
    { code: 'already-exists' }
  );
});

test('Impide reservar durante el descanso', () => {
  assert.throws(
    () => assertAppointmentSlotAvailable(
      calculate(),
      '14:00'
    ),
    { code: 'failed-precondition' }
  );
});

test('Impide reservar fuera de los intervalos generados', () => {
  assert.throws(
    () => assertAppointmentSlotAvailable(
      calculate(),
      '09:15'
    ),
    { code: 'failed-precondition' }
  );
});

test('Impide reservar durante vacaciones', () => {
  const result = calculate({
    vacations: [vacation],
  });

  assert.throws(
    () => assertAppointmentSlotAvailable(
      result,
      '09:00'
    ),
    { code: 'failed-precondition' }
  );
});

test('Impide reservar una hora pasada', () => {
  const result = calculate({}, SAME_DAY_NOW);

  assert.throws(
    () => assertAppointmentSlotAvailable(
      result,
      '09:00'
    ),
    { code: 'failed-precondition' }
  );
});
