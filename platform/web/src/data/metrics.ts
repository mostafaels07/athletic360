// Test catalogue. Units follow the sample report; "better" says which direction is improvement.
export interface Metric {
  key: string;
  en: string;
  ar: string;
  unit: string;
  better: 'higher' | 'lower';
  decimals: number;
  group: 'speed' | 'power' | 'agility' | 'balance' | 'strength' | 'mobility' | 'growth' | 'reaction';
  device?: string;
}

export const METRICS: Metric[] = [
  { key: 'sprint10', en: '10 m sprint', ar: 'عدو 10 م', unit: 's', better: 'lower', decimals: 2, group: 'speed', device: 'Timing gates' },
  { key: 'sprint20', en: '20 m sprint', ar: 'عدو 20 م', unit: 's', better: 'lower', decimals: 2, group: 'speed', device: 'Timing gates' },
  { key: 'cod505', en: 'Change of direction 5-0-5', ar: 'تغيير الاتجاه 5-0-5', unit: 's', better: 'lower', decimals: 2, group: 'agility', device: 'Timing gates' },
  { key: 'cmj', en: 'Countermovement jump', ar: 'القفز العمودي بحركة مضادة', unit: 'cm', better: 'higher', decimals: 1, group: 'power', device: 'Force plate' },
  { key: 'sj', en: 'Squat jump', ar: 'القفز من وضع القرفصاء', unit: 'cm', better: 'higher', decimals: 1, group: 'power', device: 'Force plate' },
  { key: 'peakPower', en: 'Jump peak power', ar: 'أقصى قدرة في القفز', unit: 'W/kg', better: 'higher', decimals: 1, group: 'power', device: 'Force plate' },
  { key: 'mbThrow', en: 'Medicine ball throw', ar: 'رمي الكرة الطبية', unit: 'm', better: 'higher', decimals: 2, group: 'power' },
  { key: 'reaction', en: 'Reaction time', ar: 'زمن رد الفعل', unit: 'ms', better: 'lower', decimals: 0, group: 'reaction', device: 'TecnoBody D-Wall' },
  { key: 'sway', en: 'Single-leg sway area', ar: 'مساحة التمايل على رجل واحدة', unit: 'mm²', better: 'lower', decimals: 0, group: 'balance', device: 'TecnoBody balance platform' },
  { key: 'kneeExt', en: 'Knee extension strength', ar: 'قوة فرد الركبة', unit: 'N/kg', better: 'higher', decimals: 2, group: 'strength', device: 'TecnoBody isokinetic' },
  { key: 'hipRom', en: 'Hip internal rotation', ar: 'الدوران الداخلي للحوض', unit: '°', better: 'higher', decimals: 0, group: 'mobility' },
  { key: 'ankleRom', en: 'Ankle dorsiflexion', ar: 'ثني الكاحل', unit: '°', better: 'higher', decimals: 0, group: 'mobility' },
  { key: 'height', en: 'Height', ar: 'الطول', unit: 'cm', better: 'higher', decimals: 1, group: 'growth' },
  { key: 'pah', en: 'Predicted adult height reached', ar: 'نسبة الطول المتوقع عند البلوغ', unit: '%', better: 'higher', decimals: 1, group: 'growth' },
];

export const metric = (k: string): Metric =>
  METRICS.find((m) => m.key === k) ?? { key: k, en: k, ar: k, unit: '', better: 'higher', decimals: 1, group: 'power' };

export const SPORTS: Record<string, { en: string; ar: string }> = {
  squash: { en: 'Squash', ar: 'إسكواش' },
  tennis: { en: 'Tennis', ar: 'تنس' },
  padel: { en: 'Padel', ar: 'بادل' },
  football: { en: 'Football', ar: 'كرة القدم' },
  athletics: { en: 'Athletics', ar: 'ألعاب القوى' },
  swimming: { en: 'Swimming', ar: 'سباحة' },
  basketball: { en: 'Basketball', ar: 'كرة السلة' },
};
