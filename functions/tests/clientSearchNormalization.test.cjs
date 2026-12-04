const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CLIENT_SEARCH_VERSION,
  normalizeClientSearchText,
  normalizeClientSearchPhone,
  getClientSearchTokens,
  buildClientSearchData,
} = require("../lib/clients/clientSearchNormalization.js");

// ==================================================
// NORMALIZACION DE NOMBRES Y APELLIDOS
// ==================================================

const textCases = [
  ["María", "maria"],
  ["MARÍA", "maria"],
  ["García López", "garcia lopez"],
  ["  María    García  ", "maria garcia"],
  ["José Luis", "jose luis"],
  ["ÁLVARO", "alvaro"],
  ["Muñoz", "munoz"],
  ["Peña", "pena"],
  ["PÉREZ", "perez"],
  ["Mª Carmen", "mª carmen"],
  ["Ana-María", "ana maria"],
  ["O'Connor", "o connor"],
  ["García, López", "garcia lopez"],
  ["François", "francois"],
  ["María123", "maria123"],
  ["", ""],
  ["     ", ""],
  ["---", ""],
];

for (const [input, expected] of textCases) {
  test(
    `Normaliza texto: ${JSON.stringify(input)}`,
    () => {
      assert.equal(
        normalizeClientSearchText(input),
        expected
      );
    }
  );
}

// ==================================================
// NORMALIZACION DE TELEFONOS
// ==================================================

const phoneCases = [
  ["666123456", "666123456"],
  ["666 123 456", "666123456"],
  ["666-123-456", "666123456"],
  ["+34 666 123 456", "34666123456"],
  ["(+34) 666 123 456", "34666123456"],
  ["", ""],
  ["   ", ""],
];

for (const [input, expected] of phoneCases) {
  test(
    `Normaliza telefono: ${JSON.stringify(input)}`,
    () => {
      assert.equal(
        normalizeClientSearchPhone(input),
        expected
      );
    }
  );
}

// ==================================================
// GENERACION DE TOKENS
// ==================================================

test("Genera tokens normalizados", () => {
  assert.deepEqual(
    getClientSearchTokens("María García López"),
    ["maria", "garcia", "lopez"]
  );
});

test("Elimina tokens duplicados", () => {
  assert.deepEqual(
    getClientSearchTokens("María MARIA García García"),
    ["maria", "garcia"]
  );
});

test("No genera tokens para texto vacio", () => {
  assert.deepEqual(
    getClientSearchTokens("   ---   "),
    []
  );
});

test("Separa correctamente nombres compuestos", () => {
  assert.deepEqual(
    getClientSearchTokens("Ana-María O'Connor"),
    ["ana", "maria", "o", "connor"]
  );
});

// ==================================================
// CONSTRUCCION DE DATOS DE BUSQUEDA
// ==================================================

test("Construye datos de busqueda de paciente completo", () => {
  const result = buildClientSearchData({
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
  });

  assert.deepEqual(result, {
    version: CLIENT_SEARCH_VERSION,
    fullName: "maria garcia lopez",
    phone: "34666123456",
    tokens: ["maria", "garcia", "lopez"],
  });
});

test("Admite pacientes de alta rapida sin apellidos ni telefono", () => {
  const result = buildClientSearchData({
    name: "José",
    surname: "",
    phone: "",
  });

  assert.deepEqual(result, {
    version: CLIENT_SEARCH_VERSION,
    fullName: "jose",
    phone: "",
    tokens: ["jose"],
  });
});

test("No modifica los datos originales del paciente", () => {
  const client = Object.freeze({
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
  });

  buildClientSearchData(client);

  assert.deepEqual(client, {
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
  });
});

test("No incorpora informacion ajena al buscador", () => {
  const result = buildClientSearchData({
    name: "María",
    surname: "García",
    phone: "666123456",
    email: "paciente@example.com",
    userId: "test-user",
    clinicalNotes: "Informacion clinica privada",
  });

  assert.deepEqual(
    Object.keys(result).sort(),
    ["version", "fullName", "phone", "tokens"].sort()
  );

  assert.equal("email" in result, false);
  assert.equal("userId" in result, false);
  assert.equal("clinicalNotes" in result, false);
});
