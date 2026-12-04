const assert = require("node:assert/strict");

const {
  FieldPath,
} = require("firebase-admin/firestore");

const {
  buildClientSearchIndexData,
} = require("../../lib/clients/clientSearchData.js");

// ==================================================
// GENERAR PACIENTES
// ==================================================

function createSearchPatient(overrides = {}) {

  const patient = {

    name: "María",

    surname: "García López",

    phone: "666123456",

    email: "",

    status: "active",

    isTest: false,

    deleted: false,

    ...overrides,
  };

  if (!Object.hasOwn(overrides, "search")) {

    patient.search =
      buildClientSearchIndexData({

        name: patient.name,

        surname: patient.surname,

        phone: patient.phone,
      });
  }

  return patient;
}

function createSearchPatients(
  count,
  overrides = {}
) {

  return Object.fromEntries(

    Array.from(

      { length: count },

      (_, index) => [

        `patient-${String(index + 1).padStart(4, "0")}`,

        createSearchPatient(overrides),
      ]
    )
  );
}

// ==================================================
// MOCK DE FIRESTORE
// ==================================================

function createClientSearchFirestore(
  initialDocuments = {},
  options = {}
) {

  const documents =
    new Map(Object.entries(initialDocuments));

  const queries = [];

  let fetchedDocuments = 0;

  function readField(data, field) {

    return field.split(".").reduce(

      (current, key) =>
        current?.[key],

      data
    );
  }

  function compareIds(first, second) {

    return Buffer.compare(

      Buffer.from(first, "utf8"),

      Buffer.from(second, "utf8")
    );
  }

  function createQuery(state = {}) {

    const config = {

      filters: [],

      order: null,

      limit: null,

      cursor: null,

      ...state,
    };

    return {

      where(field, operator, value) {

        assert.equal(
          typeof field,
          "string"
        );

        assert.ok(
          ["==", "array-contains"]
            .includes(operator)
        );

        return createQuery({

          ...config,

          filters: [

            ...config.filters,

            { field, operator, value },
          ],
        });
      },

      orderBy(field, direction) {

        assert.ok(
          field.isEqual(
            FieldPath.documentId()
          )
        );

        assert.equal(direction, "asc");

        return createQuery({

          ...config,

          order: "__name__",
        });
      },

      limit(value) {

        assert.ok(
          Number.isSafeInteger(value)
        );

        assert.ok(value > 0);

        return createQuery({

          ...config,

          limit: value,
        });
      },

      startAfter(documentId) {

        assert.equal(
          typeof documentId,
          "string"
        );

        return createQuery({

          ...config,

          cursor: documentId,
        });
      },

      async get() {

        assert.equal(
          config.order,
          "__name__"
        );

        assert.ok(config.limit > 0);

        const queryNumber =
          queries.length + 1;

        queries.push({

          ...config,

          returnedIds: [],
        });

        if (
          options.failAtQuery ===
          queryNumber
        ) {

          throw new Error(
            "SIMULATED_FIRESTORE_ERROR"
          );
        }

        let entries =
          [...documents.entries()];

        entries = entries.filter(

          ([id, data]) => {

            if (
              config.cursor !== null &&
              compareIds(
                id,
                config.cursor
              ) <= 0
            ) {

              return false;
            }

            return config.filters.every(

              ({ field, operator, value }) => {

                const actual =
                  readField(data, field);

                if (operator === "==") {

                  return actual === value;
                }

                return (
                  Array.isArray(actual) &&
                  actual.includes(value)
                );
              }
            );
          }
        );

        entries.sort(

          ([first], [second]) =>
            compareIds(first, second)
        );

        entries =
          entries.slice(0, config.limit);

        const docs = entries.map(

          ([id, data]) => ({

            id,

            data() {
              return data;
            },
          })
        );

        queries[queryNumber - 1]
          .returnedIds =
            docs.map(doc => doc.id);

        fetchedDocuments += docs.length;

        return {

          docs,

          empty: docs.length === 0,

          size: docs.length,
        };
      },
    };
  }

  const centerRef = {

    collection(name) {

      assert.equal(name, "clients");

      return createQuery();
    },
  };

  return {

    centerRef,

    queries,

    documents,

    get fetchedDocuments() {

      return fetchedDocuments;
    },
  };
}

module.exports = {

  createSearchPatient,

  createSearchPatients,

  createClientSearchFirestore,
};
