// Ugyanezek a kulcsok: server-api/office.php EXAM_TYPES és electron/exam-pdf.cjs
export const EXAM_TYPES = {
  sofor: { label: 'Sofőr', practical: true },
  ov_flotta: { label: 'Operatív vezető – Flottakezelő', practical: false },
  ov_vizsga: { label: 'Operatív vezető – Vizsga és betanítás', practical: true },
  ov_ellenor: { label: 'Operatív vezető – Belsőellenőr', practical: true },
};

export const examPassed = (exam) => Boolean(exam.theory_passed) && exam.practical_passed !== 0;
