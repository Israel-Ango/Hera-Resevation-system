import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const guestSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    phoneNormalized: { type: String, required: true, index: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: null },
  },
  { timestamps: true },
);

export function normalizePhone(p: string) {
  const trimmed = p.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

guestSchema.pre('validate', function (next) {
  if (this.phone) this.phoneNormalized = normalizePhone(this.phone);
  next();
});

export type GuestDoc = HydratedDocument<InferSchemaType<typeof guestSchema>>;
export const Guest = model('Guest', guestSchema);

export function publicGuest(g: GuestDoc) {
  return {
    id: g._id.toString(),
    fullName: g.fullName,
    phone: g.phone,
    email: g.email || null,
    createdAt: (g as any).createdAt,
  };
}
