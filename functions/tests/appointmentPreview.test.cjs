const test = require('node:test');
const assert = require('node:assert/strict');

const {
  FieldPath,
} = require('firebase-admin/firestore');

const {
  validateAppointmentPreviewInput,
  previewAppointment,
} = require('../lib/appointments/appointmentPreview.js');

const {
  createEmptyWeeklySchedule,
} = require('../lib/schedules/weeklySchedule.js');

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_PATH = 'centers/montse-main';

const NOW = new Date('2026-12-01T07:00:00Z');

const BASE_INPUT = {
  clientId: 'patient-test',
  serviceId: 'service-test',
  dateISO: '2026-12-07',
  startTime: '09:00',
};

const INVALID = {
  code: 'invalid-argument',
};

const PRECONDITION = {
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

function createClient(overrides = {}) {
  return {
    name: 'Paciente',
    surname: 'Prueba',
    status: 'active',
    isTest: true,
    deleted: false,
    ...overrides,
  };
}

function createService(overrides = {}) {
  return {
    name: 'Fisioterapia',
    active: true,
    deleted: false,
    priceCents: 5000,
    durationMinutes: 60,
    ...overrides,
  };
}

function createAppointment(overrides = {}) {
  return {
    dateISO: BASE_INPUT.dateISO,
    startTime: '09:00',
    endTime: '10:00',
    status: 'confirmed',
    deleted: false,
    ...overrides,
  };
}

function createSnapshot(id, data) {
  return {
    id,
    exists: data !== undefined,
    data: () => data,
  };
}

// ==================================================
// MOCK DE FIRESTORE
// ==================================================

function createFirestoreMock(options = {}) {

  const reads = [];

  const collections = {

    clients: [
      createSnapshot(
        BASE_INPUT.clientId,
        options.clientMissing
          ? undefined
          : createClient(options.client)
      ),
    ],

    services: [
      createSnapshot(
        BASE_INPUT.serviceId,
        options.serviceMissing
          ? undefined
          : createService(options.service)
      ),
    ],

    appointments: [],

    specialSchedules: [],

    vacations: [],

    ...options.collections,
  };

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

    return {

      name,
      filters: [],
      orders: [],
      projection: null,

      doc(id) {
        return {
          kind: 'document',
          name,
          id,
          path: `${CENTER_PATH}/${name}/${id}`,
        };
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
  }

  function getField(document, field) {

    return field === '__name__'
      ? document.id
      : document.data()?.[field];
  }

  function applyQuery(query) {

    let docs = [...collections[query.name]];

    docs = docs.filter((document) =>
      query.filters.every(
        ([field, operator, value]) => {

          const actual =
            getField(document, field);

          if (actual === undefined) {
            return false;
          }

          if (operator === 'in') {
            assert.ok(Array.isArray(value));
            assert.ok(value.length >= 1);
            assert.ok(value.length <= 30);

            return value.includes(actual);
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
        }
      )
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
          projected
        );
      });
    }

    return {
      docs,
      size: docs.length,
    };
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

    exists: true,

    ref: {
      path: CENTER_PATH,
    },

    data: () =>
      options.centerData ?? {
        schedule: {
          weeklyConfigured: true,
          weekly: createWeeklySchedule(),
        },
      },
  };

  const transaction = {

    async get(reference) {

      reads.push(reference.name);

      if (options.failCollection === reference.name) {
        throw new Error('Error de lectura simulado');
      }

      if (reference.kind === 'document') {

        return collections[reference.name].find(
          (document) =>
            document.id === reference.id
        ) ?? createSnapshot(
          reference.id,
          undefined
        );
      }

      return applyQuery(reference);
    },

    set() {
      assert.fail('La previsualización no debe escribir');
    },

    create() {
      assert.fail('La previsualización no debe crear');
    },

    update() {
      assert.fail('La previsualización no debe actualizar');
    },

    delete() {
      assert.fail('La previsualización no debe eliminar');
    },
  };

  return {
    transaction,
    centerRef,
    centerSnapshot,
    reads,
  };
}

async function preview(
  mock,
  overrides = {},
  role = 'owner',
  now = NOW
) {

  const input =
    validateAppointmentPreviewInput({
      ...BASE_INPUT,
      ...overrides,
    });

  return previewAppointment(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    role,
    input,
    now
  );
}

// ==================================================
// VALIDACIÓN DE PETICIONES
// ==================================================

test('Acepta una petición individual válida', () => {

  assert.deepEqual(
    validateAppointmentPreviewInput(BASE_INPUT),
    BASE_INPUT
  );
});

for (const value of [
  null,
  undefined,
  [],
  '',
  123,
  {},
]) {

  test(`Rechaza petición inválida: ${String(value)}`, () => {

    assert.throws(
      () => validateAppointmentPreviewInput(value),
      INVALID
    );
  });
}

for (const field of Object.keys(BASE_INPUT)) {

  test(`Rechaza petición sin ${field}`, () => {

    const input = { ...BASE_INPUT };

    delete input[field];

    assert.throws(
      () => validateAppointmentPreviewInput(input),
      INVALID
    );
  });
}

for (const field of [
  'clientId',
  'serviceId',
]) {

  for (const value of [
    '',
    ' ',
    'invalid/id',
    '__reserved__',
    'a'.repeat(129),
    123,
    null,
  ]) {

    test(`Rechaza ${field} inválido: ${String(value)}`, () => {

      assert.throws(
        () => validateAppointmentPreviewInput({
          ...BASE_INPUT,
          [field]: value,
        }),
        INVALID
      );
    });
  }
}

for (const value of [
  '',
  '9:00',
  '24:00',
  '09:60',
  '23:30',
  null,
  900,
]) {

  test(`Rechaza hora inválida: ${String(value)}`, () => {

    assert.throws(
      () => validateAppointmentPreviewInput({
        ...BASE_INPUT,
        startTime: value,
      }),
      INVALID
    );
  });
}

test('Rechaza campos adicionales', () => {

  assert.throws(
    () => validateAppointmentPreviewInput({
      ...BASE_INPUT,
      priceCents: 1,
    }),
    INVALID
  );
});

test('Rechaza recurrencia con intervalo no permitido', () => {

  assert.throws(
    () => validateAppointmentPreviewInput({
      ...BASE_INPUT,
      recurrence: {
        intervalWeeks: 5,
        end: {
          type: 'count',
          count: 3,
        },
      },
    }),
    INVALID
  );
});

// ==================================================
// PREVISUALIZACIÓN INDIVIDUAL
// ==================================================

test('Previsualiza una cita individual disponible', async () => {

  const result = await preview(
    createFirestoreMock()
  );

  assert.equal(result.success, true);
  assert.equal(result.timezone, 'Europe/Madrid');
  assert.equal(result.durationMinutes, 60);
  assert.equal(result.serviceName, 'Fisioterapia');
  assert.equal(result.priceCents, 5000);
  assert.equal(result.currency, 'EUR');

  assert.deepEqual(result.occurrences, [
    {
      dateISO: BASE_INPUT.dateISO,
      startTime: '09:00',
      endTime: '10:00',
      status: 'available',
      available: true,
    },
  ]);

  assert.deepEqual(result.summary, {
    total: 1,
    available: 1,
    conflicts: 0,
    allAvailable: true,
  });
});

test('Obtiene el precio desde el servicio almacenado', async () => {

  const result = await preview(
    createFirestoreMock({
      service: {
        priceCents: 6500,
      },
    })
  );

  assert.equal(result.priceCents, 6500);
});

test('Detecta una cita ocupada', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        appointments: [
          createSnapshot(
            'existing-appointment',
            createAppointment()
          ),
        ],
      },
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'occupied'
  );

  assert.equal(result.summary.available, 0);
  assert.equal(result.summary.conflicts, 1);
});

test('Detecta solapamiento parcial', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        appointments: [
          createSnapshot(
            'existing-appointment',
            createAppointment({
              startTime: '08:30',
              endTime: '09:30',
            })
          ),
        ],
      },
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'occupied'
  );
});

test('Permite citas consecutivas sin solapamiento', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        appointments: [
          createSnapshot(
            'existing-appointment',
            createAppointment({
              startTime: '10:00',
              endTime: '11:00',
            })
          ),
        ],
      },
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'available'
  );
});

for (const overrides of [
  { status: 'cancelled' },
  { deleted: true },
]) {

  test(`Libera horario: ${JSON.stringify(overrides)}`, async () => {

    const result = await preview(
      createFirestoreMock({
        collections: {
          appointments: [
            createSnapshot(
              'existing-appointment',
              createAppointment(overrides)
            ),
          ],
        },
      })
    );

    assert.equal(
      result.occurrences[0].status,
      'available'
    );
  });
}

// ==================================================
// HORARIOS Y CIERRES
// ==================================================

test('Detecta un día de cierre semanal', async () => {

  const result = await preview(
    createFirestoreMock(),
    {
      dateISO: '2026-12-12',
    }
  );

  assert.equal(
    result.occurrences[0].status,
    'closed'
  );
});

test('Detecta un festivo', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        specialSchedules: [
          createSnapshot(
            BASE_INPUT.dateISO,
            {
              dateISO: BASE_INPUT.dateISO,
              closed: true,
              periods: [],
              reason: 'Festivo de prueba',
            }
          ),
        ],
      },
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'closed'
  );
});

test('Detecta vacaciones', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        vacations: [
          createSnapshot(
            'ABCDEFGHIJKLMNOPQRST',
            {
              startDateISO: '2026-12-07',
              endDateISO: '2026-12-11',
              reason: 'Vacaciones',
            }
          ),
        ],
      },
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'vacation'
  );
});

for (const startTime of [
  '08:00',
  '09:30',
  '14:00',
  '15:00',
  '20:00',
]) {

  test(`Detecta horario no reservable: ${startTime}`, async () => {

    const result = await preview(
      createFirestoreMock(),
      { startTime }
    );

    assert.equal(
      result.occurrences[0].status,
      'outside_schedule'
    );
  });
}

test('Detecta horario semanal no configurado', async () => {

  const result = await preview(
    createFirestoreMock({
      centerData: {},
    })
  );

  assert.equal(
    result.occurrences[0].status,
    'unconfigured'
  );
});

test('Detecta un horario pasado del día actual', async () => {

  const result = await preview(
    createFirestoreMock(),
    {
      dateISO: '2026-12-01',
      startTime: '09:00',
    },
    'owner',
    new Date('2026-12-01T09:30:00Z')
  );

  assert.equal(
    result.occurrences[0].status,
    'past'
  );
});

test('Rechaza una fecha anterior al día actual', async () => {

  const mock = createFirestoreMock();

  await assert.rejects(
    () => preview(mock, {
      dateISO: '2026-11-30',
    })
  );

  assert.equal(mock.reads.length, 0);
});

test('Rechaza una fecha inexistente', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock(),
      {
        dateISO: '2026-02-30',
      }
    )
  );
});

// ==================================================
// PACIENTES Y SERVICIOS
// ==================================================

test('Rechaza un paciente inactivo', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        client: {
          status: 'inactive',
        },
      })
    ),
    PRECONDITION
  );
});

test('Rechaza un paciente inexistente', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        clientMissing: true,
      })
    )
  );
});

test('Rechaza un paciente eliminado', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        client: {
          deleted: true,
        },
      })
    )
  );
});

test('Rechaza un servicio inexistente', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        serviceMissing: true,
      })
    ),
    PRECONDITION
  );
});

for (const service of [
  { active: false },
  { deleted: true },
  { name: '' },
  { name: '   ' },
  { name: null },
  { name: 'a'.repeat(301) },
  { durationMinutes: 30 },
  { durationMinutes: 90 },
  { durationMinutes: null },
  { priceCents: -1 },
  { priceCents: 1.5 },
  { priceCents: 1000001 },
  { priceCents: null },
  { priceCents: '5000' },
]) {

  test(`Rechaza servicio inválido: ${JSON.stringify(service)}`, async () => {

    await assert.rejects(
      () => preview(
        createFirestoreMock({ service })
      ),
      PRECONDITION
    );
  });
}

test('Permite un servicio gratuito', async () => {

  const result = await preview(
    createFirestoreMock({
      service: {
        priceCents: 0,
      },
    })
  );

  assert.equal(result.priceCents, 0);
});

// ==================================================
// PERMISOS
// ==================================================

test('Permite al desarrollador reservar para pacientes de prueba', async () => {

  const result = await preview(
    createFirestoreMock(),
    {},
    'developer'
  );

  assert.equal(result.summary.available, 1);
});

test('Impide al desarrollador reservar para pacientes reales', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        client: {
          isTest: false,
        },
      }),
      {},
      'developer'
    ),
    {
      code: 'permission-denied',
    }
  );
});

test('Permite al propietario reservar para pacientes reales', async () => {

  const result = await preview(
    createFirestoreMock({
      client: {
        isTest: false,
      },
    })
  );

  assert.equal(result.summary.available, 1);
});

// ==================================================
// RECURRENCIA
// ==================================================

for (const intervalWeeks of [1, 2, 3, 4]) {

  test(`Previsualiza recurrencia cada ${intervalWeeks} semanas`, async () => {

    const result = await preview(
      createFirestoreMock(),
      {
        recurrence: {
          intervalWeeks,
          end: {
            type: 'count',
            count: 4,
          },
        },
      }
    );

    assert.equal(result.summary.total, 4);
    assert.equal(result.summary.available, 4);
    assert.equal(result.summary.conflicts, 0);

    for (let index = 1; index < 4; index++) {

      const previous = Date.parse(
        result.occurrences[index - 1].dateISO
      );

      const current = Date.parse(
        result.occurrences[index].dateISO
      );

      assert.equal(
        (current - previous) / 86400000,
        intervalWeeks * 7
      );
    }
  });
}

test('Detecta conflictos parciales en una serie', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        appointments: [
          createSnapshot(
            'existing-appointment',
            createAppointment({
              dateISO: '2026-12-14',
            })
          ),
        ],
      },
    }),
    {
      recurrence: {
        intervalWeeks: 1,
        end: {
          type: 'count',
          count: 3,
        },
      },
    }
  );

  assert.deepEqual(
    result.occurrences.map(
      (item) => item.status
    ),
    [
      'available',
      'occupied',
      'available',
    ]
  );

  assert.deepEqual(result.summary, {
    total: 3,
    available: 2,
    conflicts: 1,
    allAvailable: false,
  });
});

// ==================================================
// PRIVACIDAD Y ERRORES
// ==================================================

test('No devuelve datos privados de otras citas', async () => {

  const result = await preview(
    createFirestoreMock({
      collections: {
        appointments: [
          createSnapshot(
            'private-appointment-id',
            createAppointment({
              patientName: 'Nombre privado',
              notes: 'Observaciones privadas',
            })
          ),
        ],
      },
    })
  );

  const serialized = JSON.stringify(result);

  for (const value of [
    'private-appointment-id',
    'Nombre privado',
    'Observaciones privadas',
  ]) {

    assert.equal(
      serialized.includes(value),
      false
    );
  }
});

test('Propaga errores de lectura de Firestore', async () => {

  await assert.rejects(
    () => preview(
      createFirestoreMock({
        failCollection: 'appointments',
      })
    ),
    /Error de lectura simulado/
  );
});


// ==================================================
// TESTS DE RENDIMIENTO DE CONSULTAS AGRUPADAS
// ==================================================

for (const count of [1, 4, 12, 30, 31, 52]) {

  test(`Rendimiento agrupado: ${count} fechas`, async () => {

    const mock = createFirestoreMock();

    const overrides = count === 1
      ? {}
      : {
          recurrence: {
            intervalWeeks: 1,
            end: {
              type: 'count',
              count,
            },
          },
        };

    const result = await preview(
      mock,
      overrides
    );

    assert.equal(
      result.summary.total,
      count
    );

    assert.equal(
      result.summary.available,
      count
    );

    assert.equal(
      result.summary.conflicts,
      0
    );

    const batches = Math.ceil(count / 30);

    const countReads = (collection) =>
      mock.reads.filter(
        (name) => name === collection
      ).length;

    assert.equal(
      countReads('appointments'),
      batches
    );

    assert.equal(
      countReads('specialSchedules'),
      batches
    );

    assert.equal(
      countReads('vacations'),
      count
    );

    assert.equal(
      countReads('clients'),
      1
    );

    assert.equal(
      countReads('services'),
      1
    );

    assert.equal(
      mock.reads.length,
      count + batches * 2 + 2
    );
  });
}

test('Rendimiento agrupado: conserva el orden de 52 fechas', async () => {

  const result = await preview(
    createFirestoreMock(),
    {
      recurrence: {
        intervalWeeks: 1,
        end: {
          type: 'count',
          count: 52,
        },
      },
    }
  );

  const dates = result.occurrences.map(
    (item) => item.dateISO
  );

  assert.equal(dates.length, 52);

  assert.equal(
    new Set(dates).size,
    52
  );

  assert.deepEqual(
    dates,
    [...dates].sort()
  );

  for (let index = 1; index < dates.length; index++) {

    assert.equal(
      (
        Date.parse(dates[index]) -
        Date.parse(dates[index - 1])
      ) / 86400000,
      7
    );
  }
});

test('Rendimiento agrupado: detecta conflictos en ambos bloques', async () => {

  const overrides = {
    recurrence: {
      intervalWeeks: 1,
      end: {
        type: 'count',
        count: 52,
      },
    },
  };

  const baseline = await preview(
    createFirestoreMock(),
    overrides
  );

  const firstConflict =
    baseline.occurrences[0].dateISO;

  const secondConflict =
    baseline.occurrences[30].dateISO;

  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'conflict-first-batch',
          createAppointment({
            dateISO: firstConflict,
          })
        ),
        createSnapshot(
          'conflict-second-batch',
          createAppointment({
            dateISO: secondConflict,
          })
        ),
      ],
    },
  });

  const result = await preview(
    mock,
    overrides
  );

  assert.equal(
    result.occurrences[0].status,
    'occupied'
  );

  assert.equal(
    result.occurrences[30].status,
    'occupied'
  );

  assert.deepEqual(
    result.summary,
    {
      total: 52,
      available: 50,
      conflicts: 2,
      allAvailable: false,
    }
  );
});

test('Rendimiento agrupado: ignora citas de fechas intermedias', async () => {

  const mock = createFirestoreMock({
    collections: {
      appointments: [
        createSnapshot(
          'intermediate-appointment',
          createAppointment({
            dateISO: '2026-12-08',
          })
        ),
      ],
    },
  });

  const result = await preview(
    mock,
    {
      recurrence: {
        intervalWeeks: 1,
        end: {
          type: 'count',
          count: 3,
        },
      },
    }
  );

  assert.equal(
    result.summary.available,
    3
  );

  assert.equal(
    result.summary.conflicts,
    0
  );
});
