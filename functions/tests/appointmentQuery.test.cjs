const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_APPOINTMENT_QUERY_DAYS,
  validateAppointmentDateQuery,
  generateAppointmentQueryDates,
} = require('../lib/appointments/appointmentQuery.js');

// ==================================================
// CONSTANTES
// ==================================================

test('El máximo de días por consulta es 42', () => {
  assert.equal(MAX_APPOINTMENT_QUERY_DAYS, 42);
});

// ==================================================
// CONSULTAS VÁLIDAS
// ==================================================

const validQueries = [
  ['Consulta diaria', '2026-12-07', '2026-12-07', 1],
  ['Consulta semanal', '2026-12-07', '2026-12-13', 7],
  ['Mes de 31 días', '2026-12-01', '2026-12-31', 31],
  ['Mes de 30 días', '2026-11-01', '2026-11-30', 30],
  ['Febrero no bisiesto', '2027-02-01', '2027-02-28', 28],
  ['Febrero bisiesto', '2028-02-01', '2028-02-29', 29],
  ['Calendario completo', '2026-11-30', '2027-01-10', 42],
  ['Consulta histórica', '2020-01-01', '2020-01-31', 31],
  ['Consulta futura', '2035-01-01', '2035-01-31', 31],
  ['Cambio de mes', '2026-11-29', '2026-12-02', 4],
  ['Cambio de año', '2026-12-30', '2027-01-02', 4],
];

for (const [name, fromDateISO, toDateISO, count] of validQueries) {
  test(name, () => {
    const input = {
      fromDateISO,
      toDateISO,
    };

    const query =
      validateAppointmentDateQuery(input);

    assert.deepEqual(query, input);

    const dates =
      generateAppointmentQueryDates(query);

    assert.equal(dates.length, count);
    assert.equal(dates[0], fromDateISO);
    assert.equal(dates[dates.length - 1], toDateISO);

    assert.equal(
      new Set(dates).size,
      count
    );
  });
}

// ==================================================
// PETICIONES INVÁLIDAS
// ==================================================

const invalidPayloads = [
  ['undefined', undefined],
  ['null', null],
  ['Array', []],
  ['Cadena', '2026-12-01'],
  ['Número', 123],
  ['Booleano', true],
  ['Objeto vacío', {}],
  ['Sin fecha inicial', {
    toDateISO: '2026-12-31',
  }],
  ['Sin fecha final', {
    fromDateISO: '2026-12-01',
  }],
  ['Campo adicional', {
    fromDateISO: '2026-12-01',
    toDateISO: '2026-12-31',
    clientId: 'patient-test',
  }],
  ['Centro no permitido', {
    fromDateISO: '2026-12-01',
    toDateISO: '2026-12-31',
    centerId: 'other-center',
  }],
];

for (const [name, input] of invalidPayloads) {
  test(`Rechaza petición: ${name}`, () => {
    assert.throws(
      () => validateAppointmentDateQuery(input),
      { code: 'invalid-argument' }
    );
  });
}

// ==================================================
// FECHAS INVÁLIDAS
// ==================================================

const invalidDates = [
  '',
  null,
  undefined,
  123,
  '2026-2-01',
  '2026-02-1',
  '01/12/2026',
  '2026-13-01',
  '2026-00-01',
  '2026-04-31',
  '2026-02-29',
  '2026-12-00',
  '2026-12-32',
  '0000-01-01',
  '10000-01-01',
  '2026-12-01T10:00:00Z',
  ' 2026-12-01',
  '2026-12-01 ',
];

for (const date of invalidDates) {
  test(`Rechaza fecha inicial: ${String(date)}`, () => {
    assert.throws(
      () => validateAppointmentDateQuery({
        fromDateISO: date,
        toDateISO: '2026-12-31',
      }),
      { code: 'invalid-argument' }
    );
  });

  test(`Rechaza fecha final: ${String(date)}`, () => {
    assert.throws(
      () => validateAppointmentDateQuery({
        fromDateISO: '2026-12-01',
        toDateISO: date,
      }),
      { code: 'invalid-argument' }
    );
  });
}

// ==================================================
// LÍMITES DEL INTERVALO
// ==================================================

test('Rechaza un intervalo de 43 días', () => {
  assert.throws(
    () => validateAppointmentDateQuery({
      fromDateISO: '2026-11-30',
      toDateISO: '2027-01-11',
    }),
    { code: 'invalid-argument' }
  );
});

test('Rechaza un intervalo de un año', () => {
  assert.throws(
    () => validateAppointmentDateQuery({
      fromDateISO: '2026-01-01',
      toDateISO: '2026-12-31',
    }),
    { code: 'invalid-argument' }
  );
});

test('Rechaza un intervalo invertido', () => {
  assert.throws(
    () => validateAppointmentDateQuery({
      fromDateISO: '2026-12-15',
      toDateISO: '2026-12-10',
    }),
    { code: 'invalid-argument' }
  );
});

test('El generador también valida el intervalo', () => {
  assert.throws(
    () => generateAppointmentQueryDates({
      fromDateISO: '2026-01-01',
      toDateISO: '2026-12-31',
    }),
    { code: 'invalid-argument' }
  );
});

// ==================================================
// GENERACIÓN DE FECHAS
// ==================================================

test('Genera correctamente un cambio de mes', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '2026-11-29',
      toDateISO: '2026-12-02',
    }),
    [
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]
  );
});

test('Genera correctamente un cambio de año', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '2026-12-30',
      toDateISO: '2027-01-02',
    }),
    [
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]
  );
});

test('Incluye el 29 de febrero en año bisiesto', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '2028-02-28',
      toDateISO: '2028-03-01',
    }),
    [
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ]
  );
});

test('Genera fechas durante el cambio de hora de marzo', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '2026-03-27',
      toDateISO: '2026-03-31',
    }),
    [
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
      '2026-03-31',
    ]
  );
});

test('Genera fechas durante el cambio de hora de octubre', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '2026-10-23',
      toDateISO: '2026-10-27',
    }),
    [
      '2026-10-23',
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
      '2026-10-27',
    ]
  );
});

test('Permite consultar el último día del año 9999', () => {
  assert.deepEqual(
    generateAppointmentQueryDates({
      fromDateISO: '9999-12-31',
      toDateISO: '9999-12-31',
    }),
    ['9999-12-31']
  );
});

test('No modifica los parámetros originales', () => {
  const input = Object.freeze({
    fromDateISO: '2026-12-01',
    toDateISO: '2026-12-07',
  });

  generateAppointmentQueryDates(input);

  assert.deepEqual(input, {
    fromDateISO: '2026-12-01',
    toDateISO: '2026-12-07',
  });
});
