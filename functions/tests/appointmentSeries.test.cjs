const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  validateAppointmentSeriesPreviewInput,
  calculateSeriesDateOffset,
  isSeriesAppointmentEditable,
} = require('../lib/appointments/appointmentSeries.js');

const {
  validateAppointmentSeriesUpdateInput,
  updateAppointmentSeries,
} = require('../lib/appointments/appointmentSeriesUpdate.js');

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
  SERIES_INPUT,
  SERIES_DATES,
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

const LOCK_PATH =
  `${CENTER_PATH}/scheduleLocks/availability`;

const ABORTED = {
  code: 'aborted',
};

const ALREADY_EXISTS = {
  code: 'already-exists',
};

const PREVIEW_INPUT = {
  appointmentId: 'generated-2',
  scope: 'all',
  serviceId: BASE_INPUT.serviceId,
  dateISO: '2026-12-09',
  startTime: '11:00',
  notes: 'Serie modificada',
};

const UPDATE_INPUT = {
  ...PREVIEW_INPUT,
  allowPartial: false,
  previewFingerprint: 'a'.repeat(64),
  acceptedAppointmentIds: [
    'generated-2',
    'generated-3',
    'generated-4',
  ],
  requestId: 'series-update-test',
};

// ==================================================
// UTILIDADES
// ==================================================

function freezeClock(t, now = NOW) {

  t.mock.timers.enable({
    apis: ['Date'],
    now,
  });
}

function appointmentPath(id) {

  return `${CENTER_PATH}/appointments/${id}`;
}

function seriesPath(id) {

  return `${CENTER_PATH}/appointmentSeries/${id}`;
}

function patchAppointment(mock, id, changes) {

  const path = appointmentPath(id);

  mock.put(path, {
    ...mock.get(path),
    ...changes,
  });
}

async function setup(t, options = {}) {

  freezeClock(t);

  const mock = createFirestoreMock();

  const created = await mock.run(
    validateAppointmentCreationInput({
      ...BASE_INPUT,
      ...SERIES_INPUT,
      requestId: 'create-series-test',
    })
  );

  const ids = created.appointmentIds;

  assert.equal(ids.length, 3);

  const input =
    validateAppointmentSeriesPreviewInput({
      ...PREVIEW_INPUT,
      appointmentId: ids[0],
      ...options,
    });

  return {
    mock,
    created,
    ids,
    input,
    recurrenceId: created.recurrenceId,
  };
}

function preview(context, overrides = {}) {

  return context.mock.previewSeries(
    validateAppointmentSeriesPreviewInput({
      ...context.input,
      ...overrides,
    })
  );
}

function confirmation(
  context,
  response,
  overrides = {}
) {

  return validateAppointmentSeriesUpdateInput({
    ...context.input,

    allowPartial:
      response.summary.conflicts > 0,

    previewFingerprint:
      response.previewFingerprint,

    acceptedAppointmentIds:
      response.occurrences
        .filter((item) => item.available)
        .map((item) => item.appointmentId),

    requestId: 'update-series-test',

    ...overrides,
  });
}

function update(context, payload) {

  return context.mock.runOperation(
    updateAppointmentSeries,
    payload
  );
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

function assertRevision(mock, revision) {

  assert.equal(
    mock.get(LOCK_PATH).revision,
    revision
  );
}

function occupy(mock, dateISO, startTime = '11:00') {

  mock.put(
    appointmentPath(`occupied-${dateISO}-${startTime.replace(':', '')}`),

    createFullAppointment({
      dateISO,
      startTime,
      endTime:
        `${String(Number(startTime.slice(0, 2)) + 1).padStart(2, '0')}:${startTime.slice(3)}`,
    })
  );
}

function storedAppointment(mock, id) {

  return serializeFullCenterAppointment({
    id,
    exists: true,
    data: () => mock.get(appointmentPath(id)),
  });
}

// ==================================================
// VALIDACIÓN DE PREVISUALIZACIÓN
// ==================================================

test('Acepta una previsualización válida', () => {

  assert.deepEqual(
    validateAppointmentSeriesPreviewInput(
      PREVIEW_INPUT
    ),
    PREVIEW_INPUT
  );
});

for (const scope of ['all', 'following']) {

  test(`Acepta alcance ${scope}`, () => {

    assert.equal(
      validateAppointmentSeriesPreviewInput({
        ...PREVIEW_INPUT,
        scope,
      }).scope,
      scope
    );
  });
}

for (const scope of [
  'single',
  '',
  null,
  undefined,
  'ALL',
  123,
]) {

  test(`Rechaza alcance inválido: ${String(scope)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesPreviewInput({
        ...PREVIEW_INPUT,
        scope,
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
]) {

  test(`Rechaza previsualización inválida: ${String(payload)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesPreviewInput(
        payload
      ),
      INVALID
    );
  });
}

for (const field of Object.keys(PREVIEW_INPUT)) {

  test(`Rechaza previsualización sin ${field}`, () => {

    const payload = {
      ...PREVIEW_INPUT,
    };

    delete payload[field];

    assert.throws(
      () => validateAppointmentSeriesPreviewInput(
        payload
      ),
      INVALID
    );
  });
}

for (const extra of [
  { clientId: 'other-patient' },
  { priceCents: 1 },
  { recurrenceId: 'other-series' },
  { status: 'completed' },
  { deleted: true },
]) {

  test(`Rechaza campos adicionales: ${JSON.stringify(extra)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesPreviewInput({
        ...PREVIEW_INPUT,
        ...extra,
      }),
      INVALID
    );
  });
}

for (const dateISO of [
  '2026-02-30',
  '2026-13-01',
  '09/12/2026',
  '',
  null,
]) {

  test(`Rechaza fecha inválida: ${String(dateISO)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesPreviewInput({
        ...PREVIEW_INPUT,
        dateISO,
      }),
      INVALID
    );
  });
}

for (const startTime of [
  '',
  '25:00',
  '09:75',
  '9:00',
  null,
]) {

  test(`Rechaza hora inválida: ${String(startTime)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesPreviewInput({
        ...PREVIEW_INPUT,
        startTime,
      }),
      INVALID
    );
  });
}

test('Normaliza las observaciones', () => {

  assert.equal(
    validateAppointmentSeriesPreviewInput({
      ...PREVIEW_INPUT,
      notes: '  Nueva observación  ',
    }).notes,
    'Nueva observación'
  );
});

// ==================================================
// VALIDACIÓN DE CONFIRMACIÓN
// ==================================================

test('Acepta confirmación válida', () => {

  assert.deepEqual(
    validateAppointmentSeriesUpdateInput(
      UPDATE_INPUT
    ),
    UPDATE_INPUT
  );
});

test('Ordena los identificadores aceptados', () => {

  const result =
    validateAppointmentSeriesUpdateInput({
      ...UPDATE_INPUT,
      acceptedAppointmentIds: ['c', 'a', 'b'],
    });

  assert.deepEqual(
    result.acceptedAppointmentIds,
    ['a', 'b', 'c']
  );
});

for (const allowPartial of [
  null,
  undefined,
  'true',
  1,
]) {

  test(`Rechaza allowPartial inválido: ${String(allowPartial)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesUpdateInput({
        ...UPDATE_INPUT,
        allowPartial,
      }),
      INVALID
    );
  });
}

for (const previewFingerprint of [
  '',
  null,
  'a'.repeat(63),
  'a'.repeat(65),
  'g'.repeat(64),
  'A'.repeat(64),
]) {

  test(`Rechaza fingerprint inválido: ${String(previewFingerprint)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesUpdateInput({
        ...UPDATE_INPUT,
        previewFingerprint,
      }),
      INVALID
    );
  });
}

for (const acceptedAppointmentIds of [
  [],
  null,
  'appointment-test',
  ['a', 'a'],
  ['invalid/id'],
  ['__reserved__'],
  [123],
  Array.from(
    { length: 53 },
    (_, index) => `appointment-${index}`
  ),
]) {

  test(`Rechaza identificadores aceptados inválidos: ${JSON.stringify(acceptedAppointmentIds)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesUpdateInput({
        ...UPDATE_INPUT,
        acceptedAppointmentIds,
      }),
      INVALID
    );
  });
}

for (const requestId of [
  '',
  null,
  'invalid/id',
  '__reserved__',
  'a'.repeat(129),
]) {

  test(`Rechaza requestId inválido: ${String(requestId)}`, () => {

    assert.throws(
      () => validateAppointmentSeriesUpdateInput({
        ...UPDATE_INPUT,
        requestId,
      }),
      INVALID
    );
  });
}

test('Acepta exactamente 52 identificadores', () => {

  const result =
    validateAppointmentSeriesUpdateInput({
      ...UPDATE_INPUT,

      acceptedAppointmentIds:
        Array.from(
          { length: 52 },
          (_, index) => `appointment-${index}`
        ),
    });

  assert.equal(
    result.acceptedAppointmentIds.length,
    52
  );
});

// ==================================================
// DESPLAZAMIENTO DE FECHAS
// ==================================================

for (const [original, target, expected] of [
  ['2026-12-07', '2026-12-09', 2],
  ['2026-12-09', '2026-12-07', -2],
  ['2026-12-07', '2026-12-07', 0],
  ['2026-12-31', '2027-01-01', 1],
  ['2027-01-01', '2026-12-31', -1],
  ['2028-02-28', '2028-03-01', 2],
  ['2027-02-28', '2027-03-01', 1],
  ['2027-03-27', '2027-03-29', 2],
  ['2027-10-30', '2027-11-01', 2],
]) {

  test(`Desplazamiento ${original} -> ${target}`, () => {

    assert.equal(
      calculateSeriesDateOffset(original, target),
      expected
    );
  });
}

test('Rechaza fechas inválidas al calcular desplazamiento', () => {

  assert.throws(
    () => calculateSeriesDateOffset(
      '2026-02-30',
      '2026-12-07'
    ),
    INVALID
  );
});

// ==================================================
// PREVISUALIZACIÓN DE SERIES
// ==================================================

test('Previsualiza toda la serie', async (t) => {

  const context = await setup(t);

  const result = await preview(context);

  assert.equal(result.success, true);
  assert.equal(result.timezone, 'Europe/Madrid');
  assert.equal(result.recurrenceId, context.recurrenceId);

  assert.deepEqual(result.summary, {
    total: 3,
    available: 3,
    conflicts: 0,
    allAvailable: true,
  });

  assert.deepEqual(
    result.occurrences.map((item) => item.dateISO),
    [
      '2026-12-09',
      '2026-12-16',
      '2026-12-23',
    ]
  );

  assertNoWrites(context.mock);
  assertRevision(context.mock, 1);
});

test('Previsualiza únicamente la cita seleccionada y siguientes', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    appointmentId: context.ids[1],
    scope: 'following',
    dateISO: '2026-12-16',
  });

  assert.deepEqual(
    result.occurrences.map(
      (item) => item.appointmentId
    ),
    context.ids.slice(1)
  );

  assert.deepEqual(
    result.occurrences.map((item) => item.dateISO),
    [
      '2026-12-16',
      '2026-12-23',
    ]
  );
});

test('El alcance all incluye citas anteriores a la seleccionada', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    appointmentId: context.ids[1],
    scope: 'all',
    dateISO: '2026-12-16',
  });

  assert.equal(result.summary.total, 3);

  assert.deepEqual(
    result.occurrences.map((item) => item.dateISO),
    [
      '2026-12-09',
      '2026-12-16',
      '2026-12-23',
    ]
  );
});

test('Permite desplazar la serie hacia fechas anteriores', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    dateISO: '2026-12-04',
  });

  assert.deepEqual(
    result.occurrences.map((item) => item.dateISO),
    [
      '2026-12-04',
      '2026-12-11',
      '2026-12-18',
    ]
  );

  assert.equal(result.summary.available, 3);
});

test('Conserva las fechas originales en la previsualización', async (t) => {

  const context = await setup(t);

  const result = await preview(context);

  assert.deepEqual(
    result.occurrences.map(
      (item) => item.originalDateISO
    ),
    SERIES_DATES
  );

  assert.ok(
    result.occurrences.every(
      (item) =>
        item.originalStartTime === '09:00' &&
        item.originalEndTime === '10:00'
    )
  );
});

test('Previsualizar no modifica los documentos', async (t) => {

  const context = await setup(t);

  const original =
    context.mock.list('appointments');

  await preview(context);

  assert.deepEqual(
    context.mock.list('appointments'),
    original
  );

  assertNoWrites(context.mock);
});

test('El fingerprint es estable para la misma propuesta', async (t) => {

  const context = await setup(t);

  const first = await preview(context);
  const second = await preview(context);

  assert.match(
    first.previewFingerprint,
    /^[a-f0-9]{64}$/
  );

  assert.equal(
    first.previewFingerprint,
    second.previewFingerprint
  );
});

test('El fingerprint no depende únicamente de la hora de consulta', async (t) => {

  const context = await setup(t);

  const first = await preview(context);

  const second =
    await context.mock.previewSeries(
      context.input,
      new Date('2026-12-01T07:01:00Z')
    );

  assert.notEqual(
    first.calculatedAt,
    second.calculatedAt
  );

  assert.equal(
    first.previewFingerprint,
    second.previewFingerprint
  );
});

// ==================================================
// EXCLUSIÓN DE CITAS NO MODIFICABLES
// ==================================================

for (const changes of [
  { status: 'completed' },
  { status: 'in_progress' },
  { status: 'no_show' },
  {
    status: 'cancelled',
    cancelledAt: Timestamp.fromDate(NOW),
    cancelledBy: OWNER_UID,
  },
  {
    deleted: true,
    deletedAt: Timestamp.fromDate(NOW),
    deletedBy: OWNER_UID,
  },
  {
    clinicalEpisodeId: 'episode-test',
  },
  {
    clinicalEpisodeId: 'episode-test',
    clinicalSessionId: 'session-test',
  },
  {
    dateISO: '2026-11-30',
  },
]) {

  test(`Excluye cita no modificable: ${JSON.stringify(changes)}`, async (t) => {

    const context = await setup(t);

    patchAppointment(
      context.mock,
      context.ids[2],
      changes
    );

    const result = await preview(context);

    assert.equal(result.summary.total, 2);

    assert.ok(
      result.occurrences.every(
        (item) =>
          item.appointmentId !== context.ids[2]
      )
    );
  });
}

test('Permite incluir citas pendientes', async (t) => {

  const context = await setup(t);

  patchAppointment(
    context.mock,
    context.ids[1],
    { status: 'pending' }
  );

  const result = await preview(context);

  assert.equal(result.summary.total, 3);
});

test('Una cita que ya ha comenzado no es editable en serie', () => {

  const appointment =
    serializeFullCenterAppointment({
      id: 'appointment-test',
      exists: true,
      data: () => createFullAppointment(),
    });

  assert.equal(
    isSeriesAppointmentEditable(
      appointment,
      new Date('2026-12-07T08:00:00Z')
    ),
    false
  );
});

for (const changes of [
  { recurrenceId: null },
  { status: 'completed' },
  { clinicalEpisodeId: 'episode-test' },
  { dateISO: '2026-11-30' },
]) {

  test(`Rechaza cita seleccionada no editable: ${JSON.stringify(changes)}`, async (t) => {

    const context = await setup(t);

    patchAppointment(
      context.mock,
      context.ids[0],
      changes
    );

    await assert.rejects(
      () => preview(context),
      PRECONDITION
    );

    assertNoWrites(context.mock);
  });
}

// ==================================================
// DISPONIBILIDAD
// ==================================================

test('Detecta una cita ocupada dentro de la propuesta', async (t) => {

  const context = await setup(t);

  occupy(
    context.mock,
    '2026-12-16'
  );

  const result = await preview(context);

  assert.deepEqual(result.summary, {
    total: 3,
    available: 2,
    conflicts: 1,
    allAvailable: false,
  });

  assert.equal(
    result.occurrences[1].status,
    'occupied'
  );
});

test('Detecta todos los horarios ocupados', async (t) => {

  const context = await setup(t);

  for (const dateISO of [
    '2026-12-09',
    '2026-12-16',
    '2026-12-23',
  ]) {

    occupy(context.mock, dateISO);
  }

  const result = await preview(context);

  assert.equal(result.summary.available, 0);
  assert.equal(result.summary.conflicts, 3);
});

test('Detecta días cerrados', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    dateISO: '2026-12-12',
  });

  assert.equal(result.summary.available, 0);

  assert.ok(
    result.occurrences.every(
      (item) => item.status === 'closed'
    )
  );
});

test('Detecta horarios fuera de apertura', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    startTime: '15:00',
  });

  assert.equal(result.summary.available, 0);

  assert.ok(
    result.occurrences.every(
      (item) => item.status === 'outside_schedule'
    )
  );
});

test('Detecta un festivo dentro de la propuesta', async (t) => {

  const context = await setup(t);

  context.mock.put(
    `${CENTER_PATH}/specialSchedules/2026-12-16`,
    {
      dateISO: '2026-12-16',
      closed: true,
      periods: [],
      reason: 'Festivo',
    }
  );

  const result = await preview(context);

  assert.equal(
    result.occurrences[1].status,
    'closed'
  );

  assert.equal(result.summary.available, 2);
});

test('Detecta vacaciones dentro de la propuesta', async (t) => {

  const context = await setup(t);

  context.mock.put(
    `${CENTER_PATH}/vacations/ABCDEFGHIJKLMNOPQRST`,
    {
      startDateISO: '2026-12-15',
      endDateISO: '2026-12-17',
      reason: 'Vacaciones',
    }
  );

  const result = await preview(context);

  assert.equal(
    result.occurrences[1].status,
    'vacation'
  );

  assert.equal(result.summary.available, 2);
});

test('Una cita no bloquea su propio horario original', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    dateISO: '2026-12-07',
    startTime: '09:00',
  });

  assert.equal(result.summary.available, 3);
});

test('Otra cita de la misma serie puede bloquear el destino', async (t) => {

  const context = await setup(t);

  const result = await preview(context, {
    dateISO: '2026-12-14',
    startTime: '09:00',
  });

  assert.deepEqual(
    result.occurrences.map((item) => item.status),
    [
      'occupied',
      'occupied',
      'available',
    ]
  );
});

test('Detecta destinos duplicados dentro de la propuesta', async (t) => {

  const context = await setup(t);

  patchAppointment(
    context.mock,
    context.ids[1],
    {
      dateISO: '2026-12-07',
      startTime: '10:00',
      endTime: '11:00',
    }
  );

  const result = await preview(context);

  assert.equal(result.summary.available, 2);
  assert.equal(result.summary.conflicts, 1);
});

// ==================================================
// CONFIRMACIÓN COMPLETA
// ==================================================

test('Actualiza todas las citas de la serie', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  const result = await update(
    context,
    confirmation(context, response)
  );

  assert.deepEqual(result, {
    success: true,
    recurrenceId: context.recurrenceId,
    updatedAppointmentIds: [...context.ids].sort(),
    skippedAppointmentIds: [],
    totalRequested: 3,
    totalUpdated: 3,
    totalSkipped: 0,
  });

  assert.deepEqual(
    context.ids.map(
      (id) => storedAppointment(context.mock, id).dateISO
    ),
    [
      '2026-12-09',
      '2026-12-16',
      '2026-12-23',
    ]
  );

  for (const id of context.ids) {

    const appointment =
      storedAppointment(context.mock, id);

    assert.equal(appointment.startTime, '11:00');
    assert.equal(appointment.endTime, '12:00');
    assert.equal(appointment.notes, 'Serie modificada');

    assert.equal(
      appointment.recurrenceId,
      context.recurrenceId
    );
  }

  assertRevision(context.mock, 2);
});

test('Actualiza solo la cita seleccionada y siguientes', async (t) => {

  const context = await setup(t);

  context.input = {
    ...context.input,
    appointmentId: context.ids[1],
    scope: 'following',
    dateISO: '2026-12-16',
  };

  const original =
    context.mock.get(
      appointmentPath(context.ids[0])
    );

  const response = await preview(context);

  const result = await update(
    context,
    confirmation(context, response)
  );

  assert.equal(result.totalUpdated, 2);

  assert.deepEqual(
    context.mock.get(
      appointmentPath(context.ids[0])
    ),
    original
  );

  assert.deepEqual(
    result.updatedAppointmentIds,
    context.ids.slice(1).sort()
  );
});

test('No crea nuevas citas al modificar una serie', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  assert.equal(
    context.mock.list('appointments').length,
    3
  );

  assert.equal(
    context.mock.list('appointmentSeries').length,
    1
  );
});

// ==================================================
// ACTUALIZACIÓN PARCIAL
// ==================================================

test('Actualiza las citas disponibles y conserva la conflictiva', async (t) => {

  const context = await setup(t);

  occupy(context.mock, '2026-12-16');

  const original =
    context.mock.get(
      appointmentPath(context.ids[1])
    );

  const response = await preview(context);

  const result = await update(
    context,
    confirmation(context, response)
  );

  assert.equal(result.totalRequested, 3);
  assert.equal(result.totalUpdated, 2);
  assert.equal(result.totalSkipped, 1);

  assert.deepEqual(
    result.skippedAppointmentIds,
    [context.ids[1]]
  );

  assert.deepEqual(
    context.mock.get(
      appointmentPath(context.ids[1])
    ),
    original
  );

  assertRevision(context.mock, 2);
});

test('Rechaza conflictos cuando no se permite actualización parcial', async (t) => {

  const context = await setup(t);

  occupy(context.mock, '2026-12-16');

  const response = await preview(context);

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response, {
        allowPartial: false,
      })
    ),
    PRECONDITION
  );

  assertNoWrites(context.mock);
  assertRevision(context.mock, 1);
});

test('Rechaza actualización cuando no hay ninguna cita disponible', async (t) => {

  const context = await setup(t);

  for (const dateISO of [
    '2026-12-09',
    '2026-12-16',
    '2026-12-23',
  ]) {

    occupy(context.mock, dateISO);
  }

  const response = await preview(context);

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response, {
        acceptedAppointmentIds: [
          context.ids[0],
        ],
      })
    ),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});

test('Rechaza confirmar solo una parte de las citas disponibles', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response, {
        allowPartial: true,
        acceptedAppointmentIds: [
          context.ids[0],
        ],
      })
    ),
    ABORTED
  );

  assertNoWrites(context.mock);
});

test('Rechaza confirmar una cita conflictiva', async (t) => {

  const context = await setup(t);

  occupy(context.mock, '2026-12-16');

  const response = await preview(context);

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response, {
        acceptedAppointmentIds: context.ids,
      })
    ),
    ABORTED
  );

  assertNoWrites(context.mock);
});

// ==================================================
// SERVICIOS Y PRECIOS
// ==================================================

test('Actualiza servicio y precio de todas las citas', async (t) => {

  const context = await setup(t, {
    serviceId: 'second-service',
  });

  context.mock.put(
    `${CENTER_PATH}/services/second-service`,
    createService({
      name: 'Readaptación',
      priceCents: 7500,
    })
  );

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  for (const id of context.ids) {

    const appointment =
      storedAppointment(context.mock, id);

    assert.equal(
      appointment.serviceId,
      'second-service'
    );

    assert.equal(
      appointment.serviceName,
      'Readaptación'
    );

    assert.equal(appointment.priceCents, 7500);
  }
});

test('Conserva el precio histórico si no cambia el servicio', async (t) => {

  const context = await setup(t);

  context.mock.put(
    `${CENTER_PATH}/services/${BASE_INPUT.serviceId}`,
    createService({
      name: 'Nuevo nombre',
      priceCents: 9000,
    })
  );

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  for (const id of context.ids) {

    const appointment =
      storedAppointment(context.mock, id);

    assert.equal(appointment.priceCents, 5000);

    assert.equal(
      appointment.serviceName,
      'Fisioterapia'
    );
  }
});

for (const changes of [
  { active: false },
  { deleted: true },
  { durationMinutes: 30 },
  { priceCents: -1 },
  { priceCents: 1.5 },
  { name: '' },
]) {

  test(`Rechaza servicio inválido: ${JSON.stringify(changes)}`, async (t) => {

    const context = await setup(t);

    context.mock.put(
      `${CENTER_PATH}/services/${BASE_INPUT.serviceId}`,
      createService(changes)
    );

    await assert.rejects(
      () => preview(context),
      PRECONDITION
    );

    assertNoWrites(context.mock);
  });
}

// ==================================================
// FINGERPRINT Y CAMBIOS SIMULTÁNEOS
// ==================================================

const FINGERPRINT_CHANGES = [

  [
    'nueva ocupación',
    (context) => {
      occupy(context.mock, '2026-12-16');
    },
  ],

  [
    'precio del servicio',
    (context) => {
      context.mock.put(
        `${CENTER_PATH}/services/${BASE_INPUT.serviceId}`,
        createService({
          priceCents: 8500,
        })
      );
    },
  ],

  [
    'nombre del servicio',
    (context) => {
      context.mock.put(
        `${CENTER_PATH}/services/${BASE_INPUT.serviceId}`,
        createService({
          name: 'Nuevo tratamiento',
        })
      );
    },
  ],

  [
    'observaciones de una cita',
    (context) => {
      patchAppointment(
        context.mock,
        context.ids[1],
        {
          notes: 'Modificada por otro usuario',
        }
      );
    },
  ],

  [
    'fecha de auditoría',
    (context) => {
      patchAppointment(
        context.mock,
        context.ids[1],
        {
          updatedAt: Timestamp.fromDate(
            new Date('2026-12-01T07:01:00Z')
          ),
        }
      );
    },
  ],

  [
    'estado de una cita',
    (context) => {
      patchAppointment(
        context.mock,
        context.ids[1],
        {
          status: 'pending',
        }
      );
    },
  ],

  [
    'vinculación clínica',
    (context) => {
      patchAppointment(
        context.mock,
        context.ids[1],
        {
          clinicalEpisodeId: 'episode-test',
        }
      );
    },
  ],
];

for (const [name, change] of FINGERPRINT_CHANGES) {

  test(`Rechaza previsualización obsoleta: ${name}`, async (t) => {

    const context = await setup(t);

    const response = await preview(context);

    const payload =
      confirmation(context, response);

    change(context);

    await assert.rejects(
      () => update(context, payload),
      ABORTED
    );

    assertNoWrites(context.mock);
    assertRevision(context.mock, 1);
  });
}

test('Rechaza si un horario conflictivo vuelve a estar disponible', async (t) => {

  const context = await setup(t);

  occupy(context.mock, '2026-12-16');

  const response = await preview(context);

  const payload =
    confirmation(context, response);

  context.mock.remove(
    appointmentPath('occupied-2026-12-16-1100')
  );

  await assert.rejects(
    () => update(context, payload),
    ABORTED
  );

  assertNoWrites(context.mock);
});

test('Rechaza modificar parámetros después de previsualizar', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response, {
        notes: 'Propuesta diferente',
      })
    ),
    ABORTED
  );

  assertNoWrites(context.mock);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Repetir la misma operación devuelve el resultado original', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  const payload =
    confirmation(context, response);

  const first =
    await update(context, payload);

  const second =
    await update(context, payload);

  assert.deepEqual(second, first);

  assertNoWrites(context.mock);
  assertRevision(context.mock, 2);

  assert.equal(
    context.mock.list('appointmentRequests').length,
    2
  );
});

test('Rechaza reutilizar requestId con datos diferentes', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  const payload =
    confirmation(context, response);

  await update(context, payload);

  await assert.rejects(
    () => update(context, {
      ...payload,
      notes: 'Otra operación',
    }),
    ALREADY_EXISTS
  );

  assertNoWrites(context.mock);
  assertRevision(context.mock, 2);
});

test('Permite una nueva modificación con otro requestId', async (t) => {

  const context = await setup(t);

  const first = await preview(context);

  await update(
    context,
    confirmation(context, first)
  );

  context.input = {
    ...context.input,
    dateISO: '2026-12-10',
    startTime: '12:00',
  };

  const second = await preview(context);

  const result = await update(
    context,
    confirmation(context, second, {
      requestId: 'second-series-update',
    })
  );

  assert.equal(result.totalUpdated, 3);

  assertRevision(context.mock, 3);
});

// ==================================================
// INTEGRIDAD DE LA SERIE
// ==================================================

test('Rechaza una serie inexistente', async (t) => {

  const context = await setup(t);

  context.mock.remove(
    seriesPath(context.recurrenceId)
  );

  await assert.rejects(
    () => preview(context),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});

test('Rechaza citas de distintos pacientes en la misma serie', async (t) => {

  const context = await setup(t);

  patchAppointment(
    context.mock,
    context.ids[1],
    {
      clientId: 'other-patient',
    }
  );

  await assert.rejects(
    () => preview(context),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});

test('Rechaza documentos corruptos dentro de la serie', async (t) => {

  const context = await setup(t);

  patchAppointment(
    context.mock,
    context.ids[1],
    {
      priceCents: -1,
    }
  );

  await assert.rejects(
    () => preview(context),
    PRECONDITION
  );
});

test('Rechaza series de más de 52 citas', async (t) => {

  const context = await setup(t);

  for (let index = 0; index < 50; index++) {

    context.mock.put(
      appointmentPath(`extra-${index}`),
      createFullAppointment({
        recurrenceId: context.recurrenceId,
      })
    );
  }

  assert.equal(
    context.mock.list('appointments').length,
    53
  );

  await assert.rejects(
    () => preview(context),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});

test('Rechaza una cita seleccionada inexistente', async (t) => {

  const context = await setup(t);

  await assert.rejects(
    () => preview(context, {
      appointmentId: 'missing-appointment',
    }),
    { code: 'not-found' }
  );
});

// ==================================================
// SEGURIDAD
// ==================================================

function cloneForUser(context, options = {}) {

  const mock =
    createFirestoreMock(options);

  for (const collection of [
    'appointments',
    'appointmentSeries',
  ]) {

    for (const document of
      context.mock.list(collection)
    ) {

      mock.put(
        document.path,
        document.data
      );
    }
  }

  return {
    ...context,
    mock,
  };
}

test('El propietario puede editar series de pacientes reales', async (t) => {

  const original = await setup(t);

  const context = cloneForUser(original, {
    client: {
      isTest: false,
    },
  });

  const response = await preview(context);

  const result = await update(
    context,
    confirmation(context, response)
  );

  assert.equal(result.totalUpdated, 3);
});

test('El desarrollador puede editar series de pacientes de prueba', async (t) => {

  const original = await setup(t);

  const context = cloneForUser(original, {
    uid: DEVELOPER_UID,
  });

  const response = await preview(context);

  const result = await update(
    context,
    confirmation(context, response)
  );

  assert.equal(result.totalUpdated, 3);

  assert.equal(
    storedAppointment(
      context.mock,
      context.ids[0]
    ).updatedBy,
    DEVELOPER_UID
  );
});

for (const [name, options] of [
  [
    'developer con paciente real',
    {
      uid: DEVELOPER_UID,
      client: { isTest: false },
    },
  ],
  [
    'paciente eliminado',
    {
      client: { deleted: true },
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
      user: { centerId: 'other-center' },
    },
  ],
  [
    'owner no activado',
    {
      center: { ownerActivated: false },
    },
  ],
  [
    'usuario sin rol autorizado',
    {
      user: { roles: ['patient'] },
    },
  ],
]) {

  test(`Deniega previsualización y modificación: ${name}`, async (t) => {

    const original = await setup(t);

    const response = await preview(original);

    const payload =
      confirmation(original, response);

    const context =
      cloneForUser(original, options);

    await assert.rejects(
      () => preview(context),
      DENIED
    );

    assertNoWrites(context.mock);

    await assert.rejects(
      () => update(context, payload),
      DENIED
    );

    assertNoWrites(context.mock);
  });
}

test('Rechaza modificar series de pacientes inactivos', async (t) => {

  const context = await setup(t);

  context.mock.put(
    `${CENTER_PATH}/clients/${BASE_INPUT.clientId}`,
    createClient({
      status: 'inactive',
    })
  );

  await assert.rejects(
    () => preview(context),
    PRECONDITION
  );
});

// ==================================================
// AUDITORÍA Y TRANSACCIONES
// ==================================================

test('Conserva la auditoría de creación de las citas', async (t) => {

  const context = await setup(t);

  const originals = context.ids.map(
    (id) => context.mock.get(appointmentPath(id))
  );

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  for (let index = 0; index < context.ids.length; index++) {

    const appointment = context.mock.get(
      appointmentPath(context.ids[index])
    );

    assert.ok(
      appointment.createdAt.isEqual(
        originals[index].createdAt
      )
    );

    assert.equal(
      appointment.createdBy,
      originals[index].createdBy
    );

    assert.equal(
      appointment.updatedBy,
      OWNER_UID
    );

    assert.ok(
      appointment.updatedAt instanceof Timestamp
    );
  }
});

test('Actualiza la auditoría de la serie sin alterar sus metadatos históricos', async (t) => {

  const context = await setup(t);

  const path =
    seriesPath(context.recurrenceId);

  const original =
    context.mock.get(path);

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  const updated =
    context.mock.get(path);

  for (const key of Object.keys(original)) {

    if (
      key === 'updatedAt' ||
      key === 'updatedBy'
    ) {
      continue;
    }

    assert.deepEqual(
      updated[key],
      original[key],
      `Metadato modificado: ${key}`
    );
  }

  assert.equal(updated.updatedBy, OWNER_UID);

  assert.ok(
    updated.updatedAt instanceof Timestamp
  );
});

test('Actualiza citas, serie, operación y bloqueo en una transacción', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  const transaction =
    context.mock.transactions.at(-1);

  assert.equal(
    transaction.reads[0],
    LOCK_PATH
  );

  assert.equal(
    transaction.writes.length,
    7
  );

  assert.equal(
    transaction.writes.filter(
      (item) => item.type === 'update'
    ).length,
    4
  );

  assert.equal(
    transaction.writes.filter(
      (item) => item.type === 'create'
    ).length,
    1
  );

  const lockWrite =
    transaction.writes.at(-2);

  const synchronizationWrite =
    transaction.writes.at(-1);

  // Validar bloqueo interno.

  assert.equal(lockWrite.type, 'set');

  assert.equal(
    lockWrite.ref.path,
    LOCK_PATH
  );

  assert.deepEqual(
    lockWrite.options,
    { merge: true }
  );

  // Validar documento de sincronizacion.

  assert.equal(
    synchronizationWrite.type,
    'set'
  );

  assert.equal(
    synchronizationWrite.ref.path,
    `${CENTER_PATH}/synchronization/availability`
  );

  assert.equal(
    synchronizationWrite.options,
    undefined
  );

  assert.equal(
    synchronizationWrite.data.revision,
    lockWrite.data.revision
  );

  assert.equal(
    synchronizationWrite.data.revision,
    2
  );

  assert.deepEqual(
    Object.keys(synchronizationWrite.data).sort(),
    ['revision', 'updatedAt']
  );

  assert.ok(
    synchronizationWrite.data.updatedAt.isEqual(
      lockWrite.data.updatedAt
    )
  );

  assertRevision(context.mock, 2);

  // Comprobar persistencia del documento.

  const synchronization = context.mock.get(
    `${CENTER_PATH}/synchronization/availability`
  );

  assert.ok(synchronization);

  assert.equal(
    synchronization.revision,
    2
  );

  assert.deepEqual(
    Object.keys(synchronization).sort(),
    ['revision', 'updatedAt']
  );
});

test('Rechaza un bloqueo corrupto sin modificar la serie', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  context.mock.put(LOCK_PATH, {
    revision: -1,
  });

  await assert.rejects(
    () => update(
      context,
      confirmation(context, response)
    ),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});

test('Mover una serie libera los horarios originales', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  const replacement =
    await context.mock.run(
      validateAppointmentCreationInput({
        ...BASE_INPUT,
        requestId: 'replacement-after-series',
      })
    );

  assert.equal(
    replacement.totalCreated,
    1
  );

  assertRevision(context.mock, 3);
});

test('Los nuevos horarios quedan ocupados después de modificar la serie', async (t) => {

  const context = await setup(t);

  const response = await preview(context);

  await update(
    context,
    confirmation(context, response)
  );

  await assert.rejects(
    () => context.mock.run(
      validateAppointmentCreationInput({
        ...BASE_INPUT,

        dateISO: '2026-12-09',
        startTime: '11:00',

        acceptedDates: [
          '2026-12-09',
        ],

        requestId: 'occupied-after-series',
      })
    ),
    PRECONDITION
  );

  assertNoWrites(context.mock);
});
