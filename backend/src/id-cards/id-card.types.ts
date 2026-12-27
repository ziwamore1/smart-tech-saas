import { z } from 'zod';

const base = { id: z.string(), x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive(), rotation: z.number(), zIndex: z.number(), locked: z.boolean(), visible: z.boolean() };
const text = z.object({ ...base, type: z.literal('text'), text: z.string(), binding: z.string().optional(), fontFamily: z.string(), fontSize: z.number().positive(), fontWeight: z.number(), color: z.string(), align: z.enum(['left', 'center', 'right']) });
const image = z.object({ ...base, type: z.literal('image'), src: z.string(), binding: z.enum(['student.photo', 'school.logo', 'ministry.logo', 'headTeacher.signature']).optional(), shape: z.enum(['rect', 'circle', 'rounded']), borderWidth: z.number().nonnegative(), borderColor: z.string() });
const shape = z.object({ ...base, type: z.literal('shape'), shape: z.enum(['rect', 'rounded', 'circle', 'line']), fill: z.string(), stroke: z.string(), strokeWidth: z.number().nonnegative(), cornerRadius: z.number().nonnegative() });
const qr = z.object({ ...base, type: z.literal('qr'), binding: z.literal('student.verificationUrl'), foreground: z.string(), background: z.string() });
const barcode = z.object({ ...base, type: z.literal('barcode'), binding: z.literal('student.idNumber'), format: z.literal('code128'), showText: z.boolean() });
export const idCardSettingsSchema = z.object({
  ministryHeader: z.enum(['auto', 'show', 'hide']).optional(),
  showSchoolHeader: z.boolean().optional(),
  showStudentPhoto: z.boolean().optional(),
  showExamNumber: z.boolean().optional(),
  showValidity: z.boolean().optional(),
  showQrCode: z.boolean().optional(),
  showBarcode: z.boolean().optional(),
  showGuardianDetails: z.boolean().optional(),
});
export const idCardDesignSchema = z.object({ version: z.literal(1), card: z.object({ widthMm: z.number().positive(), heightMm: z.number().positive(), orientation: z.enum(['portrait', 'landscape']), background: z.string(), settings: idCardSettingsSchema.optional() }), front: z.object({ elements: z.array(z.discriminatedUnion('type', [text, image, shape, qr, barcode])) }), back: z.object({ elements: z.array(z.discriminatedUnion('type', [text, image, shape, qr, barcode])) }) });

export type IdCardElementBase = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zIndex: number;
  locked: boolean;
  visible: boolean;
};
export type IdCardElement =
  | (IdCardElementBase & { type: 'text'; text: string; binding?: string; fontFamily: string; fontSize: number; fontWeight: number; color: string; align: 'left' | 'center' | 'right' })
  | (IdCardElementBase & { type: 'image'; src: string; binding?: 'student.photo' | 'school.logo' | 'ministry.logo' | 'headTeacher.signature'; shape: 'rect' | 'circle' | 'rounded'; borderWidth: number; borderColor: string })
  | (IdCardElementBase & { type: 'shape'; shape: 'rect' | 'rounded' | 'circle' | 'line'; fill: string; stroke: string; strokeWidth: number; cornerRadius: number })
  | (IdCardElementBase & { type: 'qr'; binding: 'student.verificationUrl'; foreground: string; background: string })
  | (IdCardElementBase & { type: 'barcode'; binding: 'student.idNumber'; format: 'code128'; showText: boolean });
export type IdCardSettings = {
  ministryHeader?: 'auto' | 'show' | 'hide';
  showSchoolHeader?: boolean;
  showStudentPhoto?: boolean;
  showExamNumber?: boolean;
  showValidity?: boolean;
  showQrCode?: boolean;
  showBarcode?: boolean;
  showGuardianDetails?: boolean;
};
export type IdCardDesign = {
  version: 1;
  card: { widthMm: number; heightMm: number; orientation: 'portrait' | 'landscape'; background: string; settings?: IdCardSettings };
  front: { elements: IdCardElement[] };
  back: { elements: IdCardElement[] };
};
