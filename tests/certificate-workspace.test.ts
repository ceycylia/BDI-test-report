import {
  certificateNarrative,
  certificateTrainingDates,
  automaticCertificateNarrative,
} from "../worker/domain/certificates/workspace-types";
import { participantCompletedAllPostTests } from "../worker/repositories/survey-campaign-repository";
import { listResultSummaries } from "../worker/repositories/result-repository";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { Hono } from "hono";
import type { AppEnvironment } from "../worker/types";
import { sha256 } from "../worker/security/encoding";
import { HttpError } from "../worker/http/errors";
import {
  certificateWorkspaceRoutes,
  loadWorkspace,
} from "../worker/routes/admin/certificate-workspace-routes";
import { renderWorkspaceCertificate } from "../worker/domain/certificates/workspace-pdf";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(`migrations/${name}`, "utf8"));
  sqlite.exec(`INSERT INTO trainings(id,name) VALUES('t1','Pelatihan Vokasi Industri Skilling Kopi'),('t2','Plate Welding');
  INSERT INTO training_materials(id,training_id,name,jp,sort_order) VALUES('m1','t1','Membuat Minuman Kopi',30,1),('m2','t1','Membersihkan Peralatan',10,2),('m3','t2','Pengelasan',40,1);
  INSERT INTO training_cohorts(id,training_id,name,start_date,end_date) VALUES('c1','t1','Angkatan 1','2026-11-23','2026-11-26'),('c2','t1','Angkatan 2','2026-12-01','2026-12-04'),('c3','t2','Angkatan 1','2026-10-12','2026-10-18');`);
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      return {
        bind(...values: unknown[]) {
          args = values;
          return this;
        },
        async first() {
          return sqlite.prepare(sql).get(...(args as [])) ?? null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...(args as [])) };
        },
        async run() {
          return {
            meta: { changes: sqlite.prepare(sql).run(...(args as [])).changes },
          };
        },
      };
    },
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      sqlite.exec("BEGIN");
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
  const api = new Hono<AppEnvironment>();
  api.use("*", async (c, next) => {
    c.set("adminSession", {
      id: "test",
      expiresAt: "2099-01-01",
      csrfTokenHash: await sha256("test"),
    });
    await next();
  });
  api.route("/settings", certificateWorkspaceRoutes);
  api.onError((e, c) =>
    c.json({ error: e.message }, e instanceof HttpError ? e.status : 500),
  );
  const env = { DB: db } as Env;
  const save = async (
    trainingId: string,
    cohortId: string,
    section: string,
    settings: unknown,
  ) =>
    api.request(
      "http://localhost/settings",
      {
        method: "PUT",
        headers: {
          Origin: "http://localhost",
          "Content-Type": "application/json",
          Cookie: "bdi_admin_csrf=test",
          "X-CSRF-Token": "test",
        },
        body: JSON.stringify({ trainingId, cohortId, section, settings }),
      },
      env,
    );
  return { sqlite, db, save, api, env };
}

describe("pengaturan sertifikat per pelatihan dan angkatan", () => {
  it("memakai nama, gelar, jabatan, dan NIP persis sesuai acuan pejabat", async () => {
    const f = fixture();
    const settings = await loadWorkspace(f.db, "t1", "c1");
    expect(settings.officials.bdi).toMatchObject({
      name: "Chairil Almy, S.T., M.Si., Ph.D",
      title: "KEPALA BALAI DIKLAT INDUSTRI MEDAN",
      nip: "197503212005021001",
    });
    expect(settings.officials.pusdiklat).toMatchObject({
      name: "Ronggolawe Sahuri",
      title: "KEPALA PUSDIKLAT SUMBER DAYA MANUSIA INDUSTRI",
      nip: "197110292003121003",
    });
    f.sqlite.close();
  });

  it("memperbarui data lama pejabat tanpa menghilangkan tanda tangan dan pengaturan lainnya", async () => {
    const f = fixture();
    const settings = await loadWorkspace(f.db, "t1", "c1");
    settings.officials.bdi = { name: "CHAIRIL ALMY, ST, MSi, PhD.", title: "Kepala Balai Diklat Industri Medan", nip: "salah", place: "Tempat tersimpan", signature: "bdi-signature" };
    settings.officials.pusdiklat = { name: "RONGGOLAWE SAHURI", title: "Kepala Pusdiklat", nip: "salah", place: "Tempat lain", signature: "pusdiklat-signature" };
    expect((await f.save("t1", "c1", "officials", settings)).status).toBe(200);
    const migration = readFileSync("migrations/0029_certificate_official_defaults.sql", "utf8");
    f.sqlite.exec(migration);
    const corrected = await loadWorkspace(f.db, "t1", "c1");
    expect(corrected.officials.bdi).toEqual({ name: "Chairil Almy, S.T., M.Si., Ph.D", title: "KEPALA BALAI DIKLAT INDUSTRI MEDAN", nip: "197503212005021001", place: "Tempat tersimpan", signature: "bdi-signature" });
    expect(corrected.officials.pusdiklat).toEqual({ name: "Ronggolawe Sahuri", title: "KEPALA PUSDIKLAT SUMBER DAYA MANUSIA INDUSTRI", nip: "197110292003121003", place: "Tempat lain", signature: "pusdiklat-signature" });
    expect(f.sqlite.prepare("SELECT signer_name,signer_title,signer_nip,signature_key FROM global_certificate_settings WHERE id=1").get()).toMatchObject({ signer_name: "Chairil Almy, S.T., M.Si., Ph.D", signer_title: "KEPALA BALAI DIKLAT INDUSTRI MEDAN", signer_nip: "197503212005021001", signature_key: "bdi-signature" });
    f.sqlite.exec(migration);
    expect((await loadWorkspace(f.db, "t1", "c1")).officials).toEqual(corrected.officials);
    corrected.officials.bdi.name = "Pejabat pengganti";
    expect((await f.save("t1", "c1", "officials", corrected)).status).toBe(200);
    expect((await loadWorkspace(f.db, "t1", "c1")).officials.bdi.name).toBe("Pejabat pengganti");
    f.sqlite.close();
  });

  it("menyimpan teks per angkatan, pilihan pejabat per pelatihan, terjemahan per materi", async () => {
    const f = fixture();
    const original = await loadWorkspace(f.db, "t1", "c1");
    expect(original.front.narrative).toContain("selama 40 jam");
    expect(original.front.narrative).not.toContain("Pelatihan Pelatihan");
    original.front.issueDate = "2020-01-01";
    original.front.narrative =
      "Keterangan pelatihan khusus [tanggal pelatihan]";
    original.front.separatePrint = true;
    original.front.printNarrative = "Keterangan cetak mencakup UKOM";
    expect((await f.save("t1", "c1", "front", original)).status).toBe(200);
    expect(original.training.digitalSigner).toBe("bdi");
    expect(original.training.printSigner).toBe("bdi");
    original.training.printSigner = "pusdiklat";
    expect((await f.save("t1", "c1", "officials", original)).status).toBe(200);
    original.materials[0]!.english = "Preparing Coffee";
    expect((await f.save("t1", "c1", "materials", original)).status).toBe(200);
    const one = await loadWorkspace(f.db, "t1", "c1"),
      two = await loadWorkspace(f.db, "t1", "c2"),
      other = await loadWorkspace(f.db, "t2", "c3");
    expect(one.front.narrative).toBe(
      "Keterangan pelatihan khusus [tanggal pelatihan]",
    );
    expect(one.front).not.toHaveProperty("printNarrative");
    expect(one.front.issueDate).toBe("2026-11-26");
    const persistedFront = f.sqlite
      .prepare(
        "SELECT payload FROM certificate_workspace_settings WHERE scope='cohort' AND reference_id='c1'",
      )
      .get()!;
    expect(JSON.parse(String(persistedFront.payload)).issueDate).toBe(
      "2026-11-26",
    );
    expect(two.front.narrative).toContain("Angkatan 2");
    expect(two.training.printSigner).toBe("pusdiklat");
    expect(two.materials[0]!.english).toBe("Preparing Coffee");
    expect(other.training.printSigner).toBe("bdi");
    expect(other.materials[0]!.english).toBe("");
    expect((await f.save("t2", "c1", "front", original)).status).toBe(422);
    const dates = f.sqlite
      .prepare("SELECT start_date,end_date FROM training_cohorts WHERE id='c1'")
      .get();
    expect(dates).toMatchObject({
      start_date: "2026-11-23",
      end_date: "2026-11-26",
    });
    f.sqlite.close();
  });
  it("menjaga format nomor saat menyimpan pilihan tanda tangan dari draf sebelumnya", async () => {
    const f = fixture(),
      draft = await loadWorkspace(f.db, "t1", "c1");
    const updated = structuredClone(draft);
    updated.training.certificateFormat = "TEST/[isi nomor]";
    expect((await f.save("t1", "c1", "training", updated)).status).toBe(200);
    expect((await f.save("t1", "c1", "officials", draft)).status).toBe(200);
    expect(
      (await loadWorkspace(f.db, "t1", "c1")).training.certificateFormat,
    ).toBe("TEST/[isi nomor]");
    f.sqlite.close();
  });
  it("membuat depan belakang digital dan cetak, termasuk tanda tangan basah dan materi Inggris", async () => {
    const f = fixture(),
      settings = await loadWorkspace(f.db, "t1", "c1");
    settings.officials.bdi.signature = "sign";
    settings.training.printSigner = "pusdiklat";
    settings.front.separatePrint = true;
    settings.front.printNarrative =
      "Pelatihan cetak 23 s.d. 28 November 2026 mencakup UKOM.";
    settings.materials[0]!.english = "Preparing Coffee";
    const photo = new Uint8Array(
      readFileSync("worker/assets/images/certificate-logo.png"),
    );
    const snapshot = {
      settings,
      data: {
        name: "PESERTA CONTOH",
        nik: "0123456789012345",
        birth_place: "Medan",
        birth_date: "2000-01-02",
        photo_key: "photo",
        certificate_number: "B/0001/BDI/2026",
      },
    };
    for (const digital of [true, false])
      for (const side of ["FRONT", "BACK"] as const) {
        const bytes = await renderWorkspaceCertificate(
          snapshot,
          side,
          digital,
          async () => photo,
          false,
        );
        const pdf = await PDFDocument.load(bytes);
        expect(pdf.getPageCount()).toBe(1);
        expect(pdf.getPage(0).getWidth()).toBe(842);
      }
    const bilingual = structuredClone(snapshot);
    bilingual.settings.materials = Array.from({ length: 11 }, (_, i) => ({
      id: String(i),
      name: "Menerapkan Prosedur Keamanan Pangan dan Keselamatan Kerja",
      english: "Applying Food Safety and Occupational Safety Procedures",
      jp: 4,
    }));
    await expect(
      renderWorkspaceCertificate(
        bilingual,
        "BACK",
        true,
        async () => photo,
        false,
      ),
    ).resolves.toBeInstanceOf(Uint8Array);
    settings.training.digitalSigner = "pusdiklat";
    await expect(
      renderWorkspaceCertificate(
        snapshot,
        "FRONT",
        true,
        async () => photo,
        false,
      ),
    ).rejects.toMatchObject({ code: "SIGNER_INCOMPLETE" });
    await expect(
      renderWorkspaceCertificate(
        snapshot,
        "FRONT",
        false,
        async () => photo,
        false,
      ),
    ).resolves.toBeInstanceOf(Uint8Array);
    f.sqlite.close();
  }, 15000);
});
import { app } from "../worker/index";

it("menyimpan pengaturan dan menerapkan koreksi nomor serta PDF melalui API admin", async () => {
  const f = fixture();
  f.sqlite
    .prepare(
      "INSERT INTO admins(id,name,username,password_hash,password_salt,password_iterations) VALUES('admin','Admin','admin','hash','salt',1)",
    )
    .run();
  f.sqlite
    .prepare(
      "INSERT INTO admin_sessions(id,admin_id,token_hash,csrf_token_hash,expires_at) VALUES('session','admin',?,?,'2099-01-01T00:00:00Z')",
    )
    .run(await sha256("session-token"), await sha256("test"));
  const profileIds = [crypto.randomUUID(), crypto.randomUUID()];
  for (const [i, id] of profileIds.entries())
    f.sqlite
      .prepare(
        "INSERT INTO participant_profiles(id,training_id,cohort_id,name,normalized_name,nik,birth_place,birth_date) VALUES(?,'t1','c1',?,?,?,'Medan','2000-01-01')",
      )
      .run(id, `Peserta ${i}`, `peserta ${i}`, `123456789012345${i}`);
  for (const m of ["m1", "m2"]) {
    f.sqlite
      .exec(`INSERT INTO question_banks(id,name) VALUES('bank-${m}','Bank');
      INSERT INTO training_sessions(id,name,slug,bank_id,question_count,duration_minutes,passing_score,training_start_date,training_end_date,training_id,material_id) VALUES('s-${m}','Tes','slug-${m}','bank-${m}',1,10,70,'2026-11-23','2026-11-26','t1','${m}');
      INSERT INTO batches(id,training_session_id,batch_number,batch_name,cohort_id) VALUES('b-${m}','s-${m}',1,'Angkatan 1','c1');`);
    for (const [i, id] of profileIds.entries()) {
      const participant = `p-${m}-${i}`;
      f.sqlite
        .prepare(
          "INSERT INTO participants(id,batch_id,name,normalized_name,profile_id) VALUES(?,?,'Peserta','peserta',?)",
        )
        .run(participant, `b-${m}`, id);
      f.sqlite
        .prepare(
          "INSERT INTO attempts(id,participant_id,batch_id,training_session_id,stage,attempt_number,started_at,deadline_at,submitted_at,status,score) VALUES(?,?,?,?,'POST',1,'2026-11-24T01:00:00Z','2026-11-24T02:00:00Z','2026-11-24T01:30:00Z','SUBMITTED',100)",
        )
        .run(crypto.randomUUID(), participant, `b-${m}`, `s-${m}`);
    }
  }
  f.sqlite
    .exec(`INSERT INTO attempts(id,participant_id,batch_id,training_session_id,stage,attempt_number,started_at,deadline_at,submitted_at,status,score)
    SELECT 'pre-' || id,participant_id,batch_id,training_session_id,'PRE',1,started_at,deadline_at,submitted_at,'SUBMITTED',100 FROM attempts WHERE stage='POST';
    UPDATE training_materials SET is_active=0 WHERE training_id='t1';
    INSERT INTO training_materials(id,training_id,name,jp,sort_order) VALUES('unused','t1','Materi baru tanpa tes angkatan ini',1,3);`);
  const objects = new Map<string, Uint8Array>();
  objects.set(
    "sign",
    new Uint8Array(readFileSync("worker/assets/images/certificate-logo.png")),
  );
  const env = {
    DB: f.db,
    QUESTION_IMAGES: {
      async get(key: string) {
        const bytes = objects.get(key);
        return bytes
          ? {
              body: new Response(bytes.slice().buffer).body,
              arrayBuffer: async () => bytes.slice().buffer,
              httpMetadata: { contentType: "image/png" },
            }
          : null;
      },
      async put(key: string, body: BodyInit) {
        objects.set(
          key,
          new Uint8Array(await new Response(body).arrayBuffer()),
        );
      },
      async delete(key: string) {
        objects.delete(key);
      },
    },
  } as unknown as Env;
  const headers = {
    Origin: "http://localhost",
    Cookie: "bdi_admin_session=session-token; bdi_admin_csrf=test",
    "X-CSRF-Token": "test",
    "Content-Type": "application/json",
  };
  const request = (path: string, body?: unknown) =>
    app.request(
      `http://localhost/api/admin/participants${path}`,
      body
        ? { method: "PUT", headers, body: JSON.stringify(body) }
        : { headers },
      env,
    );
  async function certificateStatuses() {
    const response = await request(
      "/certificates?year=2026&trainingId=t1&cohortId=c1",
    );
    expect(response.status).toBe(200);
    return (
      (await response.json()) as {
        certificates: Array<{
          participant_id: string;
          graduation_status: string;
        }>;
      }
    ).certificates;
  }
  expect(
    (await certificateStatuses()).map((row) => row.graduation_status),
  ).toEqual(["LULUS", "LULUS"]);
  expect(
    (
      await listResultSummaries(f.db, { trainingId: "t1", cohortId: "c1" })
    ).every((row) => row.result_status === "LULUS"),
  ).toBe(true);
  const evaluationParticipant = {
    id: profileIds[0]!,
    name: "Peserta 0",
    normalized_name: "peserta 0",
    nik: "1234567890123450",
    cohort_id: "c1",
    cohort_name: "Angkatan 1",
    training_id: "t1",
  };
  expect(
    await participantCompletedAllPostTests(f.db, evaluationParticipant),
  ).toMatchObject({ eligible: true, total: 2, completed: 2 });
  const setRequirements = (materialIds: string[]) =>
    request("/document-settings/requirements", {
      trainingId: "t1",
      cohortId: "c1",
      materialIds,
    });
  expect((await setRequirements([])).status).toBe(200);
  expect(
    (await certificateStatuses()).every(
      (row) => row.graduation_status === "REQUIREMENTS_UNCONFIGURED",
    ),
  ).toBe(true);
  expect(
    await participantCompletedAllPostTests(f.db, evaluationParticipant),
  ).toMatchObject({ eligible: false, total: 0 });
  const unsetPreview = await request(
    `/certificates/preview-participant/${profileIds[0]}?format=digital`,
  );
  expect(
    ((await unsetPreview.json()) as { error: { code: string } }).error.code,
  ).toBe("REQUIREMENTS_UNCONFIGURED");
  expect((await setRequirements(["m3"])).status).toBe(422);
  expect((await setRequirements(["m1", "m2", "unused"])).status).toBe(200);
  expect(
    (await certificateStatuses()).every(
      (row) => row.graduation_status === "BELUM_LULUS",
    ),
  ).toBe(true);
  expect(
    await participantCompletedAllPostTests(f.db, evaluationParticipant),
  ).toMatchObject({ eligible: false, total: 3, completed: 2 });
  expect(
    (await loadWorkspace(f.db, "t1", "c2")).requiredMaterialIds.sort(),
  ).toEqual(["m1", "m2"]);
  expect((await setRequirements(["m1", "m2"])).status).toBe(200);
  f.sqlite.exec(
    "INSERT INTO training_cohorts(id,training_id,name,start_date,end_date) VALUES('c4','t1','Angkatan 4','2026-12-10','2026-12-12')",
  );
  expect((await loadWorkspace(f.db, "t1", "c4")).requiredMaterialIds).toEqual([
    "unused",
  ]);
  // A high score in one session cannot conceal a failure in another session.
  f.sqlite.exec(
    "UPDATE attempts SET score=30 WHERE participant_id='p-m1-0' AND stage='POST'",
  );
  expect(
    (await certificateStatuses()).find(
      (row) => row.participant_id === profileIds[0],
    )?.graduation_status,
  ).toBe("BELUM_LULUS");
  expect(
    (
      await request(
        `/certificates/preview-participant/${profileIds[0]}?format=digital`,
      )
    ).status,
  ).toBe(409);
  expect(
    await participantCompletedAllPostTests(f.db, evaluationParticipant),
  ).toMatchObject({ eligible: true, total: 2, completed: 2 });
  // A remedial score at this session's own passing threshold restores eligibility.
  f.sqlite
    .exec(`INSERT INTO attempts(id,participant_id,batch_id,training_session_id,stage,attempt_number,started_at,deadline_at,submitted_at,status,score)
    SELECT 'rem-' || id,participant_id,batch_id,training_session_id,'REMEDIAL_1',2,started_at,deadline_at,submitted_at,'SUBMITTED',70 FROM attempts WHERE participant_id='p-m1-0' AND stage='POST'`);
  expect(
    (await certificateStatuses()).find(
      (row) => row.participant_id === profileIds[0],
    )?.graduation_status,
  ).toBe("LULUS");
  f.sqlite.exec(
    "UPDATE training_sessions SET passing_score=90 WHERE id='s-m1'",
  );
  expect(
    (await certificateStatuses()).find(
      (row) => row.participant_id === profileIds[0],
    )?.graduation_status,
  ).toBe("BELUM_LULUS");
  f.sqlite.exec(
    "UPDATE training_sessions SET passing_score=70 WHERE id='s-m1'",
  );
  const targets = await request(
    "/certificates/numbering-targets?year=2026&trainingId=t1&cohortId=c1",
  );
  expect(
    ((await targets.json()) as { certificates: unknown[] }).certificates,
  ).toHaveLength(2);
  const settings = await loadWorkspace(f.db, "t1", "c1");
  settings.officials.bdi.signature = "sign";
  expect((await f.save("t1", "c1", "officials", settings)).status).toBe(200);
  const preview = await request(
    `/certificates/preview-participant/${profileIds[0]}?format=digital`,
  );
  expect(preview.status).toBe(200);
  expect(
    f.sqlite
      .prepare("SELECT COUNT(*) count FROM certificate_issue_snapshots")
      .get()?.count,
  ).toBe(0);
  const first = {
    participantId: profileIds[0],
    certificateNumber: "TEST/0001",
    completionLetterNumber: "SURAT/0001",
  };
  expect(
    (await request("/document-numbers/bulk", { entries: [first] })).status,
  ).toBe(200);
  expect(
    (
      await request("/document-numbers/bulk", {
        entries: [{ ...first, certificateNumber: "CHANGED" }],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request("/document-numbers/bulk", {
        entries: [
          { participantId: profileIds[1], certificateNumber: "TEST/0001" },
        ],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request("/document-numbers/bulk", {
        entries: [
          { participantId: profileIds[1], certificateNumber: "TEST/0002" },
        ],
      })
    ).status,
  ).toBe(200);
  const archived = await PDFDocument.create();
  archived.addPage([842, 595]);
  const archivedBytes = await archived.save();
  objects.set("old-front", archivedBytes);
  objects.set("old-back", archivedBytes);
  f.sqlite
    .prepare(
      "UPDATE certificates SET pdf_key='old-front',back_pdf_key='old-back' WHERE participant_profile_id=?",
    )
    .run(profileIds[1]!);
  const oldCertificate = f.sqlite
    .prepare("SELECT id FROM certificates WHERE participant_profile_id=?")
    .get(profileIds[1]!)!;
  const oldDownload = await request(
    `/certificates/${oldCertificate.id}/download`,
  );
  expect(oldDownload.status).toBe(200);
  expect(
    (await PDFDocument.load(await oldDownload.arrayBuffer())).getPageCount(),
  ).toBe(2);
  const cert = f.sqlite
    .prepare("SELECT id FROM certificates WHERE participant_profile_id=?")
    .get(profileIds[0]!)!;
  const plan = await app.request(
    "http://localhost/api/admin/participants/certificates/download-plan",
    { method: "POST", headers, body: JSON.stringify({ trainingId: "t1", cohortId: "c1" }) },
    env,
  );
  expect(plan.status).toBe(200);
  expect(await plan.json()).toEqual({
    participantIds: profileIds,
    participants: [
      { id: profileIds[0], name: "PESERTA 0", certificateId: cert.id },
      { id: profileIds[1], name: "PESERTA 1", certificateId: oldCertificate.id },
    ],
  });
  const download = await request(
    `/certificates/${cert.id}/download?format=digital`,
  );
  expect(download.status).toBe(200);
  expect(
    (await PDFDocument.load(await download.arrayBuffer())).getPageCount(),
  ).toBe(2);
  const frozen = f.sqlite
    .prepare(
      "SELECT payload FROM certificate_issue_snapshots WHERE certificate_id=?",
    )
    .get(cert.id as string)!.payload;
  settings.front.narrative =
    "Kalimat baru setelah penerbitan [tanggal pelatihan]";
  expect((await f.save("t1", "c1", "front", settings)).status).toBe(200);
  expect(
    (await request(`/certificates/${cert.id}/download?format=print`)).status,
  ).toBe(200);
  expect(
    f.sqlite
      .prepare(
        "SELECT payload FROM certificate_issue_snapshots WHERE certificate_id=?",
      )
      .get(cert.id as string)!.payload,
  ).toBe(frozen);
  const letter = await request(`/completion-letters/${profileIds[0]}/download`);
  expect(letter.status).toBe(200);
  const letterBytes = new Uint8Array(await letter.arrayBuffer());
  f.sqlite.exec("UPDATE global_certificate_settings SET signer_name='Changed'");
  expect(
    new Uint8Array(
      await (
        await request(`/completion-letters/${profileIds[0]}/download`)
      ).arrayBuffer(),
    ),
  ).toEqual(letterBytes);
  // Saving a numbering dialog is independent of applying it to the cohort.
  const saveNumbering = (
    kind: "certificate" | "letter",
    format: string,
    start: string,
  ) =>
    request("/document-settings/numbering", {
      trainingId: "t1",
      cohortId: "c1",
      kind,
      format,
      start,
    });
  const apply = (kind: "certificate" | "letter") =>
    app.request(
      "http://localhost/api/admin/participants/document-settings/apply",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          trainingId: "t1",
          cohortId: "c1",
          kind,
          sortName: "asc",
        }),
      },
      env,
    );
  expect((await apply("certificate")).status).toBe(200);
  expect(
    f.sqlite
      .prepare("SELECT certificate_number FROM certificates WHERE id=?")
      .get(cert.id as string)?.certificate_number,
  ).toBe("TEST/0001");
  expect(
    (await saveNumbering("certificate", "TEST/[isi nomor]", "0002")).status,
  ).toBe(200);
  expect(
    f.sqlite
      .prepare("SELECT certificate_number FROM certificates WHERE id=?")
      .get(cert.id as string)?.certificate_number,
  ).toBe("TEST/0001");
  expect(
    (await loadWorkspace(f.db, "t1", "c1")).numbering.certificateStart,
  ).toBe("0002");
  expect((await apply("certificate")).status).toBe(200);
  expect(
    f.sqlite
      .prepare("SELECT certificate_number FROM certificates WHERE id=?")
      .get(cert.id as string)?.certificate_number,
  ).toBe("TEST/0002");
  expect(
    f.sqlite
      .prepare("SELECT certificate_number,pdf_key FROM certificates WHERE id=?")
      .get(oldCertificate.id as string),
  ).toMatchObject({ certificate_number: "TEST/0003", pdf_key: null });
  expect(
    f.sqlite
      .prepare(
        "SELECT payload FROM certificate_issue_snapshots WHERE certificate_id=?",
      )
      .get(cert.id as string),
  ).toBeUndefined();
  expect(
    (await request(`/certificates/${cert.id}/download?format=digital`)).status,
  ).toBe(200);
  const correctedSnapshot = JSON.parse(
    String(
      f.sqlite
        .prepare(
          "SELECT payload FROM certificate_issue_snapshots WHERE certificate_id=?",
        )
        .get(cert.id as string)!.payload,
    ),
  );
  expect(correctedSnapshot.data.certificate_number).toBe("TEST/0002");
  expect(correctedSnapshot.settings.front.narrative).toBe(
    settings.front.narrative,
  );
  expect(
    (await saveNumbering("letter", "SURAT/[isi nomor]", "0088")).status,
  ).toBe(200);
  expect((await apply("letter")).status).toBe(200);
  expect(
    f.sqlite
      .prepare(
        "SELECT completion_letter_number,pdf_key FROM completion_letters WHERE participant_profile_id=?",
      )
      .get(profileIds[0]!),
  ).toMatchObject({ completion_letter_number: "SURAT/0088", pdf_key: null });
  const updatedLetter = await request(
    `/completion-letters/${profileIds[0]}/download`,
  );
  expect(updatedLetter.status).toBe(200);
  expect(new Uint8Array(await updatedLetter.arrayBuffer())).not.toEqual(
    letterBytes,
  );
  const outsider = crypto.randomUUID();
  f.sqlite
    .prepare(
      "INSERT INTO participant_profiles(id,training_id,cohort_id,name,normalized_name,nik,birth_place,birth_date) VALUES(?,'t1','c2','Outside','outside','9999999999999999','Medan','2000-01-01')",
    )
    .run(outsider);
  f.sqlite
    .prepare(
      "INSERT INTO certificates(id,participant_profile_id,training_id,cohort_id,certificate_number,issued_at) VALUES(?,?,'t1','c2','EXT/0999','2026-12-04')",
    )
    .run(crypto.randomUUID(), outsider);
  expect(
    (await saveNumbering("certificate", "EXT/[isi nomor]", "0999")).status,
  ).toBe(200);
  expect((await apply("certificate")).status).toBe(409);
  expect(
    f.sqlite
      .prepare("SELECT certificate_number FROM certificates WHERE id=?")
      .get(cert.id as string)?.certificate_number,
  ).toBe("TEST/0002");
  expect(
    f.sqlite
      .prepare(
        "SELECT payload FROM certificate_issue_snapshots WHERE certificate_id=?",
      )
      .get(cert.id as string),
  ).toBeDefined();
  f.sqlite.close();
}, 15000);

describe("tanggal otomatis sertifikat digital dan cetak", () => {
  it("memakai satu keterangan dengan akhir digital dua hari kalender sebelum akhir angkatan", async () => {
    const f = fixture(),
      settings = await loadWorkspace(f.db, "t1", "c1");
    expect(settings.front.narrative).toContain("[tanggal pelatihan]");
    const digital = certificateNarrative(
      settings.front,
      "2026-11-23",
      "2026-11-26",
      true,
    );
    const print = certificateNarrative(
      settings.front,
      "2026-11-23",
      "2026-11-26",
      false,
    );
    expect(digital).toContain("23 s.d. 24 November 2026");
    expect(print).toContain("23 s.d. 26 November 2026");
    expect(digital.replace("23 s.d. 24 November 2026", "DATES")).toBe(
      print.replace("23 s.d. 26 November 2026", "DATES"),
    );
    // The form displays real cohort dates and still saves an automatic range.
    settings.front.narrative = print.replace(
      "di Balai Diklat Industri Medan.",
      "di Lokasi Pelatihan Contoh.",
    );
    expect(settings.front.narrative).not.toContain("[tanggal pelatihan]");
    expect((await f.save("t1", "c1", "front", settings)).status).toBe(200);
    const reloaded = await loadWorkspace(f.db, "t1", "c1");
    expect(reloaded.front.narrative).toContain("[tanggal pelatihan]");
    expect(
      certificateNarrative(reloaded.front, "2026-11-23", "2026-11-26", true),
    ).toContain("23 s.d. 24 November 2026 di Lokasi Pelatihan Contoh.");
    expect(
      certificateNarrative(reloaded.front, "2026-11-23", "2026-11-26", false),
    ).toContain("23 s.d. 26 November 2026 di Lokasi Pelatihan Contoh.");
    f.sqlite.close();
  });
  it("menghitung kalender melewati bulan, tahun, dan tahun kabisat", () => {
    expect(
      certificateTrainingDates("2026-12-28", "2027-01-02", true).label,
    ).toBe("28 s.d. 31 Desember 2026");
    expect(
      certificateTrainingDates("2028-02-25", "2028-03-02", true).label,
    ).toBe("25 s.d. 29 Februari 2028");
    expect(
      certificateTrainingDates("2026-10-19", "2026-10-21", true).label,
    ).toBe("19 Oktober 2026");
    expect(() =>
      certificateTrainingDates("2026-10-19", "2026-10-20", true),
    ).toThrow("sebelum tanggal mulai");
  });
  it("mengubah rentang lama menjadi tanggal otomatis dan mempertahankan arsip yang sudah terbit", () => {
    expect(
      automaticCertificateNarrative(
        "Mulai tanggal 19 s.d. 23 Oktober 2026 di Medan.",
        "2026-10-19",
        "2026-10-23",
      ),
    ).toBe("Mulai tanggal [tanggal pelatihan] di Medan.");
    const legacy = {
      declaration: "Dasar",
      narrative: "Isi arsip digital",
      separatePrint: true,
      printNarrative: "Isi arsip cetak",
      issueDate: "2026-10-23",
    };
    expect(
      certificateNarrative(legacy, "2026-10-19", "2026-10-23", false),
    ).toBe("Isi arsip cetak");
  });
});
