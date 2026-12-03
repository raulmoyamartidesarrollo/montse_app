/**
 * Datos administrativos de un paciente.
 *
 * No incluye información clínica ni permisos.
 */

export interface ClientCreationInput {
  name: string;
  surname: string;
  phone: string;
  email: string;
}

/**
 * Modalidades de creación.
 *
 * manual:
 * Alta convencional desde el apartado de pacientes.
 *
 * quick:
 * Alta rápida desde la agenda.
 */

export type ClientCreationMode =
  | "manual"
  | "quick";

/**
 * Código de vinculación generado en servidor.
 */

export interface PatientLinkCode {
  code: string;
  codeHash: string;
}

/**
 * Resultado de crear un paciente.
 */

export interface ClientCreationResult {
  success: true;
  clientId: string;
  linkingCode: string;
}
