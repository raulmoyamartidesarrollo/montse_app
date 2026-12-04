const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildClientSearchIndexData,
} = require("../lib/clients/clientSearchData.js");

const {
  CLIENT_SEARCH_VERSION,
} = require("../lib/clients/clientSearchNormalization.js");

const {
  writePreparedClient,
} = require("../lib/clients/clientCreation.js");

const {
  Timestamp,
} = require("firebase-admin/firestore");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const BASE_CLIENT = Object.freeze({
  name: "María",
  surname: "García López",
  phone: "+34 666 123 456",
  email: "paciente@example.com",
});

// ==================================================
// CONSTRUCTOR DEL INDICE
// ==================================================

test("Genera la version correcta del indice", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.equal(
    result.version,
    CLIENT_SEARCH_VERSION
  );
});

test("Genera el nombre completo normalizado", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.equal(
    result.fullName,
    "maria garcia lopez"
  );
});

test("Genera el telefono normalizado", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.equal(
    result.phone,
    "34666123456"
  );
});

test("Genera los tokens del paciente", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.deepEqual(
    result.tokens,
    ["maria", "garcia", "lopez"]
  );
});

test("Genera los prefijos de nombres y apellidos", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  for (const prefix of [
    "ma",
    "mar",
    "maria",
    "gar",
    "garcia",
    "lop",
    "lopez",
  ]) {
    assert.ok(
      result.prefixes.includes(prefix)
    );
  }
});

test("Genera prefijos telefonicos locales", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.ok(
    result.phonePrefixes.includes("666123456")
  );

  assert.ok(
    result.phonePrefixes.includes("666123")
  );
});

test("Genera prefijos telefonicos internacionales", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.ok(
    result.phonePrefixes.includes("34666123456")
  );

  assert.ok(
    result.phonePrefixes.includes("0034666123456")
  );
});

test("Admite pacientes registrados solo con nombre", () => {
  const result =
    buildClientSearchIndexData({
      name: "José",
      surname: "",
      phone: "",
    });

  assert.deepEqual(result, {
    version: CLIENT_SEARCH_VERSION,
    fullName: "jose",
    phone: "",
    tokens: ["jose"],
    prefixes: ["jo", "jos", "jose"],
    phonePrefixes: [],
  });
});

test("Admite pacientes sin telefono", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      phone: "",
    });

  assert.equal(result.phone, "");

  assert.deepEqual(
    result.phonePrefixes,
    []
  );

  assert.ok(
    result.prefixes.includes("maria")
  );
});

test("Admite pacientes sin apellidos", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      surname: "",
    });

  assert.equal(
    result.fullName,
    "maria"
  );

  assert.deepEqual(
    result.tokens,
    ["maria"]
  );
});

test("No incorpora el correo electronico", () => {
  const result =
    buildClientSearchIndexData(BASE_CLIENT);

  assert.equal(
    Object.hasOwn(result, "email"),
    false
  );

  assert.equal(
    JSON.stringify(result).includes(
      BASE_CLIENT.email
    ),
    false
  );
});

test("No incorpora informacion clinica ni identificadores", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      clinicalNotes: "informacion privada",
      userId: "private-user-id",
      linkingCode: "ABC1234",
    });

  assert.deepEqual(
    Object.keys(result).sort(),
    [
      "version",
      "fullName",
      "phone",
      "tokens",
      "prefixes",
      "phonePrefixes",
    ].sort()
  );
});

test("No modifica los datos originales", () => {
  buildClientSearchIndexData(BASE_CLIENT);

  assert.deepEqual(BASE_CLIENT, {
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
    email: "paciente@example.com",
  });
});

test("Genera resultados deterministas", () => {
  assert.deepEqual(
    buildClientSearchIndexData(BASE_CLIENT),
    buildClientSearchIndexData(BASE_CLIENT)
  );
});

// ==================================================
// RECALCULO DEL INDICE
// ==================================================

test("Recalcula el indice al modificar el nombre", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      name: "Carmen",
    });

  assert.equal(
    result.fullName,
    "carmen garcia lopez"
  );

  assert.ok(
    result.prefixes.includes("carmen")
  );

  assert.equal(
    result.prefixes.includes("maria"),
    false
  );
});

test("Recalcula el indice al modificar los apellidos", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      surname: "Martí Pérez",
    });

  assert.equal(
    result.fullName,
    "maria marti perez"
  );

  assert.ok(
    result.prefixes.includes("perez")
  );

  assert.equal(
    result.prefixes.includes("garcia"),
    false
  );
});

test("Recalcula el indice al modificar el telefono", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      phone: "777123456",
    });

  assert.equal(
    result.phone,
    "777123456"
  );

  assert.ok(
    result.phonePrefixes.includes("777123456")
  );

  assert.equal(
    result.phonePrefixes.includes("666123456"),
    false
  );
});

test("Elimina los prefijos al retirar el telefono", () => {
  const result =
    buildClientSearchIndexData({
      ...BASE_CLIENT,
      phone: "",
    });

  assert.equal(result.phone, "");

  assert.deepEqual(
    result.phonePrefixes,
    []
  );
});

test("Completa el indice de un paciente de alta rapida", () => {
  const initial =
    buildClientSearchIndexData({
      name: "José",
      surname: "",
      phone: "",
    });

  const updated =
    buildClientSearchIndexData({
      name: "José",
      surname: "Martí Pérez",
      phone: "666123456",
    });

  assert.equal(
    initial.fullName,
    "jose"
  );

  assert.equal(
    updated.fullName,
    "jose marti perez"
  );

  assert.ok(
    updated.prefixes.includes("marti")
  );

  assert.ok(
    updated.phonePrefixes.includes("666123456")
  );
});

// ==================================================
// INTEGRACION CON LA ESCRITURA DE PACIENTES
// ==================================================

function capturePatientCreation(input, isTest = false) {
  const writes = [];

  const transaction = {
    create(ref, data) {
      writes.push({
        ref,
        data,
      });
    },
  };

  const prepared = {
    clientRef: {
      id: "patient-test",
    },

    linkingCodeRef: {
      id: "hash-test",
    },

    input,

    linking: {
      code: "ABC1234",
      codeHash: "hash-test",
    },

    expiresAt: Timestamp.fromMillis(
      1800000000000
    ),

    isTest,

    createdBy: "owner-test",
  };

  const result =
    writePreparedClient(
      transaction,
      prepared
    );

  assert.equal(writes.length, 2);

  return {
    result,
    patient: writes[0].data,
    linkingCode: writes[1].data,
  };
}

test("La creacion convencional guarda el indice completo", () => {
  const { patient } =
    capturePatientCreation(BASE_CLIENT);

  assert.deepEqual(
    patient.search,
    buildClientSearchIndexData(BASE_CLIENT)
  );
});

test("La creacion rapida guarda el indice sin apellidos ni telefono", () => {
  const input = {
    name: "José",
    surname: "",
    phone: "",
    email: "",
  };

  const { patient } =
    capturePatientCreation(input);

  assert.deepEqual(
    patient.search,
    buildClientSearchIndexData(input)
  );

  assert.equal(
    patient.search.fullName,
    "jose"
  );

  assert.deepEqual(
    patient.search.phonePrefixes,
    []
  );
});

test("La creacion conserva los datos personales originales", () => {
  const { patient } =
    capturePatientCreation(BASE_CLIENT);

  assert.equal(
    patient.name,
    BASE_CLIENT.name
  );

  assert.equal(
    patient.surname,
    BASE_CLIENT.surname
  );

  assert.equal(
    patient.phone,
    BASE_CLIENT.phone
  );

  assert.equal(
    patient.email,
    BASE_CLIENT.email
  );
});

test("Los pacientes de prueba tambien reciben su indice", () => {
  const { patient } =
    capturePatientCreation(
      BASE_CLIENT,
      true
    );

  assert.equal(patient.isTest, true);

  assert.deepEqual(
    patient.search,
    buildClientSearchIndexData(BASE_CLIENT)
  );
});

test("El codigo de vinculacion no contiene datos de busqueda", () => {
  const { linkingCode } =
    capturePatientCreation(BASE_CLIENT);

  assert.equal(
    Object.hasOwn(linkingCode, "search"),
    false
  );

  assert.equal(
    linkingCode.clientId,
    "patient-test"
  );
});

test("El indice no altera el contrato de respuesta", () => {
  const { result } =
    capturePatientCreation(BASE_CLIENT);

  assert.deepEqual(result, {
    success: true,
    clientId: "patient-test",
    linkingCode: "ABC1234",
  });
});

test("El indice no contiene el codigo de vinculacion", () => {
  const { patient } =
    capturePatientCreation(BASE_CLIENT);

  assert.equal(
    JSON.stringify(patient.search).includes(
      "ABC1234"
    ),
    false
  );

  assert.equal(
    JSON.stringify(patient.search).includes(
      "hash-test"
    ),
    false
  );
});
