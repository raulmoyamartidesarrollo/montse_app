const test = require("node:test");
const assert = require("node:assert/strict");

const { Timestamp } = require("firebase-admin/firestore");

const {
  validateAppointmentDocumentId,
  validateNullableAppointmentId,
  serializeAppointmentTimestamp,
  serializeFullCenterAppointment,
  serializeRestrictedCenterAppointment,
} = require("../lib/appointments/appointmentDetailsSerializer.js");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const CREATED_AT = "2026-12-01T09:00:00.000Z";
const UPDATED_AT = "2026-12-01T10:00:00.000Z";

const CREATED_TIMESTAMP =
  Timestamp.fromDate(new Date(CREATED_AT));

const UPDATED_TIMESTAMP =
  Timestamp.fromDate(new Date(UPDATED_AT));

function createAppointment(overrides = {}) {
  return {
    clientId: "patient-001",
    patientName: "Paciente de prueba",

    serviceId: "service-001",
    serviceName: "Fisioterapia",

    priceCents: 5000,
    currency: "EUR",

    dateISO: "2026-12-10",
    startTime: "09:00",
    endTime: "10:00",

    durationMinutes: 60,
    timezone: "Europe/Madrid",

    status: "confirmed",
    source: "admin",

    notes: "Observaciones de prueba",

    recurrenceId: null,

    clinicalEpisodeId: null,
    clinicalSessionId: null,

    deleted: false,
    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: CREATED_TIMESTAMP,
    createdBy: "owner-001",

    updatedAt: UPDATED_TIMESTAMP,
    updatedBy: "owner-001",

    ...overrides,
  };
}

function createDocument(
  overrides = {},
  options = {}
) {
  const data = createAppointment(overrides);

  return {
    id: options.id ?? "appointment-001",
    exists: options.exists ?? true,

    data() {
      return options.exists === false
        ? undefined
        : data;
    },
  };
}

function assertErrorCode(callback, code) {
  assert.throws(
    callback,
    (error) => error.code === code
  );
}

// ==================================================
// IDENTIFICADORES
// ==================================================

for (const value of [
  "a",
  "appointment-001",
  "ABC_123",
  "a".repeat(128),
]) {
  test(`ID válido: ${value}`, () => {
    assert.equal(
      validateAppointmentDocumentId(value),
      value
    );
  });
}

const invalidIds = [
  "",
  " ",
  "patient/001",
  "../patient",
  "patient.001",
  "paciente á",
  " patient",
  "patient ",
  "__reserved__",
  "a".repeat(129),
  null,
  undefined,
  123,
  {},
  [],
];

invalidIds.forEach((value, index) => {
  test(`ID inválido ${index + 1}`, () => {
    assertErrorCode(
      () => validateAppointmentDocumentId(value),
      "invalid-argument"
    );
  });
});

test("Referencia opcional nula", () => {
  assert.equal(
    validateNullableAppointmentId(null),
    null
  );
});

test("Referencia opcional válida", () => {
  assert.equal(
    validateNullableAppointmentId("series-001"),
    "series-001"
  );
});

test("Referencia opcional undefined rechazada", () => {
  assertErrorCode(
    () => validateNullableAppointmentId(undefined),
    "invalid-argument"
  );
});

// ==================================================
// TIMESTAMPS
// ==================================================

test("Timestamp convertido a ISO", () => {
  assert.equal(
    serializeAppointmentTimestamp(CREATED_TIMESTAMP),
    CREATED_AT
  );
});

test("Timestamp nulo permitido", () => {
  assert.equal(
    serializeAppointmentTimestamp(null),
    null
  );
});

[
  undefined,
  CREATED_AT,
  new Date(CREATED_AT),
  123,
  {},
  [],
].forEach((value, index) => {
  test(`Timestamp inválido ${index + 1}`, () => {
    assertErrorCode(
      () => serializeAppointmentTimestamp(value),
      "failed-precondition"
    );
  });
});

// ==================================================
// SERIALIZACIÓN COMPLETA
// ==================================================

test("Serializa una cita completa correctamente", () => {
  const result = serializeFullCenterAppointment(
    createDocument()
  );

  assert.deepEqual(result, {
    visibility: "full",

    id: "appointment-001",

    clientId: "patient-001",
    patientName: "Paciente de prueba",

    serviceId: "service-001",
    serviceName: "Fisioterapia",

    priceCents: 5000,
    currency: "EUR",

    dateISO: "2026-12-10",
    startTime: "09:00",
    endTime: "10:00",

    durationMinutes: 60,
    timezone: "Europe/Madrid",

    status: "confirmed",
    source: "admin",

    notes: "Observaciones de prueba",

    recurrenceId: null,

    clinicalEpisodeId: null,
    clinicalSessionId: null,

    sessionPackageUsage: null,

    deleted: false,
    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: CREATED_AT,
    createdBy: "owner-001",

    updatedAt: UPDATED_AT,
    updatedBy: "owner-001",

    version:
      String(UPDATED_TIMESTAMP.seconds) +
      ":" +
      String(UPDATED_TIMESTAMP.nanoseconds).padStart(9, "0"),
  });
});

test("No devuelve campos adicionales del documento", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      privateField: "Información privada",
      internalToken: "token-interno",
      patientPhone: "600000000",
      clinicalHistory: {
        diagnosis: "Dato clínico",
      },
    })
  );

  assert.equal(
    Object.hasOwn(result, "privateField"),
    false
  );

  assert.equal(
    Object.hasOwn(result, "internalToken"),
    false
  );

  assert.equal(
    Object.hasOwn(result, "patientPhone"),
    false
  );

  assert.equal(
    Object.hasOwn(result, "clinicalHistory"),
    false
  );
});

test("Normaliza espacios de nombres y observaciones", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      patientName: "  Paciente de prueba  ",
      serviceName: "  Fisioterapia  ",
      notes: "  Observaciones  ",
    })
  );

  assert.equal(result.patientName, "Paciente de prueba");
  assert.equal(result.serviceName, "Fisioterapia");
  assert.equal(result.notes, "Observaciones");
});

test("Permite observaciones vacías", () => {
  const result = serializeFullCenterAppointment(
    createDocument({ notes: "" })
  );

  assert.equal(result.notes, "");
});

test("Permite observaciones de 1000 caracteres", () => {
  const notes = "a".repeat(1000);

  const result = serializeFullCenterAppointment(
    createDocument({ notes })
  );

  assert.equal(result.notes, notes);
});

test("Permite nombres de 300 caracteres", () => {
  const name = "a".repeat(300);

  const result = serializeFullCenterAppointment(
    createDocument({
      patientName: name,
      serviceName: name,
    })
  );

  assert.equal(result.patientName, name);
  assert.equal(result.serviceName, name);
});

for (const priceCents of [0, 1, 5000, 1000000]) {
  test(`Precio válido: ${priceCents}`, () => {
    const result = serializeFullCenterAppointment(
      createDocument({ priceCents })
    );

    assert.equal(result.priceCents, priceCents);
  });
}

for (const source of ["admin", "patient"]) {
  test(`Origen válido: ${source}`, () => {
    const result = serializeFullCenterAppointment(
      createDocument({ source })
    );

    assert.equal(result.source, source);
  });
}

// ==================================================
// ESTADOS
// ==================================================

const statuses = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
];

for (const status of statuses) {
  test(`Serializa estado ${status}`, () => {
    const overrides = { status };

    if (status === "cancelled") {
      overrides.cancelledAt = UPDATED_TIMESTAMP;
      overrides.cancelledBy = "owner-001";
    }

    const result = serializeFullCenterAppointment(
      createDocument(overrides)
    );

    assert.equal(result.status, status);
  });
}

test("Serializa auditoría de cancelación", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      status: "cancelled",
      cancelledAt: UPDATED_TIMESTAMP,
      cancelledBy: "owner-001",
    })
  );

  assert.equal(result.cancelledAt, UPDATED_AT);
  assert.equal(result.cancelledBy, "owner-001");
});

test("Serializa auditoría de eliminación", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      deleted: true,
      deletedAt: UPDATED_TIMESTAMP,
      deletedBy: "owner-001",
    })
  );

  assert.equal(result.deleted, true);
  assert.equal(result.deletedAt, UPDATED_AT);
  assert.equal(result.deletedBy, "owner-001");
});

// ==================================================
// REFERENCIAS
// ==================================================

test("Serializa referencia de recurrencia", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      recurrenceId: "series-001",
    })
  );

  assert.equal(result.recurrenceId, "series-001");
});

test("Permite episodio clínico sin sesión", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      clinicalEpisodeId: "episode-001",
    })
  );

  assert.equal(result.clinicalEpisodeId, "episode-001");
  assert.equal(result.clinicalSessionId, null);
});

test("Serializa referencias clínicas completas", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      clinicalEpisodeId: "episode-001",
      clinicalSessionId: "session-001",
    })
  );

  assert.equal(result.clinicalEpisodeId, "episode-001");
  assert.equal(result.clinicalSessionId, "session-001");
});

test("Permite auditoría con fechas iguales", () => {
  const result = serializeFullCenterAppointment(
    createDocument({
      updatedAt: CREATED_TIMESTAMP,
    })
  );

  assert.equal(result.createdAt, result.updatedAt);
});

test("Permite UID de auditoría de 128 caracteres", () => {
  const uid = "a".repeat(128);

  const result = serializeFullCenterAppointment(
    createDocument({
      createdBy: uid,
      updatedBy: uid,
    })
  );

  assert.equal(result.createdBy, uid);
  assert.equal(result.updatedBy, uid);
});

// ==================================================
// DOCUMENTOS INVÁLIDOS
// ==================================================

const invalidFields = [
  ["clientId", ""],
  ["clientId", "patient/001"],
  ["serviceId", null],

  ["patientName", ""],
  ["patientName", "   "],
  ["patientName", 123],
  ["patientName", "a".repeat(301)],

  ["serviceName", ""],
  ["serviceName", null],
  ["serviceName", "a".repeat(301)],

  ["priceCents", -1],
  ["priceCents", 1000001],
  ["priceCents", 1.5],
  ["priceCents", NaN],
  ["priceCents", Infinity],
  ["priceCents", "5000"],
  ["priceCents", null],

  ["currency", "USD"],
  ["currency", undefined],

  ["durationMinutes", 30],
  ["durationMinutes", 90],
  ["durationMinutes", "60"],

  ["timezone", "UTC"],
  ["timezone", null],

  ["source", "developer"],
  ["source", undefined],

  ["notes", null],
  ["notes", 123],
  ["notes", "a".repeat(1001)],

  ["recurrenceId", undefined],
  ["recurrenceId", "series/001"],

  ["clinicalEpisodeId", undefined],
  ["clinicalEpisodeId", ""],
  ["clinicalSessionId", undefined],
  ["clinicalSessionId", "session/001"],

  ["status", "unknown"],
  ["status", null],

  ["dateISO", "2026-02-30"],
  ["dateISO", "10/12/2026"],

  ["startTime", "25:00"],
  ["endTime", "09:30"],
  ["endTime", "09:00"],

  ["deleted", "false"],
  ["deleted", undefined],

  ["createdAt", null],
  ["createdAt", CREATED_AT],
  ["createdAt", undefined],

  ["updatedAt", null],
  ["updatedAt", UPDATED_AT],
  ["updatedAt", undefined],

  ["createdBy", ""],
  ["createdBy", " owner-001"],
  ["createdBy", "a".repeat(129)],
  ["createdBy", null],

  ["updatedBy", ""],
  ["updatedBy", "owner-001 "],
  ["updatedBy", undefined],

  ["deletedAt", UPDATED_TIMESTAMP],
  ["deletedAt", undefined],
  ["deletedBy", "owner-001"],
  ["deletedBy", undefined],

  ["cancelledAt", UPDATED_TIMESTAMP],
  ["cancelledAt", undefined],
  ["cancelledBy", "owner-001"],
  ["cancelledBy", undefined],
];

invalidFields.forEach(([field, value], index) => {
  test(`Campo inválido ${index + 1}: ${field}`, () => {
    assertErrorCode(
      () => serializeFullCenterAppointment(
        createDocument({
          [field]: value,
        })
      ),
      "failed-precondition"
    );
  });
});

test("Rechaza documento inexistente", () => {
  assertErrorCode(
    () => serializeFullCenterAppointment(
      createDocument({}, { exists: false })
    ),
    "failed-precondition"
  );
});

test("Rechaza identificador de cita inválido", () => {
  assertErrorCode(
    () => serializeFullCenterAppointment(
      createDocument({}, { id: "invalid/id" })
    ),
    "failed-precondition"
  );
});

test("Rechaza sesión sin episodio clínico", () => {
  assertErrorCode(
    () => serializeFullCenterAppointment(
      createDocument({
        clinicalEpisodeId: null,
        clinicalSessionId: "session-001",
      })
    ),
    "failed-precondition"
  );
});

test("Rechaza modificación anterior a la creación", () => {
  assertErrorCode(
    () => serializeFullCenterAppointment(
      createDocument({
        createdAt: UPDATED_TIMESTAMP,
        updatedAt: CREATED_TIMESTAMP,
      })
    ),
    "failed-precondition"
  );
});

const invalidAudits = [
  {
    deleted: true,
  },
  {
    deleted: true,
    deletedAt: UPDATED_TIMESTAMP,
  },
  {
    deleted: true,
    deletedBy: "owner-001",
  },
  {
    status: "cancelled",
  },
  {
    status: "cancelled",
    cancelledAt: UPDATED_TIMESTAMP,
  },
  {
    status: "cancelled",
    cancelledBy: "owner-001",
  },
];

invalidAudits.forEach((overrides, index) => {
  test(`Auditoría inconsistente ${index + 1}`, () => {
    assertErrorCode(
      () => serializeFullCenterAppointment(
        createDocument(overrides)
      ),
      "failed-precondition"
    );
  });
});

// ==================================================
// SERIALIZACIÓN RESTRINGIDA
// ==================================================

const expectedRestrictedAppointment = {
  visibility: "restricted",
  dateISO: "2026-12-10",
  startTime: "09:00",
  endTime: "10:00",
  durationMinutes: 60,
};

test("Serializa exclusivamente el bloque de ocupación", () => {
  const result = serializeRestrictedCenterAppointment(
    createDocument()
  );

  assert.deepEqual(
    result,
    expectedRestrictedAppointment
  );
});

for (const status of statuses) {
  test(`Visibilidad restringida para estado ${status}`, () => {
    const result = serializeRestrictedCenterAppointment(
      createDocument({ status })
    );

    if (status === "cancelled") {
      assert.equal(result, null);
    } else {
      assert.deepEqual(
        result,
        expectedRestrictedAppointment
      );
    }
  });
}

for (const status of statuses) {
  test(`Cita eliminada no visible: ${status}`, () => {
    const result = serializeRestrictedCenterAppointment(
      createDocument({
        status,
        deleted: true,
      })
    );

    assert.equal(result, null);
  });
}

test("No devuelve información privada en citas restringidas", () => {
  const result = serializeRestrictedCenterAppointment(
    createDocument({
      patientName: "PACIENTE_PRIVADO",
      clientId: "CLIENTE_PRIVADO",
      serviceName: "SERVICIO_PRIVADO",
      notes: "NOTAS_PRIVADAS",
      recurrenceId: "SERIE_PRIVADA",
      clinicalEpisodeId: "EPISODIO_PRIVADO",
      clinicalSessionId: "SESION_PRIVADA",
      internalField: "CAMPO_PRIVADO",
    })
  );

  assert.deepEqual(
    result,
    expectedRestrictedAppointment
  );

  assert.equal(
    JSON.stringify(result).includes("PRIVADO"),
    false
  );

  assert.equal(
    JSON.stringify(result).includes("PRIVADA"),
    false
  );
});

test("Los datos privados inválidos no ocultan la ocupación", () => {
  const result = serializeRestrictedCenterAppointment(
    createDocument({
      clientId: null,
      patientName: null,
      serviceId: null,
      serviceName: null,
      priceCents: -1,
      notes: null,
      createdAt: null,
      updatedAt: null,
      clinicalEpisodeId: null,
      clinicalSessionId: "invalid/id",
    })
  );

  assert.deepEqual(
    result,
    expectedRestrictedAppointment
  );
});

const invalidOccupancyFields = [
  ["dateISO", "2026-02-30"],
  ["startTime", "25:00"],
  ["endTime", "09:30"],
  ["status", "unknown"],
  ["deleted", null],
];

invalidOccupancyFields.forEach(([field, value]) => {
  test(`Ocupación restringida inválida: ${field}`, () => {
    assertErrorCode(
      () => serializeRestrictedCenterAppointment(
        createDocument({
          [field]: value,
        })
      ),
      "failed-precondition"
    );
  });
});

test("Rechaza documento restringido inexistente", () => {
  assertErrorCode(
    () => serializeRestrictedCenterAppointment(
      createDocument({}, { exists: false })
    ),
    "failed-precondition"
  );
});


// ==================================================
// SERIALIZACION DEL CONSUMO DE BONOS
// ==================================================

const validPackageUsage = {
  packageId: "package-001",
  movementId: "movement-001",
  consumedAt: UPDATED_TIMESTAMP,
  consumedBy: "owner-001",
};

test("Cita antigua devuelve consumo nulo", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument()
    );

  assert.equal(
    result.sessionPackageUsage,
    null
  );
});

test("Cita con consumo nulo mantiene compatibilidad", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument({
        sessionPackageUsage: null,
      })
    );

  assert.equal(
    result.sessionPackageUsage,
    null
  );
});

test("Serializa consumo de una cita finalizada", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument({
        status: "completed",
        sessionPackageUsage: validPackageUsage,
      })
    );

  assert.deepEqual(
    result.sessionPackageUsage,
    {
      packageId: "package-001",
      movementId: "movement-001",
      consumedAt: UPDATED_AT,
      consumedBy: "owner-001",
      refund: null,
    }
  );
});

test("Serializa consumo de una cita cancelada", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument({
        status: "cancelled",
        cancelledAt: UPDATED_TIMESTAMP,
        cancelledBy: "owner-001",
        sessionPackageUsage: validPackageUsage,
      })
    );

  assert.equal(
    result.sessionPackageUsage.packageId,
    "package-001"
  );
});

test("Serializa consumo de un paciente no presentado", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument({
        status: "no_show",
        sessionPackageUsage: validPackageUsage,
      })
    );

  assert.equal(
    result.sessionPackageUsage.movementId,
    "movement-001"
  );
});

for (const status of [
  "pending",
  "confirmed",
  "in_progress",
]) {

  test(`Rechaza consumo almacenado en estado ${status}`, () => {

    assertErrorCode(
      () => serializeFullCenterAppointment(
        createDocument({
          status,
          sessionPackageUsage: validPackageUsage,
        })
      ),
      "failed-precondition"
    );
  });
}

[
  true,
  123,
  [],
  {},
  {
    ...validPackageUsage,
    packageId: "",
  },
  {
    ...validPackageUsage,
    movementId: null,
  },
  {
    ...validPackageUsage,
    consumedAt: null,
  },
  {
    ...validPackageUsage,
    consumedAt: UPDATED_AT,
  },
  {
    ...validPackageUsage,
    consumedBy: "",
  },
].forEach((value, index) => {

  test(`Rechaza consumo almacenado inválido ${index + 1}`, () => {

    assertErrorCode(
      () => serializeFullCenterAppointment(
        createDocument({
          status: "completed",
          sessionPackageUsage: value,
        })
      ),
      "failed-precondition"
    );
  });
});

test("No expone campos privados adicionales del consumo", () => {

  const result =
    serializeFullCenterAppointment(
      createDocument({
        status: "completed",
        sessionPackageUsage: {
          ...validPackageUsage,
          privateToken: "private-token",
        },
      })
    );

  assert.equal(
    Object.hasOwn(
      result.sessionPackageUsage,
      "privateToken"
    ),
    false
  );
});

test("La cita restringida no expone datos del bono", () => {

  const result =
    serializeRestrictedCenterAppointment(
      createDocument({
        status: "completed",
        sessionPackageUsage: validPackageUsage,
      })
    );

  assert.ok(result);

  assert.equal(
    Object.hasOwn(
      result,
      "sessionPackageUsage"
    ),
    false
  );
});
