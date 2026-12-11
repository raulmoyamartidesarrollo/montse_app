export function isValidScheduleDocumentVersion(
  value: unknown
): value is string {
  if (
    typeof value !== 'string' ||
    !/^(0|-?[1-9][0-9]{0,11}):[0-9]{9}$/.test(value)
  ) {
    return false;
  }

  const seconds = Number(value.split(':')[0]);

  return (
    Number.isSafeInteger(seconds) &&
    seconds >= -62135596800 &&
    seconds <= 253402300799
  );
}
