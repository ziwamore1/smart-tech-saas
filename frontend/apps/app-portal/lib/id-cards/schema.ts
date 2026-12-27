import { z } from 'zod';
import type { IdCardDesign } from './types';

const base = { id: z.string(), x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive(), rotation: z.number(), zIndex: z.number(), locked: z.boolean(), visible: z.boolean() };
const text = z.object({ ...base, type: z.literal('text'), text: z.string(), binding: z.string().optional(), fontFamily: z.string(), fontSize: z.number().positive(), fontWeight: z.number(), color: z.string(), align: z.enum(['left', 'center', 'right']) });
const image = z.object({ ...base, type: z.literal('image'), src: z.string(), binding: z.enum(['student.photo', 'school.logo', 'ministry.logo', 'headTeacher.signature']).optional(), shape: z.enum(['rect', 'circle', 'rounded']), borderWidth: z.number().nonnegative(), borderColor: z.string() });
const shape = z.object({ ...base, type: z.literal('shape'), shape: z.enum(['rect', 'rounded', 'circle', 'line']), fill: z.string(), stroke: z.string(), strokeWidth: z.number().nonnegative(), cornerRadius: z.number().nonnegative() });
const qr = z.object({ ...base, type: z.literal('qr'), binding: z.literal('student.verificationUrl'), foreground: z.string(), background: z.string() });
const barcode = z.object({ ...base, type: z.literal('barcode'), binding: z.literal('student.idNumber'), format: z.literal('code128'), showText: z.boolean() });
const settings = z.object({ ministryHeader: z.enum(['auto', 'show', 'hide']).optional(), showSchoolHeader: z.boolean().optional(), showStudentPhoto: z.boolean().optional(), showExamNumber: z.boolean().optional(), showValidity: z.boolean().optional(), showQrCode: z.boolean().optional(), showBarcode: z.boolean().optional(), showGuardianDetails: z.boolean().optional() });
export const idCardDesignSchema = z.object({ version: z.literal(1), card: z.object({ widthMm: z.number().positive(), heightMm: z.number().positive(), orientation: z.enum(['portrait', 'landscape']), background: z.string(), settings: settings.optional() }), front: z.object({ elements: z.array(z.discriminatedUnion('type', [text, image, shape, qr, barcode])) }), back: z.object({ elements: z.array(z.discriminatedUnion('type', [text, image, shape, qr, barcode])) }) });
export function parseIdCardDesign(value: unknown): IdCardDesign { return idCardDesignSchema.parse(value) as IdCardDesign; }
