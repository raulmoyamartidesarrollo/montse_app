import {
  HttpsError,
} from "firebase-functions/v2/https";

import type {
  ClientCreationInput,
  ClientCreationMode,
} from "./clientTypes";

// ==================================================
// VALIDAR DATOS ADMINISTRATIVOS
// ==================================================

export function validateClientCreationInput(
  value: unknown,
  mode: ClientCreationMode = "manual"
): ClientCreationInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos del paciente no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  const allowedKeys = [
    "name",
    "surname",
    "phone",
    "email",
  ];

  if (
    Object.keys(input).some(
      (key) => !allowedKeys.includes(key)
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Se han enviado campos no permitidos."
    );
  }

  function readString(
    key: string,
    maxLength: number
  ): string {

    const field = input[key];

    if (
      mode === "quick" &&
      key !== "name" &&
      field === undefined
    ) {
      return "";
    }

    if (
      typeof field !== "string" ||
      field.length > maxLength
    ) {
      throw new HttpsError(
        "invalid-argument",
        `El campo ${key} no es válido.`
      );
    }

    return field.trim();
  }

  const name = readString("name", 100);
  const surname = readString("surname", 150);
  const phone = readString("phone", 30);

  const email =
    readString("email", 200).toLowerCase();

  // ------------------------------------------------
  // ALTA CONVENCIONAL
  // ------------------------------------------------

  if (
    mode === "manual" &&
    (!name || !surname || !phone)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Nombre, apellidos y teléfono son obligatorios."
    );
  }

  // ------------------------------------------------
  // ALTA RÁPIDA
  // ------------------------------------------------

  if (!name) {
    throw new HttpsError(
      "invalid-argument",
      "El nombre del paciente es obligatorio."
    );
  }

  // ------------------------------------------------
  // TELÉFONO
  // ------------------------------------------------

  if (
    phone &&
    !/^\+?[0-9\s()-]{7,30}$/.test(phone)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El teléfono no tiene un formato válido."
    );
  }

  // ------------------------------------------------
  // CORREO ELECTRÓNICO
  // ------------------------------------------------

  if (
    email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El correo electrónico no es válido."
    );
  }

  return {
    name,
    surname,
    phone,
    email,
  };
}
