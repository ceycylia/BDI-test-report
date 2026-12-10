import {
  documentEligibilityCte,
  documentEligibilitySql,
} from "../../domain/participants/cohort-requirements";
import {
  automaticCertificateNarrative,
  certificateDateToken,
  defaultDocumentNumberFormat,
  type WorkspaceSettings,
} from "../../domain/certificates/workspace-types";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnvironment } from "../../types";
import { requireCsrf, requireSameOrigin } from "../../middleware/admin-auth";
import {
  activeFundingSource,
  requireCohortInFundingSource,
} from "../../domain/funding-source";
import { HttpError } from "../../http/errors";
import { defaultCertificateOfficials } from "../../domain/certificates/default-officials";

export const defaultDeclaration =
  "Berdasarkan Peraturan Pemerintah Republik Indonesia Nomor 41 Tahun 2015 tentang Pembangunan Sumber Daya Industri beserta peraturan pelaksanaannya dan Peraturan Menteri Perindustrian Republik Indonesia Nomor 1 Tahun 2025 tentang Organisasi dan Tata Kerja Kementerian Perindustrian menyatakan bahwa:";
const signer = z.object({
  name: z.string().max(200),
  title: z.string().max(250),
  nip: z.string().max(50),
  place: z.string().max(100),
  signature: z.string().nullable(),
});
export const workspaceInput = z.object({
  front: z.object({
    declaration: z.string().trim().min(1).max(4000),
    narrative: z.string().trim().min(1).max(4000),
    dateRule: z.literal("COHORT_MINUS_TWO").default("COHORT_MINUS_TWO"),
    issueDate: z.iso.date(),
  }),
  training: z.object({
    digitalSigner: z.enum(["bdi", "pusdiklat"]),
    printSigner: z.enum(["bdi", "pusdiklat"]),
    certificateFormat: z.string().max(120),
    letterFormat: z.string().max(160),
  }),
  officials: z.object({ bdi: signer, pusdiklat: signer }),
  materials: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        jp: z.number(),
        english: z.string().max(500),
      }),
    )
    .max(300),
});

export async function readSetting<T>(
  db: D1Database,
  scope: string,
  id: string,
): Promise<T | null> {
  const row = await db
    .prepare(
      "SELECT payload FROM certificate_workspace_settings WHERE scope=? AND reference_id=?",
    )
    .bind(scope, id)
    .first<{ payload: string }>();
  return row ? (JSON.parse(row.payload) as T) : null;
}
export async function loadWorkspace(
  db: D1Database,
  trainingId: string,
  cohortId: string,
): Promise<WorkspaceSettings> {
  const [
    cohort,
    training,
    global,
    savedFront,
    savedTraining,
    officials,
    materials,
    requirements,
    numbering,
  ] = await Promise.all([
    db
      .prepare("SELECT * FROM training_cohorts WHERE id=? AND training_id=?")
      .bind(cohortId, trainingId)
      .first<{ name: string; start_date: string; end_date: string }>(),
    db
      .prepare("SELECT name FROM trainings WHERE id=?")
      .bind(trainingId)
      .first<{ name: string }>(),
    db
      .prepare("SELECT * FROM global_certificate_settings WHERE id=1")
      .first<Record<string, string>>(),
    readSetting<WorkspaceSettings["front"]>(db, "cohort", cohortId),
    readSetting<WorkspaceSettings["training"]>(db, "training", trainingId),
    readSetting<WorkspaceSettings["officials"]>(db, "global", "officials"),
    db
      .prepare(
        "SELECT m.id,m.name,m.jp,COALESCE(t.english_name,'') english FROM training_materials m LEFT JOIN certificate_material_translations t ON t.material_id=m.id WHERE m.training_id=? ORDER BY m.sort_order,m.id",
      )
      .bind(trainingId)
      .all<WorkspaceSettings["materials"][number]>(),
    db
      .prepare(
        "SELECT material_id FROM cohort_required_materials WHERE cohort_id=? ORDER BY material_id",
      )
      .bind(cohortId)
      .all<{ material_id: string }>(),
    readSetting<WorkspaceSettings["numbering"]>(
      db,
      "cohort",
      `numbering:${cohortId}`,
    ),
  ]);
  if (!cohort || !training)
    throw new HttpError(
      404,
      "COHORT_NOT_FOUND",
      "Angkatan tidak sesuai dengan pelatihan.",
    );
  const name = /^pelatihan\b/i.test(training.name)
    ? training.name
    : `Pelatihan ${training.name}`;
  const cohortName = cohort.name.replace(/^angkatan\s*/i, "");
  const total = materials.results.reduce((sum, m) => sum + m.jp, 0);
  return {
    cohortDates: { start: cohort.start_date, end: cohort.end_date },
    front: {
      declaration: savedFront?.declaration ?? defaultDeclaration,
      narrative: automaticCertificateNarrative(
        savedFront?.narrative ??
          `${name} Angkatan ${cohortName} Tahun ${cohort.start_date.slice(0, 4)} yang diselenggarakan oleh Balai Diklat Industri Medan selama ${total} jam pelatihan mulai tanggal ${certificateDateToken} di Balai Diklat Industri Medan.`,
        cohort.start_date,
        cohort.end_date,
      ),
      dateRule: "COHORT_MINUS_TWO",
      issueDate: cohort.end_date,
    },
    numbering: numbering ?? { certificateStart: "", letterStart: "" },
    training: {
      digitalSigner: savedTraining?.digitalSigner ?? "bdi",
      printSigner: savedTraining?.printSigner ?? "bdi",
      certificateFormat:
        savedTraining?.certificateFormat ||
        defaultDocumentNumberFormat("certificate", cohort.end_date),
      letterFormat:
        savedTraining?.letterFormat ||
        defaultDocumentNumberFormat("letter", cohort.end_date),
    },
    officials: officials ?? {
      bdi: {
        name: global?.signer_name || defaultCertificateOfficials.bdi.name,
        title: global?.signer_title || defaultCertificateOfficials.bdi.title,
        nip: global?.signer_nip || defaultCertificateOfficials.bdi.nip,
        place: global?.issue_place || defaultCertificateOfficials.bdi.place,
        signature: global?.signature_key || null,
      },
      pusdiklat: { ...defaultCertificateOfficials.pusdiklat },
    },
    materials: materials.results,
    requiredMaterialIds: requirements.results.map((row) => row.material_id),
  };
}
export const certificateWorkspaceRoutes = new Hono<AppEnvironment>();
certificateWorkspaceRoutes.get("/", async (c) => {
  const trainingId = c.req.query("trainingId") || "",
    cohortId = c.req.query("cohortId") || "";
  const cohort = await requireCohortInFundingSource(
    c.env.DB,
    cohortId,
    activeFundingSource(c),
  );
  if (cohort.training_id !== trainingId)
    throw new HttpError(
      422,
      "DATA_INVALID",
      "Pelatihan dan angkatan tidak sesuai.",
    );
  return c.json({
    settings: await loadWorkspace(c.env.DB, trainingId, cohortId),
  });
});
certificateWorkspaceRoutes.put(
  "/",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const request = z
      .object({
        trainingId: z.string().min(1),
        cohortId: z.string().min(1),
        section: z.enum(["front", "training", "officials", "materials"]),
        settings: workspaceInput,
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!request.success)
      throw new HttpError(422, "DATA_INVALID", "Isi pengaturan belum valid.");
    const body = request.data;
    const cohort = await requireCohortInFundingSource(
      c.env.DB,
      body.cohortId,
      activeFundingSource(c),
    );
    if (cohort.training_id !== body.trainingId)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Pelatihan dan angkatan tidak sesuai.",
      );
    const section = body.section;
    const s = body.settings;
    const statements: D1PreparedStatement[] = [];
    const save = (scope: string, id: string, payload: unknown) =>
      c.env.DB.prepare(
        "INSERT INTO certificate_workspace_settings(scope,reference_id,payload) VALUES(?,?,?) ON CONFLICT(scope,reference_id) DO UPDATE SET payload=excluded.payload",
      ).bind(scope, id, JSON.stringify(payload));
    if (section === "front") {
      const narrative = automaticCertificateNarrative(
        s.front.narrative,
        cohort.start_date,
        cohort.end_date,
      );
      if (!narrative.includes(certificateDateToken))
        throw new HttpError(
          422,
          "CERTIFICATE_DATE_TOKEN_REQUIRED",
          "Gunakan [tanggal pelatihan] pada keterangan agar tanggal kedua versi terisi otomatis.",
        );
      statements.push(
        save("cohort", body.cohortId, {
          ...s.front,
          narrative,
          issueDate: cohort.end_date,
        }),
      );
    }
    if (section === "training")
      statements.push(save("training", body.trainingId, s.training));
    if (section === "officials") {
      const latest = await loadWorkspace(
        c.env.DB,
        body.trainingId,
        body.cohortId,
      );
      statements.push(
        save("training", body.trainingId, {
          ...latest.training,
          digitalSigner: s.training.digitalSigner,
          printSigner: s.training.printSigner,
        }),
        save("global", "officials", s.officials),
      );
      const bdi = s.officials.bdi;
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO global_certificate_settings(id,signer_name,signer_title,signer_nip,issue_place,signature_key) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET signer_name=excluded.signer_name,signer_title=excluded.signer_title,signer_nip=excluded.signer_nip,issue_place=excluded.issue_place,signature_key=excluded.signature_key",
        ).bind(bdi.name, bdi.title, bdi.nip, bdi.place, bdi.signature),
      );
    }
    if (section === "materials") {
      const ids = await c.env.DB.prepare(
        "SELECT id FROM training_materials WHERE training_id=?",
      )
        .bind(body.trainingId)
        .all<{ id: string }>();
      const allowed = new Set(ids.results.map((m) => m.id));
      if (s.materials.some((m) => !allowed.has(m.id)))
        throw new HttpError(
          422,
          "DATA_INVALID",
          "Mata diklat tidak sesuai pelatihan.",
        );
      for (const m of s.materials)
        statements.push(
          c.env.DB.prepare(
            "INSERT INTO certificate_material_translations(material_id,english_name) VALUES(?,?) ON CONFLICT(material_id) DO UPDATE SET english_name=excluded.english_name",
          ).bind(m.id, m.english),
        );
    }
    if (statements.length) await c.env.DB.batch(statements);
    return c.json({ success: true });
  },
);
certificateWorkspaceRoutes.post(
  "/signature/:official",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const official = z
      .enum(["bdi", "pusdiklat"])
      .parse(c.req.param("official"));
    const form = await c.req.formData(),
      file = form.get("signature");
    if (!(file instanceof File) || file.size > 8000000)
      throw new HttpError(422, "IMAGE_INVALID", "Pilih PNG/JPG maksimal 8 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const png =
      bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
    const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!png && !jpg)
      throw new HttpError(422, "IMAGE_INVALID", "Tanda tangan harus PNG/JPG.");
    const key = `certificates/assets/officials/${official}-${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
    await c.env.QUESTION_IMAGES.put(key, bytes, {
      httpMetadata: { contentType: png ? "image/png" : "image/jpeg" },
    });
    return c.json({ key });
  },
);
certificateWorkspaceRoutes.put(
  "/formats",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const input = z
      .object({
        trainingId: z.string(),
        cohortId: z.string(),
        certificateFormat: z
          .string()
          .max(120)
          .refine((v) => v.includes("[isi nomor]")),
        letterFormat: z
          .string()
          .max(160)
          .refine((v) => v.includes("[isi nomor]")),
      })
      .safeParse(await c.req.json());
    if (!input.success)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Format nomor wajib memuat [isi nomor].",
      );
    const b = input.data,
      cohort = await requireCohortInFundingSource(
        c.env.DB,
        b.cohortId,
        activeFundingSource(c),
      );
    if (cohort.training_id !== b.trainingId)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Pelatihan dan angkatan tidak sesuai.",
      );
    const settings = await loadWorkspace(c.env.DB, b.trainingId, b.cohortId);
    const training = {
      ...settings.training,
      certificateFormat: b.certificateFormat,
      letterFormat: b.letterFormat,
    };
    await c.env.DB.prepare(
      "INSERT INTO certificate_workspace_settings(scope,reference_id,payload) VALUES('training',?,?) ON CONFLICT(scope,reference_id) DO UPDATE SET payload=excluded.payload",
    )
      .bind(b.trainingId, JSON.stringify(training))
      .run();
    return c.json({ success: true });
  },
);

certificateWorkspaceRoutes.put(
  "/requirements",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const parsed = z
      .object({
        trainingId: z.string().min(1),
        cohortId: z.string().min(1),
        materialIds: z.array(z.string().min(1)).max(300),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Pilihan materi wajib tidak valid.",
      );
    const { trainingId, cohortId, materialIds } = parsed.data;
    const cohort = await requireCohortInFundingSource(
      c.env.DB,
      cohortId,
      activeFundingSource(c),
    );
    if (cohort.training_id !== trainingId)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Angkatan tidak sesuai pelatihan.",
      );
    const materials = await c.env.DB.prepare(
      "SELECT id FROM training_materials WHERE training_id=?",
    )
      .bind(trainingId)
      .all<{ id: string }>();
    const allowed = new Set(materials.results.map((m) => m.id));
    if (
      materialIds.some((id) => !allowed.has(id)) ||
      new Set(materialIds).size !== materialIds.length
    )
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Mata diklat tidak sesuai pelatihan.",
      );
    await c.env.DB.batch([
      c.env.DB.prepare(
        "DELETE FROM cohort_required_materials WHERE cohort_id=?",
      ).bind(cohortId),
      ...materialIds.map((id) =>
        c.env.DB.prepare(
          "INSERT INTO cohort_required_materials(cohort_id,material_id) VALUES(?,?)",
        ).bind(cohortId, id),
      ),
    ]);
    return c.json({ success: true });
  },
);

certificateWorkspaceRoutes.put(
  "/numbering",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const parsed = z
      .object({
        trainingId: z.string().min(1),
        cohortId: z.string().min(1),
        kind: z.enum(["certificate", "letter"]),
        format: z
          .string()
          .trim()
          .min(1)
          .max(160)
          .refine((v) => v.includes("[isi nomor]")),
        start: z.string().regex(/^\d{1,30}$/),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Isi format dengan [isi nomor] dan nomor awal berupa angka.",
      );
    const { trainingId, cohortId, kind, format, start } = parsed.data;
    if (kind === "certificate" && format.length > 120)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Format nomor sertifikat maksimal 120 karakter.",
      );
    const cohort = await requireCohortInFundingSource(
      c.env.DB,
      cohortId,
      activeFundingSource(c),
    );
    if (cohort.training_id !== trainingId)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Angkatan tidak sesuai pelatihan.",
      );
    const current = await loadWorkspace(c.env.DB, trainingId, cohortId);
    const training = {
      ...current.training,
      [kind === "certificate" ? "certificateFormat" : "letterFormat"]: format,
    };
    const numbering = {
      ...current.numbering,
      [kind === "certificate" ? "certificateStart" : "letterStart"]: start,
    };
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO certificate_workspace_settings(scope,reference_id,payload) VALUES('training',?,?) ON CONFLICT(scope,reference_id) DO UPDATE SET payload=excluded.payload",
      ).bind(trainingId, JSON.stringify(training)),
      c.env.DB.prepare(
        "INSERT INTO certificate_workspace_settings(scope,reference_id,payload) VALUES('cohort',?,?) ON CONFLICT(scope,reference_id) DO UPDATE SET payload=excluded.payload",
      ).bind(`numbering:${cohortId}`, JSON.stringify(numbering)),
    ]);
    return c.json({ success: true });
  },
);

certificateWorkspaceRoutes.post(
  "/apply",
  requireSameOrigin,
  requireCsrf,
  async (c) => {
    const parsed = z
      .object({
        trainingId: z.string().min(1),
        cohortId: z.string().min(1),
        kind: z.enum(["certificate", "letter"]),
        sortName: z.enum(["asc", "desc"]).default("asc"),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      throw new HttpError(422, "DATA_INVALID", "Pilih pelatihan dan angkatan.");
    const { trainingId, cohortId, kind, sortName } = parsed.data;
    const cohort = await requireCohortInFundingSource(
      c.env.DB,
      cohortId,
      activeFundingSource(c),
    );
    if (cohort.training_id !== trainingId)
      throw new HttpError(
        422,
        "DATA_INVALID",
        "Angkatan tidak sesuai pelatihan.",
      );
    const required = await c.env.DB.prepare(
      "SELECT COUNT(*) total FROM cohort_required_materials WHERE cohort_id=?",
    )
      .bind(cohortId)
      .first<{ total: number }>();
    if (!required?.total)
      throw new HttpError(
        409,
        "REQUIREMENTS_UNCONFIGURED",
        "Persyaratan kelulusan belum diatur untuk angkatan ini.",
      );
    const config =
      kind === "certificate"
        ? {
            table: "certificates",
            column: "certificate_number",
            format: "certificateFormat" as const,
            start: "certificateStart" as const,
          }
        : {
            table: "completion_letters",
            column: "completion_letter_number",
            format: "letterFormat" as const,
            start: "letterStart" as const,
          };
    const rows = await c.env.DB.prepare(
      `${documentEligibilityCte}
    SELECT profiles.id, documents.${config.column} number
    FROM participant_profiles profiles
    JOIN scores ON scores.profile_id=profiles.id
    LEFT JOIN ${config.table} documents ON documents.participant_profile_id=profiles.id
    WHERE profiles.training_id=? AND profiles.cohort_id=? AND profiles.is_active=1 AND ${documentEligibilitySql}
    ORDER BY profiles.name COLLATE NOCASE ${sortName === "desc" ? "DESC" : "ASC"},profiles.created_at DESC,profiles.rowid DESC`,
    )
      .bind(trainingId, cohortId)
      .all<{ id: string; number: string | null }>();
    if (!rows.results.length)
      throw new HttpError(
        409,
        "NOT_ELIGIBLE",
        "Belum ada peserta lulus pada angkatan ini.",
      );
    const settings = await loadWorkspace(c.env.DB, trainingId, cohortId);
    const start = settings.numbering[config.start],
      format = settings.training[config.format];
    if (!start && rows.results.some((row) => !row.number))
      throw new HttpError(
        422,
        "NUMBER_START_REQUIRED",
        "Simpan format dan nomor awal terlebih dahulu.",
      );
    const entries = rows.results.map((row, index) => ({
      id: row.id,
      number: start
        ? format.replaceAll(
            "[isi nomor]",
            (BigInt(start) + BigInt(index))
              .toString()
              .padStart(start.length, "0"),
          )
        : row.number!,
    }));
    if (
      entries.some(
        (row) => row.number.length > (kind === "certificate" ? 120 : 160),
      ) ||
      new Set(entries.map((row) => row.number)).size !== entries.length
    )
      throw new HttpError(
        422,
        "DOCUMENT_NUMBER_INVALID",
        "Periksa format dan nomor awal dokumen.",
      );
    const owners = await c.env.DB.prepare(
      `SELECT participant_profile_id,${config.column} number FROM ${config.table} WHERE ${config.column} IN (SELECT value FROM json_each(?))`,
    )
      .bind(JSON.stringify(entries.map((row) => row.number)))
      .all<{ participant_profile_id: string; number: string }>();
    const targets = new Set(entries.map((row) => row.id));
    if (owners.results.some((row) => !targets.has(row.participant_profile_id)))
      throw new HttpError(
        409,
        "DOCUMENT_NUMBER_DUPLICATE",
        "Nomor sudah dipakai peserta di luar angkatan ini. Ganti nomor awal sebelum menerapkan.",
      );
    const revision = crypto.randomUUID();
    const ids = JSON.stringify(entries.map((row) => row.id));
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `UPDATE ${config.table} SET ${config.column}='__apply_' || ? || '_' || participant_profile_id WHERE participant_profile_id IN (SELECT value FROM json_each(?))`,
      ).bind(revision, ids),
    ];
    if (kind === "certificate")
      statements.push(
        c.env.DB.prepare(
          "DELETE FROM certificate_issue_snapshots WHERE certificate_id IN (SELECT id FROM certificates WHERE participant_profile_id IN (SELECT value FROM json_each(?)))",
        ).bind(ids),
      );
    for (const entry of entries) {
      const cacheColumns =
        kind === "certificate"
          ? "pdf_key=NULL,back_pdf_key=NULL"
          : "pdf_key=NULL";
      const conflict =
        kind === "certificate"
          ? "participant_profile_id,training_id,cohort_id"
          : "participant_profile_id";
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO ${config.table}(id,participant_profile_id,training_id,cohort_id,${config.column},issued_at,content_revision) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(${conflict}) DO UPDATE SET ${config.column}=excluded.${config.column},issued_at=excluded.issued_at,content_revision=excluded.content_revision,${cacheColumns},updated_at=CURRENT_TIMESTAMP`,
        ).bind(
          crypto.randomUUID(),
          entry.id,
          trainingId,
          cohortId,
          entry.number,
          cohort.end_date,
          revision,
        ),
      );
    }
    try {
      await c.env.DB.batch(statements);
    } catch (error) {
      if (String(error).includes("UNIQUE"))
        throw new HttpError(
          409,
          "DOCUMENT_NUMBER_DUPLICATE",
          "Nomor dokumen sudah digunakan. Muat ulang dan periksa nomor awal.",
        );
      throw error;
    }
    return c.json({ success: true, updated: entries.length });
  },
);
