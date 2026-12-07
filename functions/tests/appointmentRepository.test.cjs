const test = require('node:test');
const assert = require('node:assert/strict');

const {
  FieldPath,
} = require('firebase-admin/firestore');

const {
  readCenterAvailabilityData,
  calculateCenterAvailabilityRange,
} = require('../lib/appointments/appointmentRepository.js');

const {
  createEmptyWeeklySchedule,
} = require('../lib/schedules/weeklySchedule.js');

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_PATH = 'centers/montse-main';

const NOW = new Date('2026-12-01T07:00:00Z');

const QUERY = {
  fromDateISO: '2026-12-07',
  toDateISO: '2026-12-13',
};

const STORED_ERROR = {
  code: 'failed-precondition',
};

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createWeeklySchedule() {
  const weekly = createEmptyWeeklySchedule();

  for (const day of [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
  ]) {
    weekly[day] = {
      closed: false,
      periods: [
        { start: '09:00', end: '14:00' },
        { start: '16:00', end: '20:00' },
      ],
    };
  }

  return weekly;
}

function createCenterData() {
  return {
    schedule: {
      weeklyConfigured: true,
      weekly: createWeeklySchedule(),
    },
  };
}

function createSnapshot(id, data, exists = true) {
  return {
    id,
    exists,
    data: () => data,
  };
}

function createSpecialSchedule(overrides = {}) {
  return {
    dateISO: '2026-12-08',
    closed: true,
    periods: [],
    reason: 'Festivo nacional',
    ...overrides,
  };
}

function createVacation(overrides = {}) {
  return {
    startDateISO: '2026-12-10',
    endDateISO: '2026-12-11',
    reason: 'Vacaciones',
    ...overrides,
  };
}

function createAppointment(overrides = {}) {
  return {
    dateISO: '2026-12-07',
    startTime: '09:00',
    endTime: '10:00',
    status: 'confirmed',
    deleted: false,
    ...overrides,
  };
}

function createAvailabilityData(overrides = {}) {
  return {
    weeklyConfigured: true,
    weekly: createWeeklySchedule(),
    specialSchedules: [],
    vacations: [],
    appointments: [],
    ...overrides,
  };
}

// ==================================================
// MOCK DE FIRESTORE
// ==================================================

function createFirestoreMock(options = {}) {
  const collections = {
    specialSchedules: [],
    vacations: [],
    appointments: [],
    ...options.collections,
  };

  const reads = [];
  const queries = [];

  function normalizeField(field) {
    if (
      field instanceof FieldPath &&
      field.isEqual(FieldPath.documentId())
    ) {
      return '__name__';
    }

    return field;
  }

  function createQuery(name) {
    const query = {
      name,
      filters: [],
      orders: [],
      projection: null,
      maxDocuments: null,

      limit(value) {
        this.maxDocuments = value;
        return this;
      },

      where(field, operator, value) {
        this.filters.push([
          normalizeField(field),
          operator,
          value,
        ]);

        return this;
      },

      orderBy(field, direction) {
        this.orders.push([
          normalizeField(field),
          direction,
        ]);

        return this;
      },

      select(...fields) {
        this.projection = fields;
        return this;
      },
    };

    queries.push(query);

    return query;
  }

  function getField(document, field) {
    if (field === '__name__') {
      return document.id;
    }

    return document.data()?.[field];
  }

  function applyQuery(query) {
    let docs = [...collections[query.name]];

    docs = docs.filter((document) =>
      query.filters.every(([field, operator, value]) => {
        const actual = getField(document, field);

        if (actual === undefined) {
          return false;
        }

        if (operator === '>=') {
          return actual >= value;
        }

        if (operator === '<=') {
          return actual <= value;
        }

        throw new Error(
          `Operador no simulado: ${operator}`
        );
      })
    );

    docs = docs.filter((document) =>
      query.orders.every(([field]) =>
        getField(document, field) !== undefined
      )
    );

    docs.sort((first, second) => {
      for (const [field, direction] of query.orders) {
        const a = getField(first, field);
        const b = getField(second, field);

        const comparison =
          a < b ? -1 : a > b ? 1 : 0;

        if (comparison !== 0) {
          return direction === 'desc'
            ? -comparison
            : comparison;
        }
      }

      return 0;
    });

    if (query.maxDocuments !== null) {
      docs = docs.slice(0, query.maxDocuments);
    }

    if (query.projection !== null) {
      docs = docs.map((document) => {
        const original = document.data();

        const projected = {};

        for (const field of query.projection) {
          if (
            Object.prototype.hasOwnProperty.call(
              original,
              field
            )
          ) {
            projected[field] = original[field];
          }
        }

        return createSnapshot(
          document.id,
          projected,
          document.exists
        );
      });
    }

    return { docs };
  }

  const centerRef = {
    path: CENTER_PATH,

    collection(name) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(
          collections,
          name
        ),
        `Colección inesperada: ${name}`
      );

      return createQuery(name);
    },
  };

  const centerSnapshot = {
    exists: options.centerExists ?? true,

    ref: {
      path: options.centerPath ?? CENTER_PATH,
    },

    data: () =>
      Object.prototype.hasOwnProperty.call(
        options,
        'centerData'
      )
        ? options.centerData
        : createCenterData(),
  };

  const transaction = {
    async get(query) {
      reads.push(query.name);

      if (options.failCollection === query.name) {
        throw new Error('Error de lectura simulado');
      }

      return applyQuery(query);
    },

    set() {
      assert.fail('El repositorio no debe escribir');
    },

    update() {
      assert.fail('El repositorio no debe actualizar');
    },

    delete() {
      assert.fail('El repositorio no debe eliminar');
    },

    create() {
      assert.fail('El repositorio no debe crear documentos');
    },
  };

  return {
    centerRef,
    centerSnapshot,
    transaction,
    reads,
    queries,
  };
}

async function readData(
  mock,
  query = QUERY,
  options
) {
  return readCenterAvailabilityData(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    query,
    options
  );
}

// ==================================================
// RECUPERACIÓN DE DATOS
// ==================================================

test('Recupera un centro con horario configurado', async () => {
  const mock = createFirestoreMock();

  const result = await readData(mock);

  assert.deepEqual(
    result,
    createAvailabilityData()
  );
});

test('Recupera un centro sin horario configurado', async () => {
  const mock = createFirestoreMock({
    centerData: {},
  });

  const result = await readData(mock);

  assert.equal(result.weeklyConfigured, false);

  assert.deepEqual(
    result.weekly,
    createEmptyWeeklySchedule()
  );
});

test('Realiza exactamente tres consultas transaccionales', async () => {
  const mock = createFirestoreMock();

  await readData(mock);

  assert.deepEqual(mock.reads, [
    'specialSchedules',
    'vacations',
    'appointments',
  ]);
});

test('Consulta horarios especiales por identificador y rango', async () => {
  const mock = createFirestoreMock();

  await readData(mock);

  const query = mock.queries.find(
    (item) => item.name === 'specialSchedules'
  );

  assert.deepEqual(query.filters, [
    ['__name__', '>=', QUERY.fromDateISO],
    ['__name__', '<=', QUERY.toDateISO],
  ]);

  assert.deepEqual(query.orders, [
    ['__name__', 'asc'],
  ]);
});

test('Consulta vacaciones que intersectan el intervalo', async () => {
  const mock = createFirestoreMock();

  await readData(mock);

  const query = mock.queries.find(
    (item) => item.name === 'vacations'
  );

  assert.deepEqual(query.filters, [
    ['startDateISO', '<=', QUERY.toDateISO],
    ['endDateISO', '>=', QUERY.fromDateISO],
  ]);

  assert.deepEqual(query.orders, [
    ['startDateISO', 'asc'],
    ['endDateISO', 'asc'],
  ]);
});

test('Consulta citas por fecha y orden ascendente', async () => {
  const mock = createFirestoreMock();

  await readData(mock);

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.deepEqual(query.filters, [
    ['dateISO', '>=', QUERY.fromDateISO],
    ['dateISO', '<=', QUERY.toDateISO],
  ]);

  assert.deepEqual(query.orders, [
    ['dateISO', 'asc'],
  ]);
});

test('Solicita exclusivamente campos de ocupación', async () => {
  const mock = createFirestoreMock();

  await readData(mock);

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.deepEqual(query.projection, [
    'dateISO',
    'startTime',
    'endTime',
    'status',
    'deleted',
  ]);
});

test('Incluye los límites del intervalo de horarios especiales', async () => {
  const dates = [
    '2026-12-06',
    '2026-12-07',
    '2026-12-08',
    '2026-12-13',
    '2026-12-14',
  ];

  const mock = createFirestoreMock({
    collections: {
      specialSchedules: dates.map((dateISO) =>
        createSnapshot(
          dateISO,
          createSpecialSchedule({ dateISO })
        )
      ),
    },
  });

  const result = await readData(mock);

  assert.deepEqual(
    result.specialSchedules.map((item) => item.dateISO),
    [
      '2026-12-07',
      '2026-12-08',
      '2026-12-13',
    ]
  );
});

test('Incluye vacaciones iniciadas antes del intervalo', async () => {
  const vacation = createVacation({
    startDateISO: '2026-11-28',
    endDateISO: '2026-12-08',
  });

  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          vacation
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.deepEqual(result.vacations, [vacation]);
});

test('Incluye vacaciones que terminan después del intervalo', async () => {
  const vacation = createVacation({
    startDateISO: '2026-12-12',
    endDateISO: '2027-01-06',
  });

  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          vacation
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.deepEqual(result.vacations, [vacation]);
});

test('Incluye vacaciones que cubren todo el intervalo', async () => {
  const vacation = createVacation({
    startDateISO: '2026-12-01',
    endDateISO: '2026-12-31',
  });

  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          vacation
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.deepEqual(result.vacations, [vacation]);
});

test('Excluye vacaciones fuera del intervalo', async () => {
  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          createVacation({
            startDateISO: '2026-12-01',
            endDateISO: '2026-12-06',
          })
        ),
        createSnapshot(
          '12345678901234567890',
          createVacation({
            startDateISO: '2026-12-14',
            endDateISO: '2026-12-20',
          })
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.deepEqual(result.vacations, []);
});

test('Recupera citas dentro del intervalo ordenadas por fecha', async () => {
  const dates = [
    '2026-12-14',
    '2026-12-13',
    '2026-12-08',
    '2026-12-07',
    '2026-12-06',
  ];

  const mock = createFirestoreMock({
    collections: {
      appointments: dates.map((dateISO, index) =>
        createSnapshot(
          `appointment-${index}`,
          createAppointment({ dateISO })
        )
      ),
    },
  });

  const result = await readData(mock);

  assert.deepEqual(
    result.appointments.map((item) => item.dateISO),
    [
      '2026-12-07',
      '2026-12-08',
      '2026-12-13',
    ]
  );
});

test('No recupera datos personales ni clínicos de citas', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'appointment-test',
          createAppointment({
            patientName: 'Paciente ficticio',
            clientId: 'patient-test',
            serviceName: 'Fisioterapia',
            notes: 'Información privada',
            clinicalEpisodeId: 'episode-test',
            priceCents: 5000,
          })
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.deepEqual(result.appointments, [
    {
      id: 'appointment-test',
      ...createAppointment(),
    },
  ]);
});

test('Conserva las citas canceladas y eliminadas para el motor', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'cancelled-test',
          createAppointment({
            status: 'cancelled',
          })
        ),
        createSnapshot(
          'deleted-test',
          createAppointment({
            deleted: true,
          })
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.equal(result.appointments.length, 2);

  assert.equal(
    result.appointments[0].status,
    'cancelled'
  );

  assert.equal(
    result.appointments[1].deleted,
    true
  );
});

// ==================================================
// INTEGRIDAD Y ERRORES
// ==================================================

test('Rechaza un centro inexistente', async () => {
  const mock = createFirestoreMock({
    centerExists: false,
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );

  assert.equal(mock.reads.length, 0);
});

test('Rechaza un centro sin datos', async () => {
  const mock = createFirestoreMock({
    centerData: undefined,
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Rechaza un snapshot de otro centro', async () => {
  const mock = createFirestoreMock({
    centerPath: 'centers/other-center',
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Rechaza un horario semanal corrupto', async () => {
  const mock = createFirestoreMock({
    centerData: {
      schedule: {
        weeklyConfigured: true,
        weekly: {},
      },
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );

  assert.equal(mock.reads.length, 0);
});

test('Rechaza consultas superiores a 42 días antes de leer', async () => {
  const mock = createFirestoreMock();

  await assert.rejects(
    () => readData(mock, {
      fromDateISO: '2026-01-01',
      toDateISO: '2026-12-31',
    }),
    { code: 'invalid-argument' }
  );

  assert.equal(mock.reads.length, 0);
});

test('Rechaza horarios especiales con identificador inconsistente', async () => {
  const mock = createFirestoreMock({
    collections: {
      specialSchedules: [
        createSnapshot(
          '2026-12-09',
          createSpecialSchedule()
        ),
      ],
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Rechaza vacaciones con fechas solapadas', async () => {
  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          createVacation({
            startDateISO: '2026-12-07',
            endDateISO: '2026-12-10',
          })
        ),
        createSnapshot(
          '12345678901234567890',
          createVacation({
            startDateISO: '2026-12-09',
            endDateISO: '2026-12-12',
          })
        ),
      ],
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Rechaza vacaciones que comparten un día', async () => {
  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          createVacation({
            startDateISO: '2026-12-07',
            endDateISO: '2026-12-09',
          })
        ),
        createSnapshot(
          '12345678901234567890',
          createVacation({
            startDateISO: '2026-12-09',
            endDateISO: '2026-12-11',
          })
        ),
      ],
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Permite vacaciones consecutivas sin solapamiento', async () => {
  const mock = createFirestoreMock({
    collections: {
      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          createVacation({
            startDateISO: '2026-12-07',
            endDateISO: '2026-12-09',
          })
        ),
        createSnapshot(
          '12345678901234567890',
          createVacation({
            startDateISO: '2026-12-10',
            endDateISO: '2026-12-12',
          })
        ),
      ],
    },
  });

  const result = await readData(mock);

  assert.equal(result.vacations.length, 2);
});

test('Rechaza una cita con duración incorrecta', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'appointment-test',
          createAppointment({
            endTime: '09:30',
          })
        ),
      ],
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Rechaza una cita sin estado almacenado', async () => {
  const appointment = createAppointment();

  delete appointment.status;

  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'appointment-test',
          appointment
        ),
      ],
    },
  });

  await assert.rejects(
    () => readData(mock),
    STORED_ERROR
  );
});

test('Propaga errores de lectura de Firestore', async () => {
  const mock = createFirestoreMock({
    failCollection: 'appointments',
  });

  await assert.rejects(
    () => readData(mock),
    /Error de lectura simulado/
  );
});

// ==================================================
// CÁLCULO DE DISPONIBILIDAD
// ==================================================

test('Calcula la disponibilidad de un único día', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData(),
    {
      fromDateISO: '2026-12-07',
      toDateISO: '2026-12-07',
    },
    NOW
  );

  assert.equal(days.length, 1);
  assert.equal(days[0].slots.length, 9);
  assert.equal(days[0].source, 'weekly');
});

test('Calcula siete días de disponibilidad semanal', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData(),
    QUERY,
    NOW
  );

  assert.equal(days.length, 7);

  assert.equal(
    days.filter((day) => !day.closed).length,
    5
  );

  assert.equal(
    days.filter((day) => day.closed).length,
    2
  );
});

test('Calcula un calendario mensual de 42 días', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData(),
    {
      fromDateISO: '2026-11-30',
      toDateISO: '2027-01-10',
    },
    NOW
  );

  assert.equal(days.length, 42);
  assert.equal(days[0].dateISO, '2026-11-30');
  assert.equal(days[41].dateISO, '2027-01-10');
});

test('Bloquea todos los días sin horario configurado', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      weeklyConfigured: false,
      weekly: createEmptyWeeklySchedule(),
    }),
    QUERY,
    NOW
  );

  assert.ok(
    days.every((day) =>
      day.closed &&
      day.source === 'unconfigured' &&
      day.slots.length === 0
    )
  );
});

test('Aplica un festivo sobre el horario semanal', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      specialSchedules: [
        createSpecialSchedule(),
      ],
    }),
    QUERY,
    NOW
  );

  const day = days.find(
    (item) => item.dateISO === '2026-12-08'
  );

  assert.equal(day.closed, true);
  assert.equal(day.source, 'special');
  assert.deepEqual(day.slots, []);
});

test('Aplica un horario especial de apertura', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      specialSchedules: [
        createSpecialSchedule({
          closed: false,
          periods: [
            { start: '10:00', end: '12:00' },
          ],
        }),
      ],
    }),
    QUERY,
    NOW
  );

  const day = days.find(
    (item) => item.dateISO === '2026-12-08'
  );

  assert.equal(day.closed, false);
  assert.equal(day.source, 'special');
  assert.equal(day.slots.length, 2);
});

test('Las vacaciones prevalecen sobre horarios especiales', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      specialSchedules: [
        createSpecialSchedule({
          dateISO: '2026-12-10',
          closed: false,
          periods: [
            { start: '09:00', end: '14:00' },
          ],
        }),
      ],
      vacations: [
        createVacation(),
      ],
    }),
    QUERY,
    NOW
  );

  const day = days.find(
    (item) => item.dateISO === '2026-12-10'
  );

  assert.equal(day.source, 'vacation');
  assert.equal(day.closed, true);
  assert.equal(day.slots.length, 0);
});

test('Una cita ocupa únicamente los huecos de su fecha', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      appointments: [
        {
          id: 'appointment-test',
          ...createAppointment(),
        },
      ],
    }),
    QUERY,
    NOW
  );

  assert.equal(
    days[0].slots[0].status,
    'occupied'
  );

  assert.equal(
    days[0].slots[1].status,
    'available'
  );

  assert.equal(
    days[1].slots[0].status,
    'available'
  );
});

test('Las citas canceladas y eliminadas no ocupan huecos', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      appointments: [
        {
          id: 'cancelled-test',
          ...createAppointment({
            status: 'cancelled',
          }),
        },
        {
          id: 'deleted-test',
          ...createAppointment({
            deleted: true,
          }),
        },
      ],
    }),
    QUERY,
    NOW
  );

  assert.equal(
    days[0].slots[0].status,
    'available'
  );
});

test('Aplica la misma referencia temporal a todo el intervalo', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData(),
    {
      fromDateISO: '2026-12-07',
      toDateISO: '2026-12-09',
    },
    new Date('2026-12-08T09:30:00Z')
  );

  assert.ok(
    days[0].slots.every(
      (slot) => slot.status === 'past'
    )
  );

  assert.equal(
    days[1].slots[0].status,
    'past'
  );

  assert.equal(
    days[1].slots[1].status,
    'past'
  );

  assert.equal(
    days[1].slots[2].status,
    'available'
  );

  assert.ok(
    days[2].slots.every(
      (slot) => slot.status === 'available'
    )
  );
});

test('No devuelve identificadores de citas en la disponibilidad', () => {
  const days = calculateCenterAvailabilityRange(
    createAvailabilityData({
      appointments: [
        {
          id: 'private-appointment-test',
          ...createAppointment(),
        },
      ],
    }),
    QUERY,
    NOW
  );

  const response = JSON.stringify(days);

  assert.equal(
    response.includes('private-appointment-test'),
    false
  );
});

test('El cálculo también rechaza intervalos inválidos', () => {
  assert.throws(
    () => calculateCenterAvailabilityRange(
      createAvailabilityData(),
      {
        fromDateISO: '2026-12-13',
        toDateISO: '2026-12-07',
      },
      NOW
    ),
    { code: 'invalid-argument' }
  );
});

// ==================================================
// INTEGRACIÓN REPOSITORIO + MOTOR
// ==================================================

test('Integra horario semanal, festivos, vacaciones y citas', async () => {
  const mock = createFirestoreMock({
    collections: {
      specialSchedules: [
        createSnapshot(
          '2026-12-08',
          createSpecialSchedule()
        ),
      ],

      vacations: [
        createSnapshot(
          'ABCDEFGHIJKLMNOPQRST',
          createVacation()
        ),
      ],

      appointments: [
        createSnapshot(
          'appointment-test',
          createAppointment()
        ),
      ],
    },
  });

  const data = await readData(mock);

  const days = calculateCenterAvailabilityRange(
    data,
    QUERY,
    NOW
  );

  assert.equal(days.length, 7);

  // Lunes: cita reservada a las 09:00.
  assert.equal(days[0].source, 'weekly');
  assert.equal(days[0].slots.length, 9);
  assert.equal(days[0].slots[0].status, 'occupied');

  // Martes: festivo.
  assert.equal(days[1].source, 'special');
  assert.equal(days[1].closed, true);

  // Miércoles: jornada habitual.
  assert.equal(days[2].source, 'weekly');
  assert.equal(days[2].slots.length, 9);

  // Jueves y viernes: vacaciones.
  assert.equal(days[3].source, 'vacation');
  assert.equal(days[4].source, 'vacation');

  // Sábado y domingo: cierre semanal.
  assert.equal(days[5].closed, true);
  assert.equal(days[6].closed, true);

  const availableSlots = days
    .flatMap((day) => day.slots)
    .filter((slot) => slot.status === 'available');

  assert.equal(availableSlots.length, 17);
});
// ==================================================
// LIMITES OPCIONALES DE LECTURA
// ==================================================

function createAvailabilityLimitDocuments(
  count,
  overrides = {}
) {
  return Array.from(
    { length: count },
    (_, index) =>
      createSnapshot(
        `limit-appointment-${index}`,
        createAppointment(overrides)
      )
  );
}

test('Sin opciones conserva consulta sin limite', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(2001),
    },
  });

  const result = await readData(mock);

  assert.equal(result.appointments.length, 2001);

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.equal(query.maxDocuments, null);
});

test('Aplica limite mas un documento de comprobacion', async () => {
  const mock = createFirestoreMock();

  await readData(mock, QUERY, {
    maxAppointmentDocuments: 2000,
  });

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.equal(query.maxDocuments, 2001);
});

test('El limite no modifica consultas de horarios ni vacaciones', async () => {
  const mock = createFirestoreMock();

  await readData(mock, QUERY, {
    maxAppointmentDocuments: 2000,
  });

  for (const name of [
    'specialSchedules',
    'vacations',
  ]) {
    const query = mock.queries.find(
      (item) => item.name === name
    );

    assert.equal(query.maxDocuments, null);
  }
});

test('Permite exactamente dos mil documentos', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(2000),
    },
  });

  const result = await readData(mock, QUERY, {
    maxAppointmentDocuments: 2000,
  });

  assert.equal(result.appointments.length, 2000);
});

test('Rechaza dos mil un documentos sin resultados parciales', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(2001),
    },
  });

  await assert.rejects(
    () => readData(mock, QUERY, {
      maxAppointmentDocuments: 2000,
    }),
    { code: 'resource-exhausted' }
  );
});

test('Rechaza volumen superior al limite de lectura', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(3000),
    },
  });

  await assert.rejects(
    () => readData(mock, QUERY, {
      maxAppointmentDocuments: 2000,
    }),
    { code: 'resource-exhausted' }
  );

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.equal(query.maxDocuments, 2001);
});

test('Las citas canceladas cuentan para el limite de lectura', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(
          2001,
          { status: 'cancelled' }
        ),
    },
  });

  await assert.rejects(
    () => readData(mock, QUERY, {
      maxAppointmentDocuments: 2000,
    }),
    { code: 'resource-exhausted' }
  );
});

test('Las citas eliminadas cuentan para el limite de lectura', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(
          2001,
          { deleted: true }
        ),
    },
  });

  await assert.rejects(
    () => readData(mock, QUERY, {
      maxAppointmentDocuments: 2000,
    }),
    { code: 'resource-exhausted' }
  );
});

test('Permite configurar un limite de un documento', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(1),
    },
  });

  const result = await readData(mock, QUERY, {
    maxAppointmentDocuments: 1,
  });

  assert.equal(result.appointments.length, 1);

  const query = mock.queries.find(
    (item) => item.name === 'appointments'
  );

  assert.equal(query.maxDocuments, 2);
});

test('Rechaza superar un limite personalizado', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(2),
    },
  });

  await assert.rejects(
    () => readData(mock, QUERY, {
      maxAppointmentDocuments: 1,
    }),
    { code: 'resource-exhausted' }
  );
});

const invalidAvailabilityLimits = [
  ['cero', 0],
  ['negativo', -1],
  ['decimal', 1.5],
  ['NaN', NaN],
  ['infinito', Infinity],
  ['infinito negativo', -Infinity],
  ['entero maximo', Number.MAX_SAFE_INTEGER],
  ['entero inseguro', Number.MAX_SAFE_INTEGER + 1],
  ['texto', '2000'],
  ['null', null],
  ['booleano', true],
  ['objeto', {}],
  ['array', []],
];

for (const [label, value] of invalidAvailabilityLimits) {
  test(`Rechaza limite invalido: ${label}`, async () => {
    const mock = createFirestoreMock();

    await assert.rejects(
      () => readData(mock, QUERY, {
        maxAppointmentDocuments: value,
      }),
      { code: 'invalid-argument' }
    );

    assert.equal(mock.reads.length, 0);
    assert.equal(mock.queries.length, 0);
  });
}

test('Limite undefined conserva comportamiento original', async () => {
  const mock = createFirestoreMock({
    collections: {
      appointments:
        createAvailabilityLimitDocuments(2001),
    },
  });

  const result = await readData(mock, QUERY, {
    maxAppointmentDocuments: undefined,
  });

  assert.equal(result.appointments.length, 2001);
});
