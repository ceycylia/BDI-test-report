import * as XLSX from "xlsx";
import { parseImportedNik } from "./import-validation";
import { cleanParticipantName } from "./normalize-name";

const indonesianMonths: Record<string, number> = {
  januari: 1,
  februari: 2,
  pebruari: 2,
  maret: 3,
  april: 4,
  mei: 5,
  juni: 6,
  juli: 7,
  agustus: 8,
  september: 9,
  oktober: 10,
  november: 11,
  nopember: 11,
  desember: 12,
};

function formatCalendarDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : "";
}

function excelDate(value: unknown) {
  if (value instanceof Date)
    return formatCalendarDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    return date ? formatCalendarDate(date.y, date.m, date.d) : "";
  }
  const text = String(value ?? "").trim();
  const iso = text.match(/^(\d{4})[-/]([01]?\d)[-/]([0-3]?\d)$/u);
  if (iso)
    return formatCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const local = text.match(/^([0-3]?\d)[-/]([01]?\d)[-/](\d{4})$/u);
  if (local)
    return formatCalendarDate(Number(local[3]), Number(local[2]), Number(local[1]));
  const namedMonth = text.match(/^([0-3]?\d)\s+([a-z]+)\s+(\d{4})$/iu);
  if (namedMonth) {
    const month = indonesianMonths[namedMonth[2]!.toLowerCase()];
    return month
      ? formatCalendarDate(Number(namedMonth[3]), month, Number(namedMonth[1]))
      : "";
  }
  return "";
}

function normalizeHeader(header: string) {
  return header.trim().replace(/\s+/gu, " ").toLowerCase();
}

function field(record: Record<string, unknown>, ...names: string[]) {
  const normalized = new Map(
    Object.entries(record).map(([key, value]) => [normalizeHeader(key), value])
  );
  for (const name of names) {
    const key = normalizeHeader(name);
    if (normalized.has(key)) return normalized.get(key);
  }
  return "";
}

export function participantImportPreviewRows(
  sheet: XLSX.WorkSheet,
  existing: ReadonlyMap<string, string>
) {
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: true,
  });
  const fileNiks = new Set<string>();
  return raw.map((record, index) => {
    const name = cleanParticipantName(String(field(record, "Nama Lengkap", "Nama") ?? ""));
    const parsedNik = parseImportedNik(field(record, "NIK", "Nomor KTP / NIK"));
    const nik = parsedNik.nik;
    const address = String(field(record, "Alamat", "Alamat Lengkap") ?? "").trim();
    const errors: string[] = [];
    const headers = Object.keys(record).map(normalizeHeader);
    const hasCombinedBirth = headers.includes(normalizeHeader("Tempat, Tanggal Lahir"));
    const hasSeparateBirth = headers.includes(normalizeHeader("Tempat Lahir")) ||
      headers.includes(normalizeHeader("Tanggal Lahir"));
    let birthPlace = String(field(record, "Tempat Lahir") ?? "").trim();
    let rawBirthDate = field(record, "Tanggal Lahir");

    if (hasCombinedBirth && !hasSeparateBirth) {
      const combinedBirth = String(field(record, "Tempat, Tanggal Lahir") ?? "").trim();
      const parts = combinedBirth.split(",");
      if (parts.length !== 2 || !parts[0]?.trim() || !parts[1]?.trim()) {
        errors.push("Tempat dan tanggal lahir tidak valid; pisahkan dengan satu koma");
      } else {
        birthPlace = parts[0].trim();
        rawBirthDate = parts[1].trim();
      }
    }

    const birthDate = excelDate(rawBirthDate);
    if (!name) errors.push("Nama kosong");
    if (!nik) errors.push("NIK wajib");
    else if (parsedNik.error) errors.push(parsedNik.error);
    else if (!/^\d{16}$/u.test(nik)) errors.push("NIK harus 16 digit angka");
    if (String(rawBirthDate ?? "").trim() && !birthDate)
      errors.push("Tanggal lahir tidak valid");
    if (nik && fileNiks.has(nik)) errors.push("NIK duplikat dalam file");
    if (nik) fileNiks.add(nik);

    const sourceRow = (record as { __rowNum__?: number }).__rowNum__;
    return {
      row: typeof sourceRow === "number" ? sourceRow + 1 : index + 2,
      name,
      nik,
      birthPlace,
      birthDate,
      address,
      action: nik && existing.has(nik) ? "UPDATE" : "CREATE",
      errors,
    };
  });
}
