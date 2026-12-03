import {
  createHash,
  randomInt,
} from "node:crypto";

import type {
  PatientLinkCode,
} from "./clientTypes";

// ==================================================
// CONFIGURACIÓN
// ==================================================

export const PATIENT_LINK_CODE_EXPIRY_MS =
  7 * 24 * 60 * 60 * 1000;

// ==================================================
// GENERAR CÓDIGO
// ==================================================

/**
 * Genera un código de vinculación para pacientes.
 *
 * Formato: tres letras y cuatro números.
 *
 * El código original no debe almacenarse
 * en texto plano en Firestore.
 */

export function generatePatientLinkCode():
  PatientLinkCode {

  const letters =
    "ABCDEFGHJKLMNPQRSTUVWXYZ";

  const numbers =
    "0123456789";

  let code = "";

  for (let i = 0; i < 3; i++) {
    code += letters[randomInt(letters.length)];
  }

  for (let i = 0; i < 4; i++) {
    code += numbers[randomInt(numbers.length)];
  }

  const codeHash = createHash("sha256")
    .update(code)
    .digest("hex");

  return {
    code,
    codeHash,
  };
}
