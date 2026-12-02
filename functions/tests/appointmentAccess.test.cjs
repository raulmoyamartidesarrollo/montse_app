const test = require("node:test");
const assert = require("node:assert/strict");

const {
  resolveAppointmentManagementRole,
  resolveAppointmentAccessLevel,
  assertFullAppointmentAccess,
} = require("../lib/appointments/appointmentAccess.js");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const CENTER_ID = "montse-main";
const OWNER_UID = "owner-001";
const DEVELOPER_UID = "developer-001";

function createCenter(overrides = {}) {
  return {
    ownerActivated: true,
    ownerUid: OWNER_UID,
    ...overrides,
  };
}

function createUser(roles = ["owner"], overrides = {}) {
  return {
    centerId: CENTER_ID,
    roles,
    ...overrides,
  };
}

function createClient(overrides = {}) {
  return {
    isTest: false,
    deleted: false,
    status: "active",
    ...overrides,
  };
}

function assertErrorCode(callback, code) {
  assert.throws(
    callback,
    (error) => error.code === code
  );
}

// ==================================================
// PERMISOS OWNER
// ==================================================

test("Owner activado y vinculado tiene acceso", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner"]),
      createCenter()
    ),
    "owner"
  );
});

test("Owner sin activar no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner"]),
      createCenter({ ownerActivated: false })
    ),
    "permission-denied"
  );
});

test("Owner no vinculado no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      "other-owner",
      CENTER_ID,
      createUser(["owner"]),
      createCenter()
    ),
    "permission-denied"
  );
});

test("Owner sin UID vinculado no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner"]),
      createCenter({ ownerUid: null })
    ),
    "permission-denied"
  );
});

test("Owner de otro centro no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner"], {
        centerId: "other-center",
      }),
      createCenter()
    ),
    "permission-denied"
  );
});

const invalidActivationValues = [
  undefined,
  null,
  "true",
  1,
  {},
  [],
];

invalidActivationValues.forEach((value, index) => {
  test(`Activación owner inválida ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        OWNER_UID,
        CENTER_ID,
        createUser(["owner"]),
        createCenter({
          ownerActivated: value,
        })
      ),
      "permission-denied"
    );
  });
});

// ==================================================
// PERMISOS DEVELOPER
// ==================================================

test("Developer autorizado tiene acceso al centro", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["developer"]),
      createCenter()
    ),
    "developer"
  );
});

test("Developer puede acceder antes de activar owner", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["developer"]),
      createCenter({
        ownerActivated: false,
        ownerUid: null,
      })
    ),
    "developer"
  );
});

test("Developer no necesita ser el owner vinculado", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["developer"]),
      createCenter({
        ownerUid: "another-owner",
      })
    ),
    "developer"
  );
});

test("Developer de otro centro no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["developer"], {
        centerId: "other-center",
      }),
      createCenter()
    ),
    "permission-denied"
  );
});

// ==================================================
// ROLES MÚLTIPLES
// ==================================================

test("Owner válido tiene prioridad sobre developer", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner", "developer"]),
      createCenter()
    ),
    "owner"
  );
});

test("El orden de los roles no altera la prioridad", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["developer", "owner"]),
      createCenter()
    ),
    "owner"
  );
});

test("Owner no activado conserva únicamente rol developer", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner", "developer"]),
      createCenter({
        ownerActivated: false,
      })
    ),
    "developer"
  );
});

test("Owner no vinculado conserva únicamente rol developer", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["owner", "developer"]),
      createCenter()
    ),
    "developer"
  );
});

test("Roles múltiples no permiten acceder a otro centro", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner", "developer"], {
        centerId: "other-center",
      }),
      createCenter()
    ),
    "permission-denied"
  );
});

test("Roles duplicados no alteran los permisos", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["developer", "developer"]),
      createCenter()
    ),
    "developer"
  );
});

test("Roles adicionales no invalidan un developer autorizado", () => {
  assert.equal(
    resolveAppointmentManagementRole(
      DEVELOPER_UID,
      CENTER_ID,
      createUser(["patient", "developer"]),
      createCenter()
    ),
    "developer"
  );
});

// ==================================================
// USUARIOS NO AUTORIZADOS
// ==================================================

const unauthorizedRoles = [
  [],
  ["patient"],
  ["client"],
  ["worker"],
  ["admin"],
  ["business"],
  ["OWNER"],
  ["DEVELOPER"],
  ["developer "],
  [" owner"],
  [null, 123, {}],
  "owner",
  "developer",
  null,
  undefined,
  {},
  true,
];

unauthorizedRoles.forEach((roles, index) => {
  test(`Roles no autorizados ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        OWNER_UID,
        CENTER_ID,
        createUser([], { roles }),
        createCenter()
      ),
      "permission-denied"
    );
  });
});

test("Ser ownerUid sin rol owner no concede acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["patient"]),
      createCenter()
    ),
    "permission-denied"
  );
});

test("Usuario sin centerId no tiene acceso", () => {
  assertErrorCode(
    () => resolveAppointmentManagementRole(
      OWNER_UID,
      CENTER_ID,
      createUser(["owner"], {
        centerId: undefined,
      }),
      createCenter()
    ),
    "permission-denied"
  );
});

// ==================================================
// IDENTIFICADORES Y DOCUMENTOS INVÁLIDOS
// ==================================================

const invalidIdentifiers = [
  "",
  " ",
  null,
  undefined,
  123,
  {},
  [],
];

invalidIdentifiers.forEach((value, index) => {
  test(`UID inválido ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        value,
        CENTER_ID,
        createUser(["owner"]),
        createCenter()
      ),
      "permission-denied"
    );
  });

  test(`Center ID inválido ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        OWNER_UID,
        value,
        createUser(["owner"]),
        createCenter()
      ),
      "permission-denied"
    );
  });
});

const invalidDocuments = [
  undefined,
  null,
  [],
  "document",
  123,
  true,
];

invalidDocuments.forEach((value, index) => {
  test(`Documento usuario inválido ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        OWNER_UID,
        CENTER_ID,
        value,
        createCenter()
      ),
      "failed-precondition"
    );
  });

  test(`Documento centro inválido ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentManagementRole(
        OWNER_UID,
        CENTER_ID,
        createUser(["owner"]),
        value
      ),
      "failed-precondition"
    );
  });
});

// ==================================================
// VISIBILIDAD SEGÚN TIPO DE PACIENTE
// ==================================================

for (const status of ["active", "inactive"]) {
  test(`Owner accede a paciente real ${status}`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        "owner",
        true,
        createClient({
          isTest: false,
          status,
        })
      ),
      "full"
    );
  });

  test(`Owner accede a paciente de prueba ${status}`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        "owner",
        true,
        createClient({
          isTest: true,
          status,
        })
      ),
      "full"
    );
  });

  test(`Developer no accede a paciente real ${status}`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        "developer",
        true,
        createClient({
          isTest: false,
          status,
        })
      ),
      "restricted"
    );
  });

  test(`Developer accede a paciente de prueba ${status}`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        "developer",
        true,
        createClient({
          isTest: true,
          status,
        })
      ),
      "full"
    );
  });
}

// ==================================================
// PACIENTES INEXISTENTES
// ==================================================

for (const role of ["owner", "developer"]) {
  test(`${role}: paciente inexistente restringido`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        role,
        false,
        undefined
      ),
      "restricted"
    );
  });

  test(`${role}: datos presentes sin existencia confirmada`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        role,
        false,
        createClient({ isTest: true })
      ),
      "restricted"
    );
  });

  invalidDocuments.forEach((value, index) => {
    test(`${role}: documento paciente inválido ${index + 1}`, () => {
      assert.equal(
        resolveAppointmentAccessLevel(
          role,
          true,
          value
        ),
        "restricted"
      );
    });
  });
}

// ==================================================
// VALIDACIÓN ESTRICTA DE EXISTENCIA
// ==================================================

const invalidExistenceValues = [
  undefined,
  null,
  1,
  "true",
  {},
  [],
];

for (const role of ["owner", "developer"]) {
  invalidExistenceValues.forEach((value, index) => {
    test(`${role}: existencia inválida ${index + 1}`, () => {
      assert.equal(
        resolveAppointmentAccessLevel(
          role,
          value,
          createClient({ isTest: true })
        ),
        "restricted"
      );
    });
  });
}

// ==================================================
// PACIENTES ELIMINADOS
// ==================================================

for (const role of ["owner", "developer"]) {
  for (const isTest of [true, false]) {
    test(`${role}: paciente eliminado isTest=${isTest}`, () => {
      assert.equal(
        resolveAppointmentAccessLevel(
          role,
          true,
          createClient({
            deleted: true,
            isTest,
          })
        ),
        "restricted"
      );
    });
  }
}

// ==================================================
// VALIDACIÓN ESTRICTA DE DELETED
// ==================================================

const invalidDeletedValues = [
  null,
  "false",
  "true",
  0,
  1,
  {},
  [],
];

for (const role of ["owner", "developer"]) {
  invalidDeletedValues.forEach((value, index) => {
    test(`${role}: deleted inválido ${index + 1}`, () => {
      assert.equal(
        resolveAppointmentAccessLevel(
          role,
          true,
          createClient({
            deleted: value,
            isTest: true,
          })
        ),
        "restricted"
      );
    });
  });
}

// ==================================================
// COMPATIBILIDAD CON DOCUMENTOS ANTIGUOS
// ==================================================

test("Owner puede acceder sin campo deleted", () => {
  assert.equal(
    resolveAppointmentAccessLevel(
      "owner",
      true,
      { isTest: false }
    ),
    "full"
  );
});

test("Developer accede a paciente de prueba sin deleted", () => {
  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      { isTest: true }
    ),
    "full"
  );
});

test("Developer no accede a paciente real sin deleted", () => {
  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      { isTest: false }
    ),
    "restricted"
  );
});

test("Owner conserva acceso si falta isTest", () => {
  assert.equal(
    resolveAppointmentAccessLevel(
      "owner",
      true,
      { deleted: false }
    ),
    "full"
  );
});

test("Developer no accede si falta isTest", () => {
  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      { deleted: false }
    ),
    "restricted"
  );
});

// ==================================================
// VALIDACIÓN ESTRICTA DE ISTEST
// ==================================================

const nonTestValues = [
  false,
  undefined,
  null,
  "true",
  "false",
  1,
  0,
  {},
  [],
];

nonTestValues.forEach((value, index) => {
  test(`Developer: isTest no autorizado ${index + 1}`, () => {
    assert.equal(
      resolveAppointmentAccessLevel(
        "developer",
        true,
        createClient({
          isTest: value,
        })
      ),
      "restricted"
    );
  });
});

// ==================================================
// CAMBIOS EN LOS PERMISOS DEL PACIENTE
// ==================================================

test("Developer pierde acceso al convertir paciente en real", () => {
  const client = createClient({
    isTest: true,
  });

  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      client
    ),
    "full"
  );

  client.isTest = false;

  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      client
    ),
    "restricted"
  );
});

test("Developer pierde acceso al eliminar paciente de prueba", () => {
  const client = createClient({
    isTest: true,
  });

  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      client
    ),
    "full"
  );

  client.deleted = true;

  assert.equal(
    resolveAppointmentAccessLevel(
      "developer",
      true,
      client
    ),
    "restricted"
  );
});

test("Owner pierde acceso completo al eliminar paciente", () => {
  const client = createClient();

  assert.equal(
    resolveAppointmentAccessLevel(
      "owner",
      true,
      client
    ),
    "full"
  );

  client.deleted = true;

  assert.equal(
    resolveAppointmentAccessLevel(
      "owner",
      true,
      client
    ),
    "restricted"
  );
});

// ==================================================
// ROLES INVÁLIDOS EN CONSULTA DE CITAS
// ==================================================

const invalidAccessRoles = [
  "patient",
  "client",
  "admin",
  "worker",
  "business",
  "OWNER",
  "DEVELOPER",
  "",
  null,
  undefined,
  {},
  [],
  123,
];

invalidAccessRoles.forEach((role, index) => {
  test(`Rol de acceso inválido ${index + 1}`, () => {
    assertErrorCode(
      () => resolveAppointmentAccessLevel(
        role,
        true,
        createClient({
          isTest: true,
        })
      ),
      "permission-denied"
    );
  });

  test(`Acceso completo con rol inválido ${index + 1}`, () => {
    assertErrorCode(
      () => assertFullAppointmentAccess(
        role,
        true,
        createClient({
          isTest: true,
        })
      ),
      "permission-denied"
    );
  });
});

// ==================================================
// ASSERT FULL APPOINTMENT ACCESS
// ==================================================

test("Owner puede acceder completamente a paciente real", () => {
  assert.doesNotThrow(
    () => assertFullAppointmentAccess(
      "owner",
      true,
      createClient()
    )
  );
});

test("Owner puede acceder completamente a paciente de prueba", () => {
  assert.doesNotThrow(
    () => assertFullAppointmentAccess(
      "owner",
      true,
      createClient({
        isTest: true,
      })
    )
  );
});

test("Developer puede acceder completamente a paciente de prueba", () => {
  assert.doesNotThrow(
    () => assertFullAppointmentAccess(
      "developer",
      true,
      createClient({
        isTest: true,
      })
    )
  );
});

test("Developer no puede acceder completamente a paciente real", () => {
  assertErrorCode(
    () => assertFullAppointmentAccess(
      "developer",
      true,
      createClient()
    ),
    "permission-denied"
  );
});

for (const role of ["owner", "developer"]) {
  test(`${role}: acceso completo a paciente eliminado denegado`, () => {
    assertErrorCode(
      () => assertFullAppointmentAccess(
        role,
        true,
        createClient({
          isTest: true,
          deleted: true,
        })
      ),
      "permission-denied"
    );
  });

  test(`${role}: acceso completo a paciente inexistente denegado`, () => {
    assertErrorCode(
      () => assertFullAppointmentAccess(
        role,
        false,
        undefined
      ),
      "permission-denied"
    );
  });

  test(`${role}: acceso completo con documento inválido denegado`, () => {
    assertErrorCode(
      () => assertFullAppointmentAccess(
        role,
        true,
        null
      ),
      "permission-denied"
    );
  });

  test(`${role}: acceso completo con deleted inconsistente denegado`, () => {
    assertErrorCode(
      () => assertFullAppointmentAccess(
        role,
        true,
        createClient({
          isTest: true,
          deleted: "false",
        })
      ),
      "permission-denied"
    );
  });

  test(`${role}: acceso histórico a paciente inactivo autorizado`, () => {
    assert.doesNotThrow(
      () => assertFullAppointmentAccess(
        role,
        true,
        createClient({
          isTest: true,
          status: "inactive",
        })
      )
    );
  });
}
