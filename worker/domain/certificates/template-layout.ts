// Measurements in PDF points from the revised PowerPoint reference (842 × 595).
const centimeter = 72 / 2.54;

export const certificateTemplate = {
  page: { width: 842, height: 595 },
  background: { x: -0.06745, y: -1.1999, width: 843.25, height: 596.16 },
  logo: { x: 89.495, y: 477.48, width: 144.53, height: 44.041 },
  title: { x: 317.5, y: 483.36, size: 60.72, color: 0xe39a3b },
  front: {
    numberLabel: { x: 276.38, y: 439.22 },
    number: { x: 347.35, y: 438.96, width: 322.678 },
    declaration: {
      x: 57.792,
      y: 411.84,
      width: 729.439,
      leading: 16.04,
      maxHeight: 49,
    },
    identity: {
      labelX: 146.47,
      colonX: 298.97,
      valueX: 316.49,
      baselines: [348.38, 331.15, 313.94],
      width: 408.108,
    },
    name: { x: 317.62, y: 348.79, size: 18 },
    heading: { center: 421.1925, y: 286.15, size: 16.44 },
    narrative: {
      x: 57.792,
      y: 261.22,
      width: 735.651,
      leading: 15,
      maxHeight: 75,
    },
    // Shared photo position for digital and print, below the signer's title.
    photo: { x: 420.12 + centimeter / 2, y: 36.86 - centimeter / 2, width: 80.16, height: 105.72 },
    signer: {
      center: 628.73,
      dateCenter: 630.617,
      size: 12.24,
      dateY: 180.1 - centimeter,
      titleY: 162.58 - centimeter,
      nameY: 72.408 - centimeter / 2,
      nipY: 58.152 - centimeter / 2,
      signature: { x: 554.28, y: 79.2 - centimeter / 2, width: 150.48, height: 55.44 },
    },
  },
  back: {
    heading: { center: 421.1955, y: 501.36, size: 16.08 },
    table: {
      x: 84.454,
      top: 105.5,
      columns: [29.401, 564.385, 85.222],
      rowHeight: 31.86985,
      totalHeight: 13.862,
      referenceBottom: 362.2935,
      maxBottom: 453,
      fontSize: 11.04,
      leading: 11.16,
      stroke: 0.4875,
      textInset: 2.115,
    },
    signer: {
      center: 623.2825,
      dateCenter: 623.9805,
      size: 11.04,
      dateY: 208.94,
      titleY: 194.28,
      nameY: 129.5,
      nipY: 116.23,
      signature: { x: 555.36, y: 134.04, width: 150.48, height: 55.44 },
    },
  },
} as const;
