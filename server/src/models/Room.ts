import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const ROOM_CATEGORIES = ['Deluxe Room', 'Executive Room', 'Business Suite', 'Presidential Suite'] as const;

const roomSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameLower: { type: String, required: true, unique: true },
    category: { type: String, enum: ROOM_CATEGORIES, required: true },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 100 },
    // Short-lived booking lock used to serialise availability checks per room.
    lockToken: { type: String, select: false },
    lockExpires: { type: Date, select: false },
  },
  { timestamps: true },
);

roomSchema.pre('validate', function (next) {
  if (this.name) this.nameLower = this.name.toLowerCase();
  next();
});

export type RoomDoc = HydratedDocument<InferSchemaType<typeof roomSchema>>;
export const Room = model('Room', roomSchema);

export function publicRoom(r: RoomDoc) {
  return {
    id: r._id.toString(),
    name: r.name,
    category: r.category,
    active: r.active,
    sortOrder: r.sortOrder,
  };
}
