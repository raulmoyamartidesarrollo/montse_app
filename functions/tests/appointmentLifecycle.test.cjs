const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  validateAppointmentStatusInput,
  assertAppointmentStatusTransition,
  setAppointmentStatus,
} = require('../lib/appointments/appointmentStatus.js');

const {
  validateAppointmentDeleteInput,
  deleteAppointment,
} = require('../lib/appointments/appointmentDelete.js');

const {
  validateAppointmentCreationInput,
} = require('../lib/appointments/appointmentCreation.js');

const {
  serializeFullCenterAppointment,
} = require('../lib/appointments/appointmentDetailsSerializer.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  NOW,
  BASE_INPUT,
  INVALID,
  PRECONDITION,
  DENIED,
  createFullAppointment,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// CONSTANTES
// ==================================================

const APPOINTMENT_ID = 'appointment-test';

const APPOINTMENT_PATH =
  `${CENTER_PATH}/appointments/${APPOINTMENT_ID}`;

const LOCK_PATH =
  `${CENTER_PATH}/scheduleLocks/availability`;

const STATES = [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
];

const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: [
    'in_progress',
    'completed',
    'cancelled',
    'no_show',
  ],
  in_progress: ['completed'],
  completed: [],
  cancelled: [],
  no_show: [],
};

// Hora local Madrid: 09:00 y 10:00.

const BEFORE_START =
  new Date('2026-12-07T07:59:00Z');

const AT_START =
  new Date('2026-12-07T08:00:00Z');

const DURING =
  new Date('2026-12-07T08:30:00Z');

const BEFORE_END =
  new Date('2026-12-07T08:59:00Z');

const AT_END =
  new Date('2026-12-07T09:00:00Z');

const AFTER_END =
  new Date('2026-12-07T09:01:00Z');

const NEXT_DAY =
  new Date('2026-12-08T08:00:00Z');

// ==================================================
// UTILIDADES
// ==================================================

function freezeClock(t, now = NOW) {

  t.mock.timers.enable({
    apis: ['Date'],
    now,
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

function changeStatus(mock, status) {

  return mock.runOperation(
    setAppointmentStatus,

    validateAppointmentStatusInput({
      appointmentId: APPOINTMENT_ID,
      status,
    })
  );
}

function removeAppointment(mock) {

  return mock.runOperation(
    deleteAppointment,

    validateAppointmentDeleteInput({
      appointmentId: APPOINTMENT_ID,
    })
  );
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

function assertValidStoredAppointment(mock) {

  return serializeFullCenterAppointment({
    id: APPOINTMENT_ID,
    exists: true,
    data: () => mock.get(APPOINTMENT_PATH),
  });
}

function assertLockRevision(mock, revision) {

  assert.equal(
    mock.get(LOCK_PATH).revision,
    revision
  );
}

function createReplacement(mock, requestId) {

  return mock.run(
    validateAppointmentCreationInput({
      ...BASE_INPUT,
      requestId,
    })
  );
}

// ==================================================
// VALIDACIÓN DE PETICIONES DE ESTADO
// ==================================================

for (const status of STATES) {

  test(`Acepta estado válido: ${status}`, () => {

    const payload = {
      appointmentId: APPOINTMENT_ID,
      status,
    };

    assert.deepEqual(
      validateAppointmentStatusInput(payload),
      payload
    );
  });
}

for (const status of [
  '',
  null,
  undefined,
  123,
  'finished',
  'deleted',
  'CONFIRMED',
]) {

  test(`Rechaza estado inválido: ${String(status)}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput({
        appointmentId: APPOINTMENT_ID,
        status,
      }),
      INVALID
    );
  });
}

for (const payload of [
  null,
  undefined,
  [],
  {},
  '',
  123,
  { appointmentId: APPOINTMENT_ID },
  { status: 'confirmed' },
  {
    appointmentId: APPOINTMENT_ID,
    status: 'confirmed',
    notes: 'Campo no permitido',
  },
]) {

  test(`Rechaza petición de estado: ${JSON.stringify(payload)}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput(payload),
      INVALID
    );
  });
}

for (const appointmentId of [
  '',
  ' ',
  null,
  123,
  'invalid/id',
  '__reserved__',
  'a'.repeat(129),
]) {

  test(`Rechaza identificador de estado: ${String(appointmentId)}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput({
        appointmentId,
        status: 'confirmed',
      }),
      INVALID
    );
  });
}

// ==================================================
// MATRIZ COMPLETA DE TRANSICIONES
// ==================================================

for (const current of STATES) {

  for (const next of STATES) {

    const allowed =
      current === next ||
      TRANSITIONS[current].includes(next);

    test(
      `Transición ${current} -> ${next}: ${
        allowed ? 'permitida' : 'rechazada'
      }`,
      () => {

        if (allowed) {

          assert.doesNotThrow(
            () => assertAppointmentStatusTransition(
              current,
              next
            )
          );

        } else {

          assert.throws(
            () => assertAppointmentStatusTransition(
              current,
              next
            ),
            PRECONDITION
          );
        }
      }
    );
  }
}

test('Rechaza estado original desconocido', () => {

  assert.throws(
    () => assertAppointmentStatusTransition(
      'invalid',
      'confirmed'
    ),
    INVALID
  );
});

test('Rechaza estado de destino desconocido', () => {

  assert.throws(
    () => assertAppointmentStatusTransition(
      'confirmed',
      'invalid'
    ),
    INVALID
  );
});

// ==================================================
// TRANSICIONES EN FIRESTORE
// ==================================================

for (const current of STATES) {

  for (const next of STATES) {

    const allowed =
      current === next ||
      TRANSITIONS[current].includes(next);

    test(
      `Persistencia ${current} -> ${next}`,
      async (t) => {

        freezeClock(t, AFTER_END);

        const mock = mockWithAppointment({
          appointment: {
            status: current,
          },
          lockRevision: 10,
        });

        if (!allowed) {

          await assert.rejects(
            () => changeStatus(mock, next),
            PRECONDITION
          );

          assertNoWrites(mock);
          assertLockRevision(mock, 10);

          assert.equal(
            mock.get(APPOINTMENT_PATH).status,
            current
          );

          return;
        }

        const result =
          await changeStatus(mock, next);

        assert.deepEqual(result, {
          success: true,
          appointmentId: APPOINTMENT_ID,
          status: next,
        });

        assert.equal(
          mock.get(APPOINTMENT_PATH).status,
          next
        );

        if (current === next) {

          assertNoWrites(mock);
          assertLockRevision(mock, 10);

        } else {

          assertLockRevision(mock, 11);

          assert.equal(
            mock.transactions.at(-1).writes.length,
            2
          );
        }

        assertValidStoredAppointment(mock);
      }
    );
  }
}

// ==================================================
// RESTRICCIONES TEMPORALES
// ==================================================

const TIME_CASES = [

  ['in_progress', NOW, false],
  ['in_progress', BEFORE_START, false],
  ['in_progress', AT_START, true],
  ['in_progress', DURING, true],
  ['in_progress', NEXT_DAY, true],

  ['completed', NOW, false],
  ['completed', BEFORE_START, false],
  ['completed', AT_START, true],
  ['completed', DURING, true],
  ['completed', AT_END, true],
  ['completed', NEXT_DAY, true],

  ['no_show', NOW, false],
  ['no_show', BEFORE_START, false],
  ['no_show', AT_START, false],
  ['no_show', DURING, false],
  ['no_show', BEFORE_END, false],
  ['no_show', AT_END, true],
  ['no_show', AFTER_END, true],
  ['no_show', NEXT_DAY, true],
];

for (const [status, now, allowed] of TIME_CASES) {

  test(
    `Control temporal ${status}: ${now.toISOString()}`,
    async (t) => {

      freezeClock(t, now);

      const mock = mockWithAppointment();

      if (allowed) {

        const result =
          await changeStatus(mock, status);

        assert.equal(result.status, status);

        assertValidStoredAppointment(mock);

      } else {

        await assert.rejects(
          () => changeStatus(mock, status),
          PRECONDITION
        );

        assertNoWrites(mock);

        assert.equal(
          mock.get(APPOINTMENT_PATH).status,
          'confirmed'
        );
      }
    }
  );
}

// ==================================================
// CICLO DE VIDA COMPLETO
// ==================================================

test('Completa el ciclo pendiente, confirmada, en curso y finalizada', async (t) => {

  freezeClock(t, DURING);

  const mock = mockWithAppointment({
    appointment: {
      status: 'pending',
    },
  });

  await changeStatus(mock, 'confirmed');
  await changeStatus(mock, 'in_progress');
  await changeStatus(mock, 'completed');

  assert.equal(
    mock.get(APPOINTMENT_PATH).status,
    'completed'
  );

  assertLockRevision(mock, 3);

  assertValidStoredAppointment(mock);
});

test('Permite confirmar una cita futura', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      status: 'pending',
    },
  });

  const result =
    await changeStatus(mock, 'confirmed');

  assert.equal(result.status, 'confirmed');
});

test('Permite cancelar una cita futura', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const result =
    await changeStatus(mock, 'cancelled');

  assert.equal(result.status, 'cancelled');
});

test('Repetir una cancelación conserva su auditoría', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const first =
    await changeStatus(mock, 'cancelled');

  const original =
    mock.get(APPOINTMENT_PATH);

  const second =
    await changeStatus(mock, 'cancelled');

  assert.deepEqual(second, first);

  assertNoWrites(mock);
  assertLockRevision(mock, 1);

  const stored =
    mock.get(APPOINTMENT_PATH);

  assert.ok(
    stored.cancelledAt.isEqual(
      original.cancelledAt
    )
  );

  assert.equal(
    stored.cancelledBy,
    original.cancelledBy
  );
});

test('Rechaza cambiar el estado de una cita eliminada', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      deleted: true,
    },
  });

  await assert.rejects(
    () => changeStatus(mock, 'cancelled'),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza incluso repetir el estado de una cita eliminada', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      deleted: true,
    },
  });

  await assert.rejects(
    () => changeStatus(mock, 'confirmed'),
    PRECONDITION
  );

  assertNoWrites(mock);
});

// ==================================================
// CANCELACIÓN Y DISPONIBILIDAD
// ==================================================

test('Cancelar una cita libera su horario', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await changeStatus(mock, 'cancelled');

  const result = await createReplacement(
    mock,
    'replacement-after-cancel'
  );

  assert.equal(result.totalCreated, 1);

  assert.equal(
    mock.list('appointments').length,
    2
  );

  assert.equal(
    mock.get(APPOINTMENT_PATH).status,
    'cancelled'
  );

  assertLockRevision(mock, 2);
});

test('Confirmar una cita no libera su horario', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      status: 'pending',
    },
  });

  await changeStatus(mock, 'confirmed');

  await assert.rejects(
    () => createReplacement(
      mock,
      'replacement-after-confirm'
    ),
    PRECONDITION
  );

  assertNoWrites(mock);
  assertLockRevision(mock, 1);
});

test('Cancelar una cita conserva sus vinculaciones clínicas', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      clinicalEpisodeId: 'episode-test',
      clinicalSessionId: 'session-test',
    },
  });

  await changeStatus(mock, 'cancelled');

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(
    appointment.clinicalEpisodeId,
    'episode-test'
  );

  assert.equal(
    appointment.clinicalSessionId,
    'session-test'
  );

  assertValidStoredAppointment(mock);
});

// ==================================================
// VALIDACIÓN DE ELIMINACIÓN
// ==================================================

test('Acepta una petición de eliminación válida', () => {

  const payload = {
    appointmentId: APPOINTMENT_ID,
  };

  assert.deepEqual(
    validateAppointmentDeleteInput(payload),
    payload
  );
});

for (const payload of [
  null,
  undefined,
  [],
  {},
  '',
  123,
  { appointmentId: null },
  { appointmentId: '' },
  { appointmentId: 'invalid/id' },
  { appointmentId: '__reserved__' },
  { appointmentId: 'a'.repeat(129) },
  {
    appointmentId: APPOINTMENT_ID,
    force: true,
  },
  {
    appointmentId: APPOINTMENT_ID,
    deleted: true,
  },
]) {

  test(`Rechaza eliminación inválida: ${JSON.stringify(payload)}`, () => {

    assert.throws(
      () => validateAppointmentDeleteInput(payload),
      INVALID
    );
  });
}

// ==================================================
// ELIMINACIÓN SEGÚN ESTADO
// ==================================================

for (const status of [
  'pending',
  'confirmed',
  'cancelled',
]) {

  test(`Permite eliminar cita ${status}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      appointment: {
        status,
      },
    });

    const result =
      await removeAppointment(mock);

    assert.deepEqual(result, {
      success: true,
      appointmentId: APPOINTMENT_ID,
      deleted: true,
    });

    const appointment =
      mock.get(APPOINTMENT_PATH);

    assert.equal(appointment.deleted, true);
    assert.equal(appointment.status, status);

    assert.equal(
      mock.list('appointments').length,
      1
    );

    assertLockRevision(mock, 1);

    assertValidStoredAppointment(mock);
  });
}

for (const status of [
  'in_progress',
  'completed',
  'no_show',
]) {

  test(`Protege cita con actividad: ${status}`, async (t) => {

    freezeClock(t, AFTER_END);

    const mock = mockWithAppointment({
      appointment: {
        status,
      },
    });

    await assert.rejects(
      () => removeAppointment(mock),
      PRECONDITION
    );

    assertNoWrites(mock);

    assert.equal(
      mock.get(APPOINTMENT_PATH).deleted,
      false
    );
  });
}

// ==================================================
// PROTECCIÓN DEL HISTORIAL CLÍNICO
// ==================================================

for (const status of [
  'pending',
  'confirmed',
  'cancelled',
]) {

  for (const links of [
    {
      clinicalEpisodeId: 'episode-test',
    },
    {
      clinicalEpisodeId: 'episode-test',
      clinicalSessionId: 'session-test',
    },
  ]) {

    test(
      `Protege historial clínico: ${status} ${JSON.stringify(links)}`,
      async (t) => {

        freezeClock(t);

        const mock = mockWithAppointment({
          appointment: {
            status,
            ...links,
          },
        });

        await assert.rejects(
          () => removeAppointment(mock),
          PRECONDITION
        );

        assertNoWrites(mock);

        assert.equal(
          mock.get(APPOINTMENT_PATH).deleted,
          false
        );
      }
    );
  }
}

test('Eliminar una cita recurrente conserva su referencia', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      recurrenceId: 'series-test',
    },
  });

  await removeAppointment(mock);

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(appointment.deleted, true);

  assert.equal(
    appointment.recurrenceId,
    'series-test'
  );

  assertValidStoredAppointment(mock);
});

// ==================================================
// ELIMINACIÓN Y DISPONIBILIDAD
// ==================================================

test('Eliminar una cita libera su horario', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await removeAppointment(mock);

  const result = await createReplacement(
    mock,
    'replacement-after-delete'
  );

  assert.equal(result.totalCreated, 1);

  assert.equal(
    mock.list('appointments').length,
    2
  );

  assertLockRevision(mock, 2);
});

test('Eliminar una cita no elimina físicamente el documento', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await removeAppointment(mock);

  assert.ok(
    mock.get(APPOINTMENT_PATH)
  );

  assert.equal(
    mock.get(APPOINTMENT_PATH).deleted,
    true
  );

  assert.equal(
    mock.transactions[0].writes[0].type,
    'update'
  );
});

test('Repetir una eliminación no genera nuevas escrituras', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const first =
    await removeAppointment(mock);

  const second =
    await removeAppointment(mock);

  assert.deepEqual(second, first);

  assertNoWrites(mock);
  assertLockRevision(mock, 1);
});

test('Eliminar una cita ya eliminada es idempotente', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    appointment: {
      deleted: true,
    },
    lockRevision: 25,
  });

  const result =
    await removeAppointment(mock);

  assert.equal(result.deleted, true);

  assertNoWrites(mock);
  assertLockRevision(mock, 25);
});

test('Eliminar una cita cancelada conserva su cancelación', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  await changeStatus(mock, 'cancelled');

  const cancelled =
    mock.get(APPOINTMENT_PATH);

  await removeAppointment(mock);

  const deleted =
    mock.get(APPOINTMENT_PATH);

  assert.equal(deleted.status, 'cancelled');
  assert.equal(deleted.deleted, true);

  assert.ok(
    deleted.cancelledAt.isEqual(
      cancelled.cancelledAt
    )
  );

  assert.equal(
    deleted.cancelledBy,
    cancelled.cancelledBy
  );

  assertValidStoredAppointment(mock);
});

// ==================================================
// SEGURIDAD Y PERMISOS
// ==================================================

const OPERATIONS = [
  [
    'cancelación',
    (mock) => changeStatus(mock, 'cancelled'),
  ],
  [
    'eliminación',
    removeAppointment,
  ],
];

for (const [name, operation] of OPERATIONS) {

  test(`Owner autorizado: ${name}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      client: {
        isTest: false,
      },
    });

    const result = await operation(mock);

    assert.equal(result.success, true);
  });

  test(`Developer con paciente de prueba: ${name}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      uid: DEVELOPER_UID,
    });

    const result = await operation(mock);

    assert.equal(result.success, true);

    assert.equal(
      mock.get(APPOINTMENT_PATH).updatedBy,
      DEVELOPER_UID
    );
  });

  const deniedCases = [
    [
      'paciente real para developer',
      {
        uid: DEVELOPER_UID,
        client: {
          isTest: false,
        },
      },
    ],
    [
      'paciente eliminado',
      {
        client: {
          deleted: true,
        },
      },
    ],
    [
      'paciente inexistente',
      {
        clientMissing: true,
      },
    ],
    [
      'usuario de otro centro',
      {
        user: {
          centerId: 'other-center',
        },
      },
    ],
    [
      'owner no activado',
      {
        center: {
          ownerActivated: false,
        },
      },
    ],
    [
      'owner con UID incorrecto',
      {
        center: {
          ownerUid: 'other-owner',
        },
      },
    ],
    [
      'usuario sin rol autorizado',
      {
        user: {
          roles: ['patient'],
        },
      },
    ],
  ];

  for (const [description, options] of deniedCases) {

    test(
      `Deniega ${name}: ${description}`,
      async (t) => {

        freezeClock(t);

        const mock =
          mockWithAppointment(options);

        await assert.rejects(
          () => operation(mock),
          DENIED
        );

        assertNoWrites(mock);
      }
    );
  }

  test(`Cita inexistente: ${name}`, async (t) => {

    freezeClock(t);

    const mock = createFirestoreMock();

    await assert.rejects(
      () => operation(mock),
      { code: 'not-found' }
    );

    assertNoWrites(mock);
  });

  test(`Bloqueo corrupto: ${name}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      lockRevision: -1,
    });

    await assert.rejects(
      () => operation(mock),
      PRECONDITION
    );

    assertNoWrites(mock);
  });

  test(`Documento corrupto: ${name}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      appointment: {
        priceCents: -1,
      },
    });

    await assert.rejects(
      () => operation(mock),
      PRECONDITION
    );

    assertNoWrites(mock);
  });

  test(`Bloqueo compartido: ${name}`, async (t) => {

    freezeClock(t);

    const mock = mockWithAppointment({
      lockRevision: 20,
    });

    await operation(mock);

    assertLockRevision(mock, 21);

    const transaction =
      mock.transactions[0];

    assert.equal(
      transaction.reads[0],
      LOCK_PATH
    );

    assert.equal(
      transaction.writes.length,
      2
    );

    assert.equal(
      transaction.writes[0].ref.path,
      APPOINTMENT_PATH
    );

    assert.equal(
      transaction.writes[1].ref.path,
      LOCK_PATH
    );

    assert.deepEqual(
      transaction.writes[1].options,
      { merge: true }
    );
  });
}

// ==================================================
// AUDITORÍA
// ==================================================

test('Registra la auditoría de cancelación', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const original =
    mock.get(APPOINTMENT_PATH);

  await changeStatus(mock, 'cancelled');

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(
    appointment.cancelledBy,
    OWNER_UID
  );

  assert.ok(
    appointment.cancelledAt instanceof Timestamp
  );

  assert.ok(
    appointment.cancelledAt.isEqual(
      appointment.updatedAt
    )
  );

  assert.ok(
    appointment.createdAt.isEqual(
      original.createdAt
    )
  );

  assert.equal(
    appointment.createdBy,
    original.createdBy
  );

  assertValidStoredAppointment(mock);
});

test('Registra la auditoría de eliminación', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const original =
    mock.get(APPOINTMENT_PATH);

  await removeAppointment(mock);

  const appointment =
    mock.get(APPOINTMENT_PATH);

  assert.equal(
    appointment.deletedBy,
    OWNER_UID
  );

  assert.ok(
    appointment.deletedAt instanceof Timestamp
  );

  assert.ok(
    appointment.deletedAt.isEqual(
      appointment.updatedAt
    )
  );

  assert.ok(
    appointment.createdAt.isEqual(
      original.createdAt
    )
  );

  assert.equal(
    appointment.createdBy,
    original.createdBy
  );

  assertValidStoredAppointment(mock);
});

test('El bloqueo registra el usuario responsable', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment({
    uid: DEVELOPER_UID,
  });

  await changeStatus(mock, 'cancelled');

  const lock =
    mock.get(LOCK_PATH);

  assert.equal(
    lock.updatedBy,
    DEVELOPER_UID
  );

  assert.ok(
    lock.updatedAt instanceof Timestamp
  );
});

test('Cambiar estado conserva los datos originales de la cita', async (t) => {

  freezeClock(t);

  const mock = mockWithAppointment();

  const original =
    mock.get(APPOINTMENT_PATH);

  await changeStatus(mock, 'cancelled');

  const updated =
    mock.get(APPOINTMENT_PATH);

  for (const field of [
    'clientId',
    'patientName',
    'serviceId',
    'serviceName',
    'priceCents',
    'currency',
    'dateISO',
    'startTime',
    'endTime',
    'durationMinutes',
    'timezone',
    'source',
    'notes',
    'recurrenceId',
    'clinicalEpisodeId',
    'clinicalSessionId',
  ]) {

    assert.deepEqual(
      updated[field],
      original[field],
      `Campo modificado indebidamente: ${field}`
    );
  }
});
