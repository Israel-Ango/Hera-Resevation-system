import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const ROLES = ['Administrator', 'Receptionist'] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    username: { type: String, required: true, trim: true, maxlength: 50 },
    usernameLower: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
    mustChangePassword: { type: Boolean, default: true },
    // Incremented on password change/reset to invalidate existing sessions.
    tokenVersion: { type: Number, default: 0 },
    lastLogin: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.pre('validate', function (next) {
  if (this.username) this.usernameLower = this.username.toLowerCase();
  next();
});

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const User = model('User', userSchema);

export function publicUser(u: UserDoc) {
  return {
    id: u._id.toString(),
    name: u.name,
    username: u.username,
    role: u.role as Role,
    status: u.status,
    mustChangePassword: u.mustChangePassword,
    lastLogin: u.lastLogin,
    createdAt: (u as any).createdAt,
  };
}
