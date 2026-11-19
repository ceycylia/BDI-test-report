import { describe, expect, it } from "vitest";
import masterMigration from "../migrations/0003_training_participants_certificates.sql?raw";
import identityMigration from "../migrations/0004_participant_exam_identity.sql?raw";
import softDeleteMigration from "../migrations/0005_soft_delete_trainings.sql?raw";
import materialUnitCodeMigration from "../migrations/0020_add_training_material_unit_code.sql?raw";
import fundingSourceMigration from "../migrations/0023_add_cohort_funding_source.sql?raw";
import postFollowsPreMigration from "../migrations/0025_post_follows_pre.sql?raw";

describe("relasi master data", () => {
  it("mengikat materi ke pelatihan dan satu bank aktif ke satu materi", () => {
    expect(masterMigration).toContain("FOREIGN KEY (training_id) REFERENCES trainings(id)");
    expect(masterMigration).toMatch(/CREATE UNIQUE INDEX one_active_bank_per_material[\s\S]*WHERE is_active = 1/iu);
  });

  it("menambahkan kode unit materi sebagai kolom opsional", () => {
    expect(materialUnitCodeMigration).toContain(
      "ALTER TABLE training_materials ADD COLUMN unit_code TEXT"
    );
    expect(materialUnitCodeMigration).not.toMatch(/unit_code\s+TEXT\s+NOT NULL/iu);
  });

  it("mencegah NIK ganda dalam angkatan tetapi mengizinkan nama yang sama", () => {
    expect(masterMigration).toContain("UNIQUE (cohort_id, nik)");
    expect(identityMigration).toContain("UNIQUE (profile_id, batch_id)");
    expect(identityMigration).not.toContain("UNIQUE (batch_id, normalized_name)");
  });

  it("menghapus pelatihan secara logis agar data historis tetap utuh", () => {
    expect(softDeleteMigration).toContain("is_deleted INTEGER NOT NULL DEFAULT 0");
    expect(softDeleteMigration).not.toContain("DELETE FROM trainings");
  });
});

describe("sumber pembiayaan angkatan", () => {
  it("menetapkan data lama sebagai Rupiah Murni dan membatasi nilai sumber", () => {
    expect(fundingSourceMigration).toContain("DEFAULT 'RUPIAH_MURNI'");
    expect(fundingSourceMigration).toContain("funding_source IN ('RUPIAH_MURNI', 'PNBP')");
  });

  it("mengizinkan nama angkatan yang sama pada sumber berbeda", () => {
    expect(fundingSourceMigration).toContain("DROP INDEX IF EXISTS uq_training_cohorts_name_year");
    expect(fundingSourceMigration).toMatch(/CREATE UNIQUE INDEX uq_training_cohorts_name_year_funding[\s\S]*funding_source/iu);
  });
});

describe("jadwal Post-Test mengikuti Pre-Test", () => {
  it("menyimpan mode mengikuti tanpa mengubah jadwal tes lama", () => {
    expect(postFollowsPreMigration).toContain("post_follows_pre INTEGER NOT NULL DEFAULT 0");
    expect(postFollowsPreMigration).not.toMatch(/UPDATE\s+training_sessions/iu);
  });
});

describe("riwayat reset dan sertifikat", () => {
  it("menyimpan attempt reset beserta admin, waktu, dan alasan", () => {
    expect(masterMigration).toContain("reset_by_admin_id TEXT");
    expect(masterMigration).toContain("reset_at TEXT");
    expect(masterMigration).toContain("reset_reason TEXT");
    expect(masterMigration).toContain("status = 'RESET'");
  });

  it("mengikat sertifikat ke profil, pelatihan, dan angkatan", () => {
    expect(masterMigration).toContain("FOREIGN KEY (participant_profile_id) REFERENCES participant_profiles(id)");
    expect(masterMigration).toContain("FOREIGN KEY (training_id) REFERENCES trainings(id)");
    expect(masterMigration).toContain("FOREIGN KEY (cohort_id) REFERENCES training_cohorts(id)");
  });
});
