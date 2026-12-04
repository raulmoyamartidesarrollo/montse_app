const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const buildDir =
  process.env.APPOINTMENT_CALENDAR_TEST_BUILD_DIR;

if (!buildDir) {
  throw new Error(
    'Falta la variable APPOINTMENT_CALENDAR_TEST_BUILD_DIR.'
  );
}

const {
  resolveAppointmentCalendarDay,
  buildAppointmentCalendarAvailability,
} = require(path.join(
  buildDir,
  'utils/appointmentCalendarAvailability.js'
));

// ==================================================
// DATOS AUXILIARES
// ==================================================

const MONTH = '2027-08-01';

const DATE = '2027-08-10';

function slot(
  status = 'available',
  startTime = '09:00',
  endTime = '10:00'
) {
  return {
    startTime,
    endTime,
    status,
  };
}

function day(dateISO = DATE, overrides = {}) {
  return {
    dateISO,
    source: 'weekly',
    closed: false,
    reason: '',
    periods: [
      {
        start: '09:00',
        end: '10:00',
      },
    ],
    slots: [
      slot(),
    ],
    ...overrides,
  };
}

function calendar(days = [], overrides = {}) {
  return buildAppointmentCalendarAvailability({
    monthISO: MONTH,
    minimumDateISO: '2027-08-01',
    maximumDateISO: '2027-08-31',
    days,
    ...overrides,
  });
}

function assertSelectable(result, dateISO) {
  assert.equal(
    result.selectableDates.has(dateISO),
    true
  );

  assert.equal(
    result.disabledDates.has(dateISO),
    false
  );
}

function assertDisabled(result, dateISO) {
  assert.equal(
    result.selectableDates.has(dateISO),
    false
  );

  assert.equal(
    result.disabledDates.has(dateISO),
    true
  );
}

// ==================================================
// GRUPO A: DISPONIBILIDAD DEL CENTRO
// ==================================================

const availabilityCases = [

  [
    'Horario habitual con huecos disponibles',
    day(),
    true,
    'available',
  ],

  [
    'Horario habitual completamente ocupado',
    day(DATE, {
      slots: [slot('occupied')],
    }),
    false,
    'occupied',
  ],

  [
    'Horario habitual sin tramos reservables',
    day(DATE, {
      slots: [],
    }),
    false,
    'unavailable',
  ],

  [
    'Cierre semanal',
    day(DATE, {
      closed: true,
      periods: [],
      slots: [],
    }),
    false,
    'closed',
  ],

  [
    'Vacaciones',
    day(DATE, {
      source: 'vacation',
      closed: true,
      periods: [],
      slots: [],
    }),
    false,
    'vacation',
  ],

  [
    'Horario especial abierto',
    day(DATE, {
      source: 'special',
    }),
    true,
    'special',
  ],

  [
    'Horario especial cerrado',
    day(DATE, {
      source: 'special',
      closed: true,
      periods: [],
      slots: [],
    }),
    false,
    'closed',
  ],

  [
    'Horario especial ocupado',
    day(DATE, {
      source: 'special',
      slots: [slot('occupied')],
    }),
    false,
    'occupied',
  ],

  [
    'Horario sin configurar',
    day(DATE, {
      source: 'unconfigured',
      closed: true,
      periods: [],
      slots: [],
    }),
    false,
    'unavailable',
  ],

  [
    'Disponibilidad desconocida',
    undefined,
    false,
    'unavailable',
  ],

  [
    'Todos los huecos pasados',
    day(DATE, {
      slots: [slot('past')],
    }),
    false,
    'unavailable',
  ],

  [
    'Huecos ocupados y disponibles',
    day(DATE, {
      periods: [
        {
          start: '09:00',
          end: '11:00',
        },
      ],
      slots: [
        slot('occupied'),
        slot('available', '10:00', '11:00'),
      ],
    }),
    true,
    'available',
  ],

];

for (
  const [
    name,
    availability,
    expectedSelectable,
    expectedStatus,
  ] of availabilityCases
) {
  test('Disponibilidad: ' + name, () => {

    const state =
      resolveAppointmentCalendarDay(
        availability
      );

    assert.equal(
      state.selectable,
      expectedSelectable
    );

    assert.equal(
      state.mark.status,
      expectedStatus
    );

    const result = calendar(
      availability ? [availability] : []
    );

    assert.equal(
      result.markedDates[DATE].status,
      expectedStatus
    );

    if (expectedSelectable) {
      assertSelectable(result, DATE);
    } else {
      assertDisabled(result, DATE);
    }

  });
}

// ==================================================
// GRUPO B: EDICION DE CITAS
// ==================================================

test('Edicion: conservar fecha original ocupada', () => {

  const result = calendar([
    day(DATE, {
      slots: [slot('occupied')],
    }),
  ], {
    originalAppointmentDateISO: DATE,
  });

  assertSelectable(result, DATE);

  assert.equal(
    result.markedDates[DATE].status,
    'occupied'
  );

});

test('Edicion: conservar fecha original en vacaciones', () => {

  const result = calendar([
    day(DATE, {
      source: 'vacation',
      closed: true,
      periods: [],
      slots: [],
    }),
  ], {
    originalAppointmentDateISO: DATE,
  });

  assertSelectable(result, DATE);

  assert.equal(
    result.markedDates[DATE].status,
    'vacation'
  );

});

test('Edicion: conservar fecha original cerrada', () => {

  const result = calendar([
    day(DATE, {
      source: 'special',
      closed: true,
      periods: [],
      slots: [],
    }),
  ], {
    originalAppointmentDateISO: DATE,
  });

  assertSelectable(result, DATE);

  assert.equal(
    result.markedDates[DATE].status,
    'closed'
  );

});

test('Edicion: fecha original fuera del rango bloqueada', () => {

  const result = calendar([
    day(DATE),
  ], {
    minimumDateISO: '2027-08-11',
    originalAppointmentDateISO: DATE,
  });

  assertDisabled(result, DATE);

});

test('Edicion: fecha original sin datos bloqueada', () => {

  const result = calendar([], {
    originalAppointmentDateISO: DATE,
  });

  assertDisabled(result, DATE);

});

test('Edicion: otra fecha ocupada permanece bloqueada', () => {

  const otherDate = '2027-08-11';

  const result = calendar([
    day(DATE, {
      slots: [slot('occupied')],
    }),
    day(otherDate, {
      slots: [slot('occupied')],
    }),
  ], {
    originalAppointmentDateISO: DATE,
  });

  assertSelectable(result, DATE);
  assertDisabled(result, otherDate);

});

// ==================================================
// GRUPO C: VALIDACION DE FECHAS
// ==================================================

test('Fechas: anterior al minimo bloqueada', () => {

  const result = calendar([
    day(DATE),
  ], {
    minimumDateISO: '2027-08-11',
  });

  assertDisabled(result, DATE);

});

test('Fechas: posterior al maximo bloqueada', () => {

  const result = calendar([
    day(DATE),
  ], {
    maximumDateISO: '2027-08-09',
  });

  assertDisabled(result, DATE);

});

test('Fechas: limite minimo incluido', () => {

  const result = calendar([
    day(DATE),
  ], {
    minimumDateISO: DATE,
  });

  assertSelectable(result, DATE);

});

test('Fechas: limite maximo incluido', () => {

  const result = calendar([
    day(DATE),
  ], {
    maximumDateISO: DATE,
  });

  assertSelectable(result, DATE);

});

test('Fechas: disponibilidad duplicada rechazada', () => {

  assert.throws(
    () => calendar([
      day(DATE),
      day(DATE),
    ]),
    /incorrectas o duplicadas/
  );

});

test('Fechas: fechas ISO incorrectas rechazadas', () => {

  assert.throws(
    () => calendar([
      day('2027-02-30'),
    ]),
    /incorrectas o duplicadas/
  );

  const invalidOptions = [
    {
      monthISO: '2027-13-01',
    },
    {
      minimumDateISO: '2027-08-32',
    },
    {
      maximumDateISO: 'fecha-invalida',
    },
    {
      originalAppointmentDateISO: '2027-02-29',
    },
  ];

  for (const options of invalidOptions) {

    assert.throws(
      () => calendar([], options),
      /rango de fechas/
    );

  }

});

test('Fechas: rango invertido rechazado', () => {

  assert.throws(
    () => calendar([], {
      minimumDateISO: '2027-08-20',
      maximumDateISO: '2027-08-10',
    }),
    /rango de fechas/
  );

});

const monthCases = [
  [
    'Febrero bisiesto',
    '2028-02-01',
    '2028-02-29',
    29,
  ],
  [
    'Febrero no bisiesto',
    '2027-02-01',
    '2027-02-28',
    28,
  ],
  [
    'Mes de 30 dias',
    '2027-04-01',
    '2027-04-30',
    30,
  ],
  [
    'Mes de 31 dias',
    '2027-08-01',
    '2027-08-31',
    31,
  ],
];

for (
  const [
    name,
    start,
    end,
    expectedDays,
  ] of monthCases
) {
  test('Calendario: ' + name, () => {

    const result = calendar([
      day(start),
      day(end),
    ], {
      monthISO: start,
      minimumDateISO: start,
      maximumDateISO: end,
    });

    assert.equal(
      Object.keys(result.markedDates).length,
      expectedDays
    );

    assertSelectable(result, start);
    assertSelectable(result, end);

    assert.equal(
      result.selectableDates.size,
      2
    );

    assert.equal(
      result.disabledDates.size,
      expectedDays - 2
    );

  });
}

test('Calendario: mes sin disponibilidad bloqueado', () => {

  const result = calendar();

  assert.equal(
    result.selectableDates.size,
    0
  );

  assert.equal(
    result.disabledDates.size,
    31
  );

  assert.equal(
    Object.keys(result.markedDates).length,
    31
  );

});

// ==================================================
// GRUPO D: INTEGRIDAD DEL CALENDARIO
// ==================================================

test('Integridad: conjuntos sin fechas compartidas', () => {

  const result = calendar([
    day('2027-08-10'),
    day('2027-08-11', {
      slots: [slot('occupied')],
    }),
  ]);

  for (const dateISO of result.selectableDates) {

    assert.equal(
      result.disabledDates.has(dateISO),
      false
    );

  }

  for (const dateISO of result.disabledDates) {

    assert.equal(
      result.selectableDates.has(dateISO),
      false
    );

  }

});

test('Integridad: todos los dias clasificados', () => {

  const result = calendar([
    day('2027-08-10'),
    day('2027-08-11'),
    day('2027-08-12', {
      closed: true,
      periods: [],
      slots: [],
    }),
  ]);

  assert.equal(
    result.selectableDates.size +
      result.disabledDates.size,
    31
  );

  for (let number = 1; number <= 31; number++) {

    const dateISO =
      '2027-08-' +
      String(number).padStart(2, '0');

    assert.ok(
      result.markedDates[dateISO]
    );

    assert.notEqual(
      result.selectableDates.has(dateISO),
      result.disabledDates.has(dateISO)
    );

  }

});

test('Integridad: fechas de otros meses excluidas', () => {

  const result = calendar([
    day('2027-07-31'),
    day(DATE),
    day('2027-09-01'),
  ]);

  for (
    const dateISO of [
      '2027-07-31',
      '2027-09-01',
    ]
  ) {

    assert.equal(
      result.markedDates[dateISO],
      undefined
    );

    assert.equal(
      result.selectableDates.has(dateISO),
      false
    );

    assert.equal(
      result.disabledDates.has(dateISO),
      false
    );

  }

  assertSelectable(result, DATE);

});

const reasonCases = [

  [
    'Motivo de vacaciones conservado',
    {
      source: 'vacation',
      closed: true,
      reason: 'Vacaciones de verano',
      periods: [],
      slots: [],
    },
    'vacation',
  ],

  [
    'Motivo de cierre excepcional conservado',
    {
      source: 'special',
      closed: true,
      reason: 'Festivo local',
      periods: [],
      slots: [],
    },
    'closed',
  ],

  [
    'Motivo de horario especial conservado',
    {
      source: 'special',
      reason: 'Horario reducido',
    },
    'special',
  ],

];

for (
  const [
    name,
    overrides,
    expectedStatus,
  ] of reasonCases
) {
  test('Integridad: ' + name, () => {

    const result = calendar([
      day(DATE, overrides),
    ]);

    assert.equal(
      result.markedDates[DATE].status,
      expectedStatus
    );

    assert.equal(
      result.markedDates[DATE].label,
      overrides.reason
    );

  });
}
