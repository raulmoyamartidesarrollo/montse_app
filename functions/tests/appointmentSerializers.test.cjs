const test = require('node:test');
const assert = require('node:assert/strict');

const {
  serializeAvailabilityWeeklySchedule,
  serializeAvailabilitySpecialSchedule,
  serializeAvailabilityVacation,
  serializeAvailabilityAppointment,
} = require('../lib/appointments/appointmentSerializers.js');

const {
  createEmptyWeeklySchedule,
} = require('../lib/schedules/weeklySchedule.js');

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createSnapshot(id, data, exists = true) {
  return {
    id,
    exists,
    data: () => data,
  };
}

function createWeeklySchedule() {
  const weekly = createEmptyWeeklySchedule();

  weekly.monday = {
    closed: false,
    periods: [
      { start: '09:00', end: '14:00' },
      { start: '16:00', end: '20:00' },
    ],
  };

  return weekly;
}

function createSpecialSchedule(overrides = {}) {
  return {
    dateISO: '2026-12-08',
    closed: false,
    periods: [
      { start: '09:00', end: '13:00' },
    ],
    reason: 'Horario especial',
    ...overrides,
  };
}

function createVacation(overrides = {}) {
  return {
    startDateISO: '2026-12-24',
    endDateISO: '2027-01-06',
    reason: 'Vacaciones de Navidad',
    ...overrides,
  };
}

function createAppointment(overrides = {}) {
  return {
    dateISO: '2026-12-10',
    startTime: '09:00',
    endTime: '10:00',
    status: 'confirmed',
    deleted: false,
    ...overrides,
  };
}

const vacationId = 'ABCDEFGHIJKLMNOPQRST';

const storedError = {
  code: 'failed-precondition',
};

// ==================================================
// HORARIO SEMANAL
// ==================================================

test('Horario semanal inexistente', () => {
  const result =
    serializeAvailabilityWeeklySchedule(undefined);

  assert.equal(result.weeklyConfigured, false);

  assert.deepEqual(
    result.weekly,
    createEmptyWeeklySchedule()
  );
});

test('Horario semanal sin configurar', () => {
  const result =
    serializeAvailabilityWeeklySchedule({});

  assert.equal(result.weeklyConfigured, false);
});

test('Horario semanal desactivado explícitamente', () => {
  const result =
    serializeAvailabilityWeeklySchedule({
      weeklyConfigured: false,
    });

  assert.equal(result.weeklyConfigured, false);
});

test('Horario semanal configurado correctamente', () => {
  const weekly = createWeeklySchedule();

  const result =
    serializeAvailabilityWeeklySchedule({
      weeklyConfigured: true,
      weekly,
    });

  assert.equal(result.weeklyConfigured, true);
  assert.deepEqual(result.weekly, weekly);
});

test('Ignora campos adicionales de configuración', () => {
  const weekly = createWeeklySchedule();

  const result =
    serializeAvailabilityWeeklySchedule({
      weeklyConfigured: true,
      weekly,
      weeklyUpdatedBy: 'owner-test',
      otherSetting: true,
    });

  assert.deepEqual(result, {
    weeklyConfigured: true,
    weekly,
  });
});

const invalidWeeklySchedules = [
  ['Nulo', null],
  ['Array', []],
  ['Cadena', 'schedule'],
  ['Número', 123],
  ['Estado como texto', {
    weeklyConfigured: 'true',
  }],
  ['Estado nulo', {
    weeklyConfigured: null,
  }],
  ['Configurado sin horario', {
    weeklyConfigured: true,
  }],
  ['Configurado con horario nulo', {
    weeklyConfigured: true,
    weekly: null,
  }],
  ['Horario sin estado', {
    weekly: createWeeklySchedule(),
  }],
  ['Horario con estado desactivado', {
    weeklyConfigured: false,
    weekly: createWeeklySchedule(),
  }],
  ['Horario incompleto', {
    weeklyConfigured: true,
    weekly: {},
  }],
];

for (const [name, value] of invalidWeeklySchedules) {
  test(`Rechaza horario semanal: ${name}`, () => {
    assert.throws(
      () => serializeAvailabilityWeeklySchedule(value),
      storedError
    );
  });
}

test('Rechaza tramos semanales solapados', () => {
  const weekly = createWeeklySchedule();

  weekly.monday.periods = [
    { start: '09:00', end: '12:00' },
    { start: '11:00', end: '14:00' },
  ];

  assert.throws(
    () => serializeAvailabilityWeeklySchedule({
      weeklyConfigured: true,
      weekly,
    }),
    storedError
  );
});

// ==================================================
// HORARIOS ESPECIALES
// ==================================================

test('Serializa un horario especial válido', () => {
  const data = createSpecialSchedule();

  const result =
    serializeAvailabilitySpecialSchedule(
      createSnapshot(data.dateISO, data)
    );

  assert.deepEqual(result, data);
});

test('Serializa un festivo cerrado', () => {
  const data = createSpecialSchedule({
    closed: true,
    periods: [],
    reason: 'Festivo nacional',
  });

  const result =
    serializeAvailabilitySpecialSchedule(
      createSnapshot(data.dateISO, data)
    );

  assert.equal(result.closed, true);
  assert.deepEqual(result.periods, []);
});

test('Normaliza el motivo del horario especial', () => {
  const data = createSpecialSchedule({
    reason: '  Festivo nacional  ',
  });

  const result =
    serializeAvailabilitySpecialSchedule(
      createSnapshot(data.dateISO, data)
    );

  assert.equal(result.reason, 'Festivo nacional');
});

test('No devuelve auditoría del horario especial', () => {
  const data = createSpecialSchedule({
    createdBy: 'owner-test',
    updatedBy: 'owner-test',
    createdAt: 'test',
    updatedAt: 'test',
  });

  const result =
    serializeAvailabilitySpecialSchedule(
      createSnapshot(data.dateISO, data)
    );

  assert.deepEqual(
    result,
    createSpecialSchedule()
  );
});

test('Rechaza horario especial inexistente', () => {
  assert.throws(
    () => serializeAvailabilitySpecialSchedule(
      createSnapshot('2026-12-08', undefined, false)
    ),
    storedError
  );
});

test('Rechaza horario especial sin datos', () => {
  assert.throws(
    () => serializeAvailabilitySpecialSchedule(
      createSnapshot('2026-12-08', undefined)
    ),
    storedError
  );
});

test('Rechaza fecha diferente al identificador', () => {
  assert.throws(
    () => serializeAvailabilitySpecialSchedule(
      createSnapshot(
        '2026-12-09',
        createSpecialSchedule()
      )
    ),
    storedError
  );
});

const invalidSpecialSchedules = [
  ['Fecha inexistente', {
    dateISO: '2026-02-30',
  }],
  ['Estado incorrecto', {
    closed: 'false',
  }],
  ['Abierto sin tramos', {
    periods: [],
  }],
  ['Cerrado con tramos', {
    closed: true,
  }],
  ['Hora incorrecta', {
    periods: [
      { start: '25:00', end: '26:00' },
    ],
  }],
  ['Tramos solapados', {
    periods: [
      { start: '09:00', end: '12:00' },
      { start: '11:00', end: '13:00' },
    ],
  }],
  ['Motivo incorrecto', {
    reason: 123,
  }],
  ['Motivo demasiado largo', {
    reason: 'a'.repeat(201),
  }],
];

for (const [name, overrides] of invalidSpecialSchedules) {
  test(`Rechaza horario especial: ${name}`, () => {
    const data = createSpecialSchedule(overrides);

    assert.throws(
      () => serializeAvailabilitySpecialSchedule(
        createSnapshot(data.dateISO, data)
      ),
      storedError
    );
  });
}

// ==================================================
// VACACIONES
// ==================================================

test('Serializa vacaciones correctamente', () => {
  const data = createVacation();

  assert.deepEqual(
    serializeAvailabilityVacation(
      createSnapshot(vacationId, data)
    ),
    data
  );
});

test('Permite vacaciones de un único día', () => {
  const data = createVacation({
    startDateISO: '2026-12-24',
    endDateISO: '2026-12-24',
  });

  assert.deepEqual(
    serializeAvailabilityVacation(
      createSnapshot(vacationId, data)
    ),
    data
  );
});

test('Normaliza el motivo de vacaciones', () => {
  const data = createVacation({
    reason: '  Navidad  ',
  });

  const result =
    serializeAvailabilityVacation(
      createSnapshot(vacationId, data)
    );

  assert.equal(result.reason, 'Navidad');
});

test('No devuelve auditoría de vacaciones', () => {
  const data = createVacation({
    createdBy: 'owner-test',
    updatedBy: 'owner-test',
    createdAt: 'test',
    updatedAt: 'test',
  });

  assert.deepEqual(
    serializeAvailabilityVacation(
      createSnapshot(vacationId, data)
    ),
    createVacation()
  );
});

test('Rechaza vacaciones inexistentes', () => {
  assert.throws(
    () => serializeAvailabilityVacation(
      createSnapshot(vacationId, undefined, false)
    ),
    storedError
  );
});

test('Rechaza vacaciones sin datos', () => {
  assert.throws(
    () => serializeAvailabilityVacation(
      createSnapshot(vacationId, undefined)
    ),
    storedError
  );
});

test('Rechaza identificador de vacaciones inválido', () => {
  assert.throws(
    () => serializeAvailabilityVacation(
      createSnapshot('invalid-id', createVacation())
    ),
    storedError
  );
});

const invalidVacations = [
  ['Fecha inicial inexistente', {
    startDateISO: '2026-02-30',
  }],
  ['Fecha final inexistente', {
    endDateISO: '2027-02-29',
  }],
  ['Intervalo invertido', {
    endDateISO: '2026-12-20',
  }],
  ['Fecha inicial ausente', {
    startDateISO: undefined,
  }],
  ['Fecha final ausente', {
    endDateISO: undefined,
  }],
  ['Motivo ausente', {
    reason: undefined,
  }],
  ['Motivo incorrecto', {
    reason: false,
  }],
  ['Motivo demasiado largo', {
    reason: 'a'.repeat(201),
  }],
];

for (const [name, overrides] of invalidVacations) {
  test(`Rechaza vacaciones: ${name}`, () => {
    assert.throws(
      () => serializeAvailabilityVacation(
        createSnapshot(
          vacationId,
          createVacation(overrides)
        )
      ),
      storedError
    );
  });
}

// ==================================================
// CITAS
// ==================================================

test('Serializa correctamente la ocupación de una cita', () => {
  const data = createAppointment();

  assert.deepEqual(
    serializeAvailabilityAppointment(
      createSnapshot('appointment-test', data)
    ),
    {
      id: 'appointment-test',
      ...data,
    }
  );
});

for (const status of [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
]) {
  test(`Serializa cita con estado ${status}`, () => {
    const result =
      serializeAvailabilityAppointment(
        createSnapshot(
          'appointment-test',
          createAppointment({ status })
        )
      );

    assert.equal(result.status, status);
  });
}

test('Serializa una cita eliminada', () => {
  const result =
    serializeAvailabilityAppointment(
      createSnapshot(
        'appointment-test',
        createAppointment({ deleted: true })
      )
    );

  assert.equal(result.deleted, true);
});

test('Acepta citas de 60 minutos desde las 09:30', () => {
  const result =
    serializeAvailabilityAppointment(
      createSnapshot(
        'appointment-test',
        createAppointment({
          startTime: '09:30',
          endTime: '10:30',
        })
      )
    );

  assert.equal(result.startTime, '09:30');
  assert.equal(result.endTime, '10:30');
});

test('No devuelve información personal ni clínica', () => {
  const data = createAppointment({
    clientId: 'patient-test',
    patientName: 'Paciente de prueba',
    email: 'test@example.com',
    phone: '000000000',
    serviceId: 'service-test',
    serviceName: 'Fisioterapia',
    priceCents: 5000,
    notes: 'Observaciones de prueba',
    clinicalEpisodeId: 'episode-test',
    clinicalSessionId: 'session-test',
    createdBy: 'owner-test',
    updatedBy: 'owner-test',
  });

  const result =
    serializeAvailabilityAppointment(
      createSnapshot('appointment-test', data)
    );

  assert.deepEqual(result, {
    id: 'appointment-test',
    ...createAppointment(),
  });
});

test('Rechaza una cita inexistente', () => {
  assert.throws(
    () => serializeAvailabilityAppointment(
      createSnapshot('appointment-test', undefined, false)
    ),
    storedError
  );
});

test('Rechaza una cita sin datos', () => {
  assert.throws(
    () => serializeAvailabilityAppointment(
      createSnapshot('appointment-test', undefined)
    ),
    storedError
  );
});

const invalidAppointments = [
  ['Fecha inexistente', {
    dateISO: '2026-02-30',
  }],
  ['Fecha ausente', {
    dateISO: undefined,
  }],
  ['Fecha numérica', {
    dateISO: 20261210,
  }],
  ['Hora inicial ausente', {
    startTime: undefined,
  }],
  ['Hora final ausente', {
    endTime: undefined,
  }],
  ['Hora inicial incorrecta', {
    startTime: '25:00',
  }],
  ['Hora final incorrecta', {
    endTime: '24:00',
  }],
  ['Duración de 30 minutos', {
    endTime: '09:30',
  }],
  ['Duración de 90 minutos', {
    endTime: '10:30',
  }],
  ['Duración cero', {
    endTime: '09:00',
  }],
  ['Intervalo invertido', {
    endTime: '08:00',
  }],
  ['Estado desconocido', {
    status: 'unknown',
  }],
  ['Estado ausente', {
    status: undefined,
  }],
  ['Estado numérico', {
    status: 1,
  }],
  ['Eliminación como texto', {
    deleted: 'false',
  }],
  ['Eliminación ausente', {
    deleted: undefined,
  }],
  ['Eliminación nula', {
    deleted: null,
  }],
  ['Eliminación numérica', {
    deleted: 0,
  }],
];

for (const [name, overrides] of invalidAppointments) {
  test(`Rechaza cita: ${name}`, () => {
    assert.throws(
      () => serializeAvailabilityAppointment(
        createSnapshot(
          'appointment-test',
          createAppointment(overrides)
        )
      ),
      storedError
    );
  });
}

test('No modifica los datos originales de la cita', () => {
  const data = Object.freeze(createAppointment());

  serializeAvailabilityAppointment(
    createSnapshot('appointment-test', data)
  );

  assert.deepEqual(data, createAppointment());
});

test('Rechaza citas canceladas con horas inválidas', () => {
  assert.throws(
    () => serializeAvailabilityAppointment(
      createSnapshot(
        'appointment-test',
        createAppointment({
          status: 'cancelled',
          endTime: '09:30',
        })
      )
    ),
    storedError
  );
});

test('Rechaza citas eliminadas con horas inválidas', () => {
  assert.throws(
    () => serializeAvailabilityAppointment(
      createSnapshot(
        'appointment-test',
        createAppointment({
          deleted: true,
          endTime: '09:30',
        })
      )
    ),
    storedError
  );
});
