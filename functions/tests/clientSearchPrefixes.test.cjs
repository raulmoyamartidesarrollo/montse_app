const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MAX_CLIENT_SEARCH_PREFIX_LENGTH,
  generateSearchPrefixes,
  buildClientNamePrefixes,
  getClientPhoneVariants,
  buildClientPhonePrefixes,
} = require("../lib/clients/clientSearchPrefixes.js");

// ==================================================
// GENERACION BASICA DE PREFIJOS
// ==================================================

const prefixCases = [
  ["", []],
  ["a", []],
  ["ab", ["ab"]],
  ["abc", ["ab", "abc"]],
  ["maria", ["ma", "mar", "mari", "maria"]],
  ["jose", ["jo", "jos", "jose"]],
  ["1234", ["12", "123", "1234"]],
  ["𐐨a", ["𐐨a"]],
];

for (const [input, expected] of prefixCases) {
  test(
    `Genera prefijos: ${JSON.stringify(input)}`,
    () => {
      assert.deepEqual(
        generateSearchPrefixes(input),
        expected
      );
    }
  );
}

test("Respeta la longitud maxima de prefijos", () => {
  const result = generateSearchPrefixes(
    "a".repeat(150)
  );

  assert.equal(
    result.length,
    MAX_CLIENT_SEARCH_PREFIX_LENGTH - 1
  );

  assert.equal(
    result.at(-1).length,
    MAX_CLIENT_SEARCH_PREFIX_LENGTH
  );
});

test("No genera prefijos de un solo caracter", () => {
  const result = generateSearchPrefixes("maria");

  assert.ok(
    result.every(
      prefix => Array.from(prefix).length >= 2
    )
  );
});

// ==================================================
// PREFIJOS DE NOMBRES Y APELLIDOS
// ==================================================

test("Genera prefijos de nombre completo", () => {
  assert.deepEqual(
    buildClientNamePrefixes("María García López"),
    [
      "ma", "mar", "mari", "maria",
      "ga", "gar", "garc", "garci", "garcia",
      "lo", "lop", "lope", "lopez",
    ]
  );
});

test("Ignora mayusculas y minusculas", () => {
  assert.deepEqual(
    buildClientNamePrefixes("MARÍA GARCÍA"),
    buildClientNamePrefixes("maría garcía")
  );
});

test("Ignora acentos", () => {
  assert.deepEqual(
    buildClientNamePrefixes("José Muñoz"),
    buildClientNamePrefixes("Jose Munoz")
  );
});

test("Admite nombres compuestos", () => {
  const result =
    buildClientNamePrefixes("Ana-María");

  assert.ok(result.includes("ana"));
  assert.ok(result.includes("maria"));
  assert.ok(result.includes("mar"));
});

test("Admite apellidos con apostrofes", () => {
  const result =
    buildClientNamePrefixes("O'Connor");

  assert.ok(result.includes("con"));
  assert.ok(result.includes("connor"));
  assert.equal(result.includes("o"), false);
});

test("Elimina prefijos duplicados", () => {
  const result =
    buildClientNamePrefixes("María Mario María");

  assert.equal(
    result.length,
    new Set(result).size
  );
});

test("Elimina espacios innecesarios", () => {
  assert.deepEqual(
    buildClientNamePrefixes("  María   García  "),
    buildClientNamePrefixes("María García")
  );
});

test("Admite pacientes con un solo nombre", () => {
  assert.deepEqual(
    buildClientNamePrefixes("Ana"),
    ["an", "ana"]
  );
});

test("No genera prefijos para nombres vacios", () => {
  assert.deepEqual(
    buildClientNamePrefixes(""),
    []
  );
});

test("No genera prefijos para signos aislados", () => {
  assert.deepEqual(
    buildClientNamePrefixes("---"),
    []
  );
});

test("Permite localizar prefijos de cualquier apellido", () => {
  const result =
    buildClientNamePrefixes("María García López");

  assert.ok(result.includes("mar"));
  assert.ok(result.includes("gar"));
  assert.ok(result.includes("lop"));
});

test("No genera fragmentos intermedios de palabras", () => {
  const result =
    buildClientNamePrefixes("María");

  assert.equal(result.includes("aria"), false);
  assert.equal(result.includes("ria"), false);
});

// ==================================================
// VARIANTES DE TELEFONOS
// ==================================================

const spanishVariants = [
  "666123456",
  "34666123456",
  "0034666123456",
].sort();

const spanishPhones = [
  "666123456",
  "666 123 456",
  "666-123-456",
  "+34 666 123 456",
  "34666123456",
  "0034 666 123 456",
  "0034666123456",
  "(+34) 666 123 456",
];

for (const phone of spanishPhones) {
  test(
    `Genera variantes españolas: ${phone}`,
    () => {
      assert.deepEqual(
        getClientPhoneVariants(phone).sort(),
        spanishVariants
      );
    }
  );
}

const spanishLocalPhones = [
  "712345678",
  "812345678",
  "912345678",
];

for (const phone of spanishLocalPhones) {
  test(
    `Admite numeracion española: ${phone}`,
    () => {
      assert.deepEqual(
        getClientPhoneVariants(phone).sort(),
        [
          phone,
          `34${phone}`,
          `0034${phone}`,
        ].sort()
      );
    }
  );
}

const otherPhoneCases = [
  ["", []],
  ["   ", []],
  ["---", []],
  ["1234567", ["1234567"]],
  ["123456789", ["123456789"]],
  ["+33 612345678", ["33612345678"]],
  ["+44 7700900123", ["447700900123"]],
  ["+1 2025550123", ["12025550123"]],
];

for (const [input, expected] of otherPhoneCases) {
  test(
    `Conserva telefono sin variantes españolas: ${input}`,
    () => {
      assert.deepEqual(
        getClientPhoneVariants(input),
        expected
      );
    }
  );
}

// ==================================================
// PREFIJOS DE TELEFONOS
// ==================================================

test("Genera prefijos del telefono local", () => {
  const result =
    buildClientPhonePrefixes("666123456");

  assert.ok(result.includes("66"));
  assert.ok(result.includes("666"));
  assert.ok(result.includes("666123"));
  assert.ok(result.includes("666123456"));
});

test("Genera prefijos con codigo internacional", () => {
  const result =
    buildClientPhonePrefixes("666123456");

  assert.ok(result.includes("34"));
  assert.ok(result.includes("34666"));
  assert.ok(result.includes("34666123456"));
});

test("Genera prefijos con codigo internacional 0034", () => {
  const result =
    buildClientPhonePrefixes("666123456");

  assert.ok(result.includes("0034"));
  assert.ok(result.includes("0034666"));
  assert.ok(result.includes("0034666123456"));
});

test("Los tres formatos generan los mismos prefijos", () => {
  const local =
    buildClientPhonePrefixes("666123456").sort();

  const international =
    buildClientPhonePrefixes("+34 666123456").sort();

  const international00 =
    buildClientPhonePrefixes("0034666123456").sort();

  assert.deepEqual(local, international);
  assert.deepEqual(local, international00);
});

test("Elimina prefijos de telefono duplicados", () => {
  const result =
    buildClientPhonePrefixes("+34 666123456");

  assert.equal(
    result.length,
    new Set(result).size
  );
});

test("No genera prefijos telefonicos de un caracter", () => {
  const result =
    buildClientPhonePrefixes("666123456");

  assert.ok(
    result.every(prefix => prefix.length >= 2)
  );
});

test("No genera prefijos para telefonos vacios", () => {
  assert.deepEqual(
    buildClientPhonePrefixes(""),
    []
  );
});

test("No genera fragmentos intermedios del telefono", () => {
  const result =
    buildClientPhonePrefixes("666123456");

  assert.equal(result.includes("123456"), false);
});

test("Normaliza espacios y separadores telefonicos", () => {
  assert.deepEqual(
    buildClientPhonePrefixes("666-123-456").sort(),
    buildClientPhonePrefixes("666 123 456").sort()
  );
});

test("Los prefijos telefonicos contienen solo numeros", () => {
  const result =
    buildClientPhonePrefixes("+34 (666) 123-456");

  assert.ok(
    result.every(prefix => /^[0-9]+$/.test(prefix))
  );
});

test("Limita el numero de prefijos de un telefono español", () => {
  const result =
    buildClientPhonePrefixes("+34 666123456");

  assert.equal(result.length, 30);
});

test("No modifica los datos originales", () => {
  const client = Object.freeze({
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
  });

  buildClientNamePrefixes(
    `${client.name} ${client.surname}`
  );

  buildClientPhonePrefixes(client.phone);

  assert.deepEqual(client, {
    name: "María",
    surname: "García López",
    phone: "+34 666 123 456",
  });
});
