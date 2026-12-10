import {
  PDFDocument,
  rgb,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  type PDFFont,
  type PDFImage,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { WorkspaceSettings } from "./workspace-types";
import { dateLabel, certificateNarrative } from "./workspace-types";
import { HttpError } from "../../http/errors";
import { certificateTemplate as template } from "./template-layout";
import { cleanParticipantName } from "../participants/normalize-name";
import frontBackground from "../../assets/images/certificate-front.png?inline";
import backBackground from "../../assets/images/certificate-back.png?inline";
import logo from "../../assets/images/certificate-logo.png?inline";
import arialRegular from "../../assets/fonts/CertificateArial-Regular.ttf?inline";
import arialBold from "../../assets/fonts/CertificateArial-Bold.ttf?inline";
import arialItalic from "../../assets/fonts/CertificateArial-Italic.ttf?inline";
import corsivaFont from "../../assets/fonts/CertificateCorsiva.ttf?inline";

export type CertificateSnapshot = {
  data: Record<string, unknown>;
  settings: WorkspaceSettings;
};
function dataBytes(uri: string) {
  return Uint8Array.from(atob(uri.split(",")[1]!), (c) => c.charCodeAt(0));
}
function printable(font: PDFFont, value: string) {
  return Array.from(value)
    .map((c) => {
      try {
        font.encodeText(c);
        return c;
      } catch {
        return "-";
      }
    })
    .join("");
}
export function wrapCertificateText(
  font: PDFFont,
  value: string,
  size: number,
  width: number,
) {
  const lines: string[] = [];
  for (const paragraph of value.split("\n")) {
    let line = "";
    for (const word of printable(font, paragraph).split(/\s+/)) {
      if (font.widthOfTextAtSize(word, size) > width)
        throw new HttpError(
          422,
          "CERTIFICATE_TEXT_OVERFLOW",
          "Ada kata terlalu panjang. Pisahkan kata tersebut di pengaturan sertifikat.",
        );
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}
export async function renderWorkspaceCertificate(
  snapshot: CertificateSnapshot,
  side: "FRONT" | "BACK",
  digital: boolean,
  imageBytes: (key: string) => Promise<Uint8Array | null>,
  preview: boolean,
) {
  const { data: d, settings: s } = snapshot;
  let narrative: string;
  try {
    narrative = certificateNarrative(
      s.front,
      String(d.start_date ?? s.cohortDates?.start ?? ""),
      String(d.end_date ?? s.cohortDates?.end ?? ""),
      digital,
    );
  } catch (error) {
    throw new HttpError(
      422,
      "CERTIFICATE_DATES_INVALID",
      error instanceof Error ? error.message : "Tanggal angkatan tidak valid.",
    );
  }
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // These font files are already reduced to the supported character set.
  // Subsetting them again with fontkit drops visible Arial glyphs in the PDF.
  const regular = await pdf.embedFont(dataBytes(arialRegular), {
    subset: false,
  });
  const bold = await pdf.embedFont(dataBytes(arialBold), { subset: false });
  const italic = await pdf.embedFont(dataBytes(arialItalic), { subset: false });
  const corsiva = await pdf.embedFont(dataBytes(corsivaFont), { subset: false });
  const page = pdf.addPage([template.page.width, template.page.height]);
  const draw = (
    text: string,
    x: number,
    y: number,
    size: number,
    font = regular,
    center = false,
  ) => {
    const clean = printable(font, text);
    page.drawText(clean, {
      x: x - (center ? font.widthOfTextAtSize(clean, size) / 2 : 0),
      y,
      size,
      font,
      color: rgb(0, 0, 0),
    });
  };
  const fitted = (
    text: string,
    x: number,
    y: number,
    size: number,
    width: number,
    font = regular,
    center = false,
  ) => {
    const clean = printable(font, text);
    const actual = Math.min(
      size,
      (size * width) / Math.max(font.widthOfTextAtSize(clean, size), 1),
    );
    if (actual < 8)
      throw new HttpError(
        422,
        "CERTIFICATE_TEXT_OVERFLOW",
        "Identitas atau nomor terlalu panjang untuk area sertifikat.",
      );
    draw(clean, x, y, actual, font, center);
    return actual;
  };
  const paragraph = (
    text: string,
    layout: {
      x: number;
      y: number;
      width: number;
      leading: number;
      maxHeight: number;
    },
  ) => {
    const size = 12;
    const paragraphs = text.split("\n");
    const groups = paragraphs.map((value) =>
      wrapCertificateText(regular, value, size, layout.width),
    );
    const count = groups.reduce((sum, lines) => sum + lines.length, 0);
    if (count * layout.leading > layout.maxHeight)
      throw new HttpError(
        422,
        "CERTIFICATE_TEXT_OVERFLOW",
        "Teks sertifikat terlalu panjang untuk area cetak. Ringkas teks di pengaturan Halaman Depan.",
      );
    let y = layout.y;
    for (const lines of groups)
      for (const [index, line] of lines.entries()) {
        const words = line.split(" ");
        if (index === lines.length - 1 || words.length < 2)
          draw(line, layout.x, y, size);
        else {
          const wordsWidth = words.reduce(
            (sum, word) => sum + regular.widthOfTextAtSize(word, size),
            0,
          );
          const space = (layout.width - wordsWidth) / (words.length - 1);
          let x = layout.x;
          for (const word of words) {
            draw(word, x, y, size);
            x += regular.widthOfTextAtSize(word, size) + space;
          }
        }
        y -= layout.leading;
      }
  };
  async function image(key: string | null) {
    if (!key) return null;
    const bytes = await imageBytes(key);
    if (!bytes) return null;
    return bytes[0] === 137 ? pdf.embedPng(bytes) : pdf.embedJpg(bytes);
  }
  type ImageBox = { x: number; y: number; width: number; height: number };
  function contained(img: PDFImage, box: ImageBox) {
    const scale = Math.min(box.width / img.width, box.height / img.height);
    const width = img.width * scale,
      height = img.height * scale;
    page.drawImage(img, {
      x: box.x + (box.width - width) / 2,
      y: box.y + (box.height - height) / 2,
      width,
      height,
    });
  }
  function photoCover(img: PDFImage, box: ImageBox) {
    const scale = Math.max(box.width / img.width, box.height / img.height);
    const width = img.width * scale,
      height = img.height * scale;
    page.pushOperators(
      pushGraphicsState(),
      rectangle(box.x, box.y, box.width, box.height),
      clip(),
      endPath(),
    );
    page.drawImage(img, {
      x: box.x + (box.width - width) / 2,
      y: box.y + (box.height - height) / 2,
      width,
      height,
    });
    page.pushOperators(popGraphicsState());
  }
  if (digital) {
    const background = await pdf.embedPng(
      dataBytes(side === "FRONT" ? frontBackground : backBackground),
    );
    page.drawImage(background, template.background);
  }
  const signerKind =
    side === "BACK"
      ? "bdi"
      : digital
        ? s.training.digitalSigner
        : s.training.printSigner;
  const signer = s.officials[signerKind],
    wet = !digital && signerKind === "pusdiklat";
  if (
    !preview &&
    (!signer.name.trim() ||
      !signer.title.trim() ||
      !signer.nip.trim() ||
      !signer.place.trim() ||
      (!wet && !signer.signature))
  )
    throw new HttpError(
      409,
      "SIGNER_INCOMPLETE",
      "Lengkapi identitas dan foto tanda tangan pejabat yang dipilih.",
    );
  const signerBlock = async (
    layout: typeof template.front.signer | typeof template.back.signer,
    shift = 0,
  ) => {
    fitted(
      `${signer.place}, ${dateLabel(s.front.issueDate)}`,
      layout.dateCenter,
      layout.dateY - shift,
      layout.size,
      340,
      regular,
      true,
    );
    fitted(
      signerKind === "bdi" ? signer.title.toUpperCase() : signer.title,
      layout.center,
      layout.titleY - shift,
      layout.size,
      side === "FRONT" ? 340 : 418,
      bold,
      true,
    );
    if (!wet) {
      const sign = await image(signer.signature);
      if (sign)
        contained(sign, { ...layout.signature, y: layout.signature.y - shift });
      else if (preview)
        draw(
          "Foto tanda tangan belum diisi",
          layout.center,
          layout.signature.y + 22 - shift,
          9,
          regular,
          true,
        );
    }
    const nameSize = fitted(
      signer.name,
      layout.center,
      layout.nameY - shift,
      layout.size,
      340,
      bold,
      true,
    );
    const nameWidth = bold.widthOfTextAtSize(
      printable(bold, signer.name),
      nameSize,
    );
    if (signer.name)
      page.drawLine({
        start: {
          x: layout.center - nameWidth / 2,
          y: layout.nameY - shift - 1.71,
        },
        end: {
          x: layout.center + nameWidth / 2,
          y: layout.nameY - shift - 1.71,
        },
        thickness: 1.2,
      });
    fitted(
      `NIP ${signer.nip}`,
      layout.center,
      layout.nipY - shift,
      layout.size,
      340,
      bold,
      true,
    );
  };
  if (side === "FRONT") {
    const l = template.front;
    if (digital) {
      page.drawImage(await pdf.embedPng(dataBytes(logo)), template.logo);
      page.drawText("Sertifikat", {
        x: template.title.x,
        y: template.title.y,
        size: template.title.size,
        font: corsiva,
        color: rgb(
          ((template.title.color >> 16) & 255) / 255,
          ((template.title.color >> 8) & 255) / 255,
          (template.title.color & 255) / 255,
        ),
      });
    }
    draw("NOMOR :", l.numberLabel.x, l.numberLabel.y, 12.24);
    fitted(
      String(d.certificate_number || "Nomor sertifikat belum diisi"),
      l.number.x,
      l.number.y,
      12.24,
      l.number.width,
    );
    paragraph(s.front.declaration, l.declaration);
    const values = [
      cleanParticipantName(String(d.name || "")),
      [d.birth_place, d.birth_date ? dateLabel(String(d.birth_date)) : ""]
        .filter(Boolean)
        .join(", "),
      String(d.nik || ""),
    ];
    ["Nama", "Tempat, Tanggal Lahir", "NIK"].forEach((label, i) => {
      const y = l.identity.baselines[i]!;
      draw(label, l.identity.labelX, y, 12.24);
      draw(":", l.identity.colonX, y, 12.24);
      if (i === 0)
        fitted(
          values[i]!,
          l.name.x,
          l.name.y,
          l.name.size,
          l.identity.width,
          corsiva,
        );
      else fitted(values[i]!, l.identity.valueX, y, 12.24, l.identity.width);
    });
    draw(
      "TELAH MENGIKUTI",
      l.heading.center,
      l.heading.y,
      l.heading.size,
      bold,
      true,
    );
    paragraph(narrative, l.narrative);
    const photo = await image(d.photo_key ? String(d.photo_key) : null);
    if (photo) photoCover(photo, l.photo);
    await signerBlock(l.signer);
  } else {
    const l = template.back,
      t = l.table;
    draw(
      "MATERI DIKLAT",
      l.heading.center,
      l.heading.y,
      l.heading.size,
      bold,
      true,
    );
    const columns = {
      number: t.x + t.columns[0],
      material: t.x + t.columns[0] + t.columns[1],
      right: t.x + t.columns.reduce((sum, width) => sum + width, 0),
    };
    function tableLayout(size: number) {
      const leading = (t.leading * size) / t.fontSize;
      const rows = s.materials.map((m) => {
        const english = m.english.trim();
        const translation = english
          ? english.startsWith("(") && english.endsWith(")")
            ? english
            : `(${english})`
          : "";
        return {
          m,
          ind: wrapCertificateText(
            regular,
            m.name,
            size,
            t.columns[1] - t.textInset * 2,
          ),
          eng: translation
            ? wrapCertificateText(
                italic,
                translation,
                size,
                t.columns[1] - t.textInset * 2,
              )
            : [],
        };
      });
      const minimums = rows.map((r) =>
        Math.max(size + 4, (r.ind.length + r.eng.length) * leading + 2.5),
      );
      const heights = minimums.map((height) => Math.max(t.rowHeight, height));
      const available = t.maxBottom - t.top - t.totalHeight;
      const minimum = minimums.reduce((sum, height) => sum + height, 0),
        desired = heights.reduce((sum, height) => sum + height, 0);
      if (minimum > available) return null;
      if (desired > available) {
        const ratio = (available - minimum) / (desired - minimum);
        for (let i = 0; i < heights.length; i++)
          heights[i] = minimums[i]! + (heights[i]! - minimums[i]!) * ratio;
      }
      return { size, leading, rows, heights };
    }
    const layout = [t.fontSize, 10, 9, 8]
      .map(tableLayout)
      .find((value) => value !== null);
    if (!layout)
      throw new HttpError(
        422,
        "CERTIFICATE_TABLE_OVERFLOW",
        "Daftar materi melebihi halaman belakang. Ringkas nama atau terjemahan materi sebelum menerbitkan.",
      );
    const { size, leading, rows, heights } = layout;
    const rule = (x1: number, top1: number, x2: number, top2: number) =>
      page.drawLine({
        start: { x: x1, y: template.page.height - top1 },
        end: { x: x2, y: template.page.height - top2 },
        thickness: t.stroke,
      });
    let top: number = t.top;
    rule(t.x, top, columns.right, top);
    rows.forEach((row, i) => {
      const height = heights[i]!,
        baseline = template.page.height - top - height / 2 - size * 0.2565;
      draw(
        String(i + 1),
        (t.x + columns.number) / 2,
        baseline,
        size,
        regular,
        true,
      );
      draw(
        `${row.m.jp} JPL`,
        (columns.material + columns.right) / 2,
        baseline,
        size,
        regular,
        true,
      );
      const first =
        template.page.height -
        top -
        height / 2 -
        size * 0.26377 +
        ((row.ind.length + row.eng.length - 1) * leading) / 2;
      row.ind.forEach((line, k) =>
        draw(line, columns.number + t.textInset, first - k * leading, size),
      );
      row.eng.forEach((line, k) =>
        draw(
          line,
          columns.number + t.textInset,
          first - (row.ind.length + k) * leading,
          size,
          italic,
        ),
      );
      top += height;
      rule(t.x, top, columns.right, top);
    });
    const totalBaseline =
      template.page.height - top - t.totalHeight / 2 - size * 0.2565;
    draw(
      "TOTAL",
      (t.x + columns.material) / 2,
      totalBaseline,
      size,
      bold,
      true,
    );
    draw(
      `${s.materials.reduce((sum, m) => sum + m.jp, 0)} JPL`,
      (columns.material + columns.right) / 2,
      totalBaseline,
      size,
      bold,
      true,
    );
    const bodyBottom = top;
    top += t.totalHeight;
    rule(t.x, top, columns.right, top);
    for (const x of [t.x, columns.material, columns.right])
      rule(x, t.top, x, top);
    rule(columns.number, t.top, columns.number, bodyBottom);
    await signerBlock(l.signer, top - t.referenceBottom);
  }
  return pdf.save();
}
