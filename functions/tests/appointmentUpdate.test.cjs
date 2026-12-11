const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  validateAppointmentUpdateInput,
  updateAppointment,
} = require('../lib/appointments/appointmentUpdate.js');

const {
  validateAppointmentCreationInput,
} = require('../lib/appointments/appointmentCreation.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  NOW,
  BASE_INPUT,
  INVALID,
  PRECONDITION,
  DENIED,
  createClient,
  createService,
  createFullAppointment,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// CONSTANTES
// ==================================================

const {
  serializeAppointmentVersion,
} = require('../lib/appointments/appointmentDetailsSerializer.js');

const APPOINTMENT_ID = 'appointment-test';

const APPOINTMENT_PATH =
  `${CENTER_PATH}/appointments/${APPOINTMENT_ID}`;

const LOCK_PATH =
  `${CENTER_PATH}/scheduleLocks/availability`;

const UPDATE_INPUT = {
  appointmentId: APPOINTMENT_ID,
  clientId: BASE_INPUT.clientId,
  serviceId: BASE_INPUT.serviceId,
  dateISO: BASE_INPUT.dateISO,
  startTime: BASE_INPUT.startTime,
  notes: BASE_INPUT.notes,
  expectedVersion: serializeAppointmentVersion(
    createFullAppointment().updatedAt
  ),
};

// ==================================================
// UTILIDADES
// ==================================================

function input(overrides = {}) {

  return validateAppointmentUpdateInput({
    ...UPDATE_INPUT,
    ...overrides,
  });
}

function freezeClock(t) {

  t.mock.timers.enable({
    apis: ['Date'],
    now: NOW,
  });
}

function mockWithAppointment(options = {}) {

  const {
    appointment = {},
    collections = {},
    ...rest
  } = options;

  return createFirestoreMock({

    ...rest,

    collections: {

      ...collections,

      appointments: {
        [APPOINTMENT_ID]:
          createFullAppointment(appointment),

        ...collections.appointments,
      },
    },
  });
}

async function update(mock, overrides = {}) {

  const appointment = mock.get(APPOINTMENT_PATH);

  const expectedVersion = appointment?.updatedAt instanceof Timestamp
    ? serializeAppointmentVersion(appointment.updatedAt)
    : UPDATE_INPUT.expectedVersion;

  return mock.runOperation(
    updateAppointment,
    input({
      expectedVersion,
      ...overrides,
    })
  );
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

// ==================================================
// VALIDACIÓN DE PETICIONES
// ==================================================

test('Acepta una modificación válida', () => {

  assert.deepEqual(
    input(),
    UPDATE_INPUT
  );
});

test('Normaliza las observaciones', () => {

  assert.equal(
    input({
      notes: '  Nuevas observaciones  ',
    }).notes,
    'Nuevas observaciones'
  );
});

for (const value of [
  null,
  undefined,
  [],
  {},
  '',
  123,
]) {

  test(`Rechaza petición inválida: ${String(value)}`, () => {

    assert.throws(
      () => validateAppointmentUpdateInput(value),
      INVALID
    );
  });
}

for (const field of Object.keys(UPDATE_INPUT)) {

  test(`Rechaza modificación sin ${field}`, () => {

    const payload = {
      ...UPDATE_INPUT,
    };

    delete payload[field];

    assert.throws(
      () => validateAppointmentUpdateInput(payload),
      INVALID
    );
  });
}

for (const appointmentId of [
  '',
  ' ',
  'invalid/id',
  '__reserved__',
  'a'.repeat(129),
  null,
  123,
]) {

  test(`Rechaza identificador inválido: ${String(appointmentId)}`, () => {

    assert.throws(
      () => input({ appointmentId }),
      INVALID
    );
  });
}

test('Rechaza recurrencia en modificación individual', () => {

  assert.throws(
    () => input({
      recurrence: {
        intervalWeeks: 1,
        end: {
          type: 'count',
          count: 3,
        },
      },
    }),
    INVALID
  );
});

test('Rechaza recurrencia incluso si es undefined', () => {

  assert.throws(
    () => input({
      recurrence: undefined,
    }),
    INVALID
  );
});

for (const extra of [
  { priceCents: 1 },
  { status: 'completed' },
  { deleted: true },
  { recurrenceId: 'series-test' },
  { clinicalEpisodeId: 'episode-test' },
]) {

  test(`Rechaza campos no autorizados: ${JSON.stringify(extra)}`, () => {

    assert.throws(
      () => input(extra),
      INVALID
    );
  });
}

// ==================================================
// MODIFICACIÓN INDIVIDUAL
// ==================================================

test('Modifica las observaciones de una cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const result = await update(mock, {
    notes: 'Nuevas observaciones',
  });

  assert.deepEqual(result, {
    success: true,
    appointmentId: APPOINTMENT_ID,
    dateISO: '2026-12-07',
    startTime: '09:00',
    endTime: '10:00',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).notes,
    'Nuevas observaciones'
  );
});

test('Permite eliminar las observaciones', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: '',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).notes,
    ''
  );
});

test('Modifica la hora de una cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const result = await update(mock, {
    startTime: '10:00',
  });

  assert.equal(result.startTime, '10:00');
  assert.equal(result.endTime, '11:00');

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(appointment.startTime, '10:00');
  assert.equal(appointment.endTime, '11:00');
});

test('Modifica la fecha de una cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    dateISO: '2026-12-09',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).dateISO,
    '2026-12-09'
  );
});

test('Una modificación no crea citas adicionales', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    startTime: '11:00',
  });

  assert.equal(
    mock.list('appointments').length,
    1
  );
});

test('Una modificación sin cambios no realiza escrituras', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 10,
  });

  const result = await update(mock);

  assert.equal(result.success, true);

  assertNoWrites(mock);

  assert.equal(
    mock.get(LOCK_PATH).revision,
    10
  );
});

test('Permite encadenar varias modificaciones', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    startTime: '10:00',
  });

  await update(mock, {
    startTime: '11:00',
    notes: 'Segunda modificación',
  });

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(appointment.startTime, '11:00');
  assert.equal(appointment.endTime, '12:00');
  assert.equal(appointment.notes, 'Segunda modificación');

  assert.equal(
    mock.get(LOCK_PATH).revision,
    2
  );
});

// ==================================================
// DISPONIBILIDAD
// ==================================================

test('Rechaza mover una cita a un horario ocupado', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      appointments: {
        occupied: createFullAppointment({
          startTime: '10:00',
          endTime: '11:00',
        }),
      },
    },
  });

  await assert.rejects(
    () => update(mock, {
      startTime: '10:00',
    })
  );

  assertNoWrites(mock);

  assert.equal(
    mock.get(APPOINTMENT_PATH).startTime,
    '09:00'
  );
});

test('Permite mover una cita a un horario cancelado', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      appointments: {
        cancelled: createFullAppointment({
          startTime: '10:00',
          endTime: '11:00',
          status: 'cancelled',
        }),
      },
    },
  });

  const result = await update(mock, {
    startTime: '10:00',
  });

  assert.equal(result.success, true);
});

test('Permite mover una cita a un horario eliminado', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      appointments: {
        deleted: createFullAppointment({
          startTime: '10:00',
          endTime: '11:00',
          deleted: true,
        }),
      },
    },
  });

  const result = await update(mock, {
    startTime: '10:00',
  });

  assert.equal(result.success, true);
});

test('Mover una cita libera su horario anterior', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    startTime: '10:00',
  });

  const result = await mock.run(
    validateAppointmentCreationInput({
      ...BASE_INPUT,
      requestId: 'new-appointment-after-move',
    })
  );

  assert.equal(result.totalCreated, 1);

  assert.deepEqual(
    mock.list('appointments')
      .map((item) => item.data.startTime)
      .sort(),
    ['09:00', '10:00']
  );
});

test('El nuevo horario queda ocupado después de mover una cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    startTime: '10:00',
  });

  await assert.rejects(
    () => mock.run(
      validateAppointmentCreationInput({
        ...BASE_INPUT,
        startTime: '10:00',
        requestId: 'occupied-after-move',
      })
    ),
    PRECONDITION
  );

  assertNoWrites(mock);
});

for (const startTime of [
  '08:00',
  '09:30',
  '14:00',
  '15:00',
  '20:00',
]) {

  test(`Rechaza horario no disponible: ${startTime}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment();

    await assert.rejects(
      () => update(mock, {
        startTime,
      })
    );

    assertNoWrites(mock);
  });
}

test('Rechaza mover una cita a un sábado cerrado', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await assert.rejects(
    () => update(mock, {
      dateISO: '2026-12-12',
    })
  );

  assertNoWrites(mock);
});

test('Rechaza mover una cita a un festivo', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      specialSchedules: {
        '2026-12-08': {
          dateISO: '2026-12-08',
          closed: true,
          periods: [],
          reason: 'Festivo',
        },
      },
    },
  });

  await assert.rejects(
    () => update(mock, {
      dateISO: '2026-12-08',
    })
  );

  assertNoWrites(mock);
});

test('Rechaza mover una cita a vacaciones', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      vacations: {
        ABCDEFGHIJKLMNOPQRST: {
          startDateISO: '2026-12-09',
          endDateISO: '2026-12-11',
          reason: 'Vacaciones',
        },
      },
    },
  });

  await assert.rejects(
    () => update(mock, {
      dateISO: '2026-12-09',
    })
  );

  assertNoWrites(mock);
});

test('Rechaza mover una cita a una fecha pasada', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await assert.rejects(
    () => update(mock, {
      dateISO: '2026-11-30',
    })
  );

  assertNoWrites(mock);
});

test('Permite modificar observaciones sin recalcular el horario', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({

    collections: {
      specialSchedules: {
        '2026-12-07': {
          dateISO: '2026-12-07',
          closed: true,
          periods: [],
          reason: 'Cierre posterior',
        },
      },
    },
  });

  await update(mock, {
    notes: 'Contactar con el paciente',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).notes,
    'Contactar con el paciente'
  );
});

// ==================================================
// ESTADOS DE CITA
// ==================================================

for (const status of [
  'pending',
  'confirmed',
]) {

  test(`Permite modificar una cita ${status}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      appointment: { status },
    });

    await update(mock, {
      notes: 'Modificada',
    });

    assert.equal(
      mock.get(APPOINTMENT_PATH).status,
      status
    );
  });
}

for (const status of [
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
]) {

  test(`Impide modificar una cita ${status}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      appointment: { status },
    });

    await assert.rejects(
      () => update(mock, {
        notes: 'Modificación no permitida',
      }),
      PRECONDITION
    );

    assertNoWrites(mock);
  });
}

test('Impide modificar una cita eliminada', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      deleted: true,
    },
  });

  await assert.rejects(
    () => update(mock, {
      notes: 'No permitido',
    }),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza una cita inexistente', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  await assert.rejects(
    () => update(mock),
    {
      code: 'not-found',
    }
  );

  assertNoWrites(mock);
});

// ==================================================
// PACIENTES
// ==================================================

test('Permite cambiar el paciente de una cita individual', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  mock.put(
    `${CENTER_PATH}/clients/second-patient`,
    createClient({
      name: 'Segundo',
      surname: 'Paciente',
    })
  );

  await update(mock, {
    clientId: 'second-patient',
  });

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(
    appointment.clientId,
    'second-patient'
  );

  assert.equal(
    appointment.patientName,
    'Segundo Paciente'
  );
});

test('Rechaza cambiar a un paciente inexistente', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await assert.rejects(
    () => update(mock, {
      clientId: 'missing-patient',
    }),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza cambiar a un paciente inactivo', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  mock.put(
    `${CENTER_PATH}/clients/second-patient`,
    createClient({
      status: 'inactive',
    })
  );

  await assert.rejects(
    () => update(mock, {
      clientId: 'second-patient',
    }),
    PRECONDITION
  );

  assertNoWrites(mock);
});

for (const appointment of [
  {
    clinicalEpisodeId: 'episode-test',
  },
  {
    clinicalEpisodeId: 'episode-test',
    clinicalSessionId: 'session-test',
  },
  {
    recurrenceId: 'series-test',
  },
]) {

  test(`Protege el paciente vinculado: ${JSON.stringify(appointment)}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      appointment,
    });

    mock.put(
      `${CENTER_PATH}/clients/second-patient`,
      createClient()
    );

    await assert.rejects(
      () => update(mock, {
        clientId: 'second-patient',
      }),
      PRECONDITION
    );

    assertNoWrites(mock);
  });
}

test('Permite mover una cita recurrente sin cambiar el paciente', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      recurrenceId: 'series-test',
    },
  });

  await update(mock, {
    startTime: '10:00',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).recurrenceId,
    'series-test'
  );
});

// ==================================================
// SERVICIOS Y PRECIOS
// ==================================================

test('Conserva el precio original si no cambia el servicio', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    service: {
      priceCents: 7500,
      name: 'Nuevo nombre del servicio',
    },
  });

  await update(mock, {
    notes: 'Modificación',
  });

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(appointment.priceCents, 5000);
  assert.equal(appointment.serviceName, 'Fisioterapia');
});

test('Actualiza el precio cuando cambia el servicio', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  mock.put(
    `${CENTER_PATH}/services/second-service`,
    createService({
      name: 'Readaptación',
      priceCents: 7000,
    })
  );

  await update(mock, {
    serviceId: 'second-service',
  });

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(appointment.serviceId, 'second-service');
  assert.equal(appointment.serviceName, 'Readaptación');
  assert.equal(appointment.priceCents, 7000);
});

test('Permite conservar un servicio que ahora está inactivo', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    service: {
      active: false,
    },
  });

  await update(mock, {
    notes: 'Conservar servicio original',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).priceCents,
    5000
  );
});

for (const service of [
  { active: false },
  { deleted: true },
  { durationMinutes: 30 },
  { priceCents: -1 },
  { priceCents: 1.5 },
  { name: '' },
]) {

  test(`Rechaza cambiar a servicio inválido: ${JSON.stringify(service)}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment();

    mock.put(
      `${CENTER_PATH}/services/second-service`,
      createService(service)
    );

    await assert.rejects(
      () => update(mock, {
        serviceId: 'second-service',
      }),
      PRECONDITION
    );

    assertNoWrites(mock);
  });
}

// ==================================================
// PERMISOS
// ==================================================

test('Permite al propietario modificar pacientes reales', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    client: {
      isTest: false,
    },
  });

  await update(mock, {
    notes: 'Modificación autorizada',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).updatedBy,
    OWNER_UID
  );
});

test('Permite al desarrollador modificar pacientes de prueba', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    uid: DEVELOPER_UID,
  });

  await update(mock, {
    notes: 'Modificación de prueba',
  });

  assert.equal(
    mock.get(APPOINTMENT_PATH).updatedBy,
    DEVELOPER_UID
  );
});

test('Impide al desarrollador modificar pacientes reales', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    uid: DEVELOPER_UID,
    client: {
      isTest: false,
    },
  });

  await assert.rejects(
    () => update(mock, {
      notes: 'No permitido',
    }),
    DENIED
  );

  assertNoWrites(mock);
});

test('Impide al desarrollador cambiar a un paciente real', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    uid: DEVELOPER_UID,
  });

  mock.put(
    `${CENTER_PATH}/clients/real-patient`,
    createClient({
      isTest: false,
    })
  );

  await assert.rejects(
    () => update(mock, {
      clientId: 'real-patient',
    }),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un usuario de otro centro', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    user: {
      centerId: 'other-center',
    },
  });

  await assert.rejects(
    () => update(mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un propietario no activado', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    center: {
      ownerActivated: false,
    },
  });

  await assert.rejects(
    () => update(mock),
    DENIED
  );

  assertNoWrites(mock);
});

// ==================================================
// AUDITORÍA Y BLOQUEO
// ==================================================

test('Conserva la auditoría original de creación', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const original =
    mock.get(APPOINTMENT_PATH);

  await update(mock, {
    notes: 'Modificada',
  });

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.ok(
    appointment.createdAt.isEqual(
      original.createdAt
    )
  );

  assert.equal(
    appointment.createdBy,
    original.createdBy
  );

  assert.ok(
    appointment.updatedAt instanceof Timestamp
  );

  assert.equal(
    appointment.updatedBy,
    OWNER_UID
  );
});

test('Lee el bloqueo antes que cualquier otro documento', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Modificada',
  });

  assert.equal(
    mock.transactions[0].reads[0],
    LOCK_PATH
  );
});

test('Incrementa la revisión de disponibilidad', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 25,
  });

  await update(mock, {
    startTime: '10:00',
  });

  assert.equal(
    mock.get(LOCK_PATH).revision,
    26
  );
});

test('Rechaza un bloqueo corrupto sin modificar la cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: -1,
  });

  await assert.rejects(
    () => update(mock, {
      startTime: '10:00',
    }),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Actualiza cita y bloqueo en la misma transacción', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Modificada',
  });

  const writes =
    mock.transactions[0].writes;

  assert.equal(writes.length, 3);

  assert.equal(writes[0].type, 'update');
  assert.equal(writes[0].ref.path, APPOINTMENT_PATH);

  assert.equal(writes[1].type, 'set');
  assert.equal(writes[1].ref.path, LOCK_PATH);

  assert.deepEqual(
    writes[1].options,
    { merge: true }
  );
});


// ==================================================
// PRUEBAS ESPECIFICAS DE CONCURRENCIA
// ==================================================

for (const expectedVersion of [
  null,
  undefined,
  123,
  {},
  [],
  '',
  ' ',
  '123',
  '123:123',
  '123:1234567890',
  '123:abcdefghi',
  '01:000000000',
  '123:000000000 ',
  '1234567890123:000000000',
]) {

  test(
    `Rechaza formato de version invalido: ${String(expectedVersion)}`,
    () => {

      assert.throws(
        () => input({ expectedVersion }),
        INVALID
      );
    }
  );
}

test('Rechaza una version antigua sin realizar escrituras', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 10,
  });

  const original = {
    ...mock.get(APPOINTMENT_PATH),
  };

  await assert.rejects(
    () => update(mock, {
      notes: 'Cambio obsoleto',
      expectedVersion: '1:000000000',
    }),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.deepEqual(
    mock.get(APPOINTMENT_PATH),
    original
  );

  assert.equal(
    mock.get(LOCK_PATH).revision,
    10
  );
});

test('Dos dispositivos no pueden sobrescribir cambios concurrentes', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 10,
  });

  const originalVersion =
    serializeAppointmentVersion(
      mock.get(APPOINTMENT_PATH).updatedAt
    );

  // Ambos dispositivos abren la misma version.

  const deviceA = {
    expectedVersion: originalVersion,
    notes: 'Cambios del dispositivo A',
  };

  const deviceB = {
    expectedVersion: originalVersion,
    notes: 'Cambios del dispositivo B',
  };

  // El dispositivo A guarda primero.

  await update(mock, deviceA);

  const saved = {
    ...mock.get(APPOINTMENT_PATH),
  };

  const savedVersion =
    serializeAppointmentVersion(saved.updatedAt);

  assert.notEqual(
    savedVersion,
    originalVersion
  );

  assert.equal(
    saved.notes,
    deviceA.notes
  );

  assert.equal(
    mock.get(LOCK_PATH).revision,
    11
  );

  // El dispositivo B intenta guardar su version antigua.

  t.mock.timers.tick(1000);

  await assert.rejects(
    () => update(mock, deviceB),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.deepEqual(
    mock.get(APPOINTMENT_PATH),
    saved
  );

  assert.equal(
    mock.get(LOCK_PATH).revision,
    11
  );

  // El dispositivo B recarga y vuelve a editar.

  await update(mock, {
    ...deviceB,
    expectedVersion: savedVersion,
  });

  const finalAppointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(
    finalAppointment.notes,
    deviceB.notes
  );

  assert.notEqual(
    serializeAppointmentVersion(
      finalAppointment.updatedAt
    ),
    savedVersion
  );

  assert.equal(
    mock.get(LOCK_PATH).revision,
    12
  );
});

test('Una modificacion sin cambios conserva la version', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 10,
  });

  const originalVersion =
    serializeAppointmentVersion(
      mock.get(APPOINTMENT_PATH).updatedAt
    );

  await update(mock, {
    expectedVersion: originalVersion,
  });

  assertNoWrites(mock);

  assert.equal(
    serializeAppointmentVersion(
      mock.get(APPOINTMENT_PATH).updatedAt
    ),
    originalVersion
  );

  assert.equal(
    mock.get(LOCK_PATH).revision,
    10
  );
});

test('Una version antigua se rechaza incluso sin cambios', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    lockRevision: 10,
  });

  await assert.rejects(
    () => update(mock, {
      expectedVersion: '1:000000000',
    }),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.equal(
    mock.get(LOCK_PATH).revision,
    10
  );
});

test('Detecta diferencias de un nanosegundo entre versiones', async (t) => {

  freezeClock(t);

  const seconds = 1795600800;

  const storedTimestamp =
    new Timestamp(seconds, 123456789);

  const obsoleteTimestamp =
    new Timestamp(seconds, 123456788);

  const mock = mockWithAppointment({
    appointment: {
      updatedAt: storedTimestamp,
    },
    lockRevision: 10,
  });

  await assert.rejects(
    () => update(mock, {
      notes: 'Cambio con version antigua',
      expectedVersion:
        serializeAppointmentVersion(obsoleteTimestamp),
    }),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.equal(
    mock.get(LOCK_PATH).revision,
    10
  );
});

test('El serializador conserva la precision de nanosegundos', () => {

  const first =
    new Timestamp(1795600800, 123456789);

  const second =
    new Timestamp(1795600800, 123456788);

  assert.equal(
    first.toDate().toISOString(),
    second.toDate().toISOString()
  );

  assert.equal(
    serializeAppointmentVersion(first),
    '1795600800:123456789'
  );

  assert.notEqual(
    serializeAppointmentVersion(first),
    serializeAppointmentVersion(second)
  );
});

test('El serializador completa los nanosegundos con ceros', () => {

  assert.equal(
    serializeAppointmentVersion(
      new Timestamp(1795600800, 1)
    ),
    '1795600800:000000001'
  );
});


// ==================================================
// TESTS DE RENDIMIENTO DE EDICION
// ==================================================

test('Rendimiento: editar notas consulta el paciente una vez', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Observaciones actualizadas',
  });

  const reads = mock.transactions.at(-1).reads;

  const patientPath =
    `${CENTER_PATH}/clients/${UPDATE_INPUT.clientId}`;

  assert.equal(
    reads.filter((path) => path === patientPath).length,
    1
  );
});

test('Rendimiento: editar notas no consulta el servicio', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Observaciones actualizadas',
  });

  const reads = mock.transactions.at(-1).reads;

  const servicePath =
    `${CENTER_PATH}/services/${UPDATE_INPUT.serviceId}`;

  assert.equal(
    reads.filter((path) => path === servicePath).length,
    0
  );
});

test('Rendimiento: editar notas no recalcula disponibilidad', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Observaciones actualizadas',
  });

  const reads = mock.transactions.at(-1).reads;

  for (const collection of [
    'appointments',
    'specialSchedules',
    'vacations',
  ]) {

    assert.equal(
      reads.filter((path) =>
        path === collection ||
        path === `${CENTER_PATH}/${collection}`
      ).length,
      0
    );
  }
});

test('Rendimiento: editar notas conserva el bloqueo inicial', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await update(mock, {
    notes: 'Observaciones actualizadas',
  });

  assert.equal(
    mock.transactions.at(-1).reads[0],
    LOCK_PATH
  );
});
