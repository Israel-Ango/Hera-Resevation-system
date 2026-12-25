import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const STATUSES = ['Reserved', 'Checked In', 'Checked Out', 'Cancelled'] as const;
export type ReservationStatus = (typeof STATUSES)[number];

/** Statuses that occupy a room for the reservation's dates. */
export const BLOCKING_STATUSES: ReservationStatus[] = ['Reserved', 'Checked In'];

const statusChangeSchema = new Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
    note: { type: String, maxlength: 500 },
  },
  { _id: false },
);

const reservationSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    guest: { type: Schema.Types.ObjectId, ref: 'Guest', required: true, index: true },
    room: { type: Schema.Types.ObjectId, ref: 'Room', required: true },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, required: true },
    numberOfGuests: { type: Number, min: 1, max: 20, default: null },
    notes: { type: String, maxlength: 2000, default: '' },
    status: { type: String, enum: STATUSES, default: 'Reserved', index: true },
    statusHistory: { type: [statusChangeSchema], default: [] },
    cancellationReason: { type: String, maxlength: 500, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

reservationSchema.index({ room: 1, checkIn: 1, checkOut: 1, status: 1 });
reservationSchema.index({ checkIn: 1 });
reservationSchema.index({ checkOut: 1 });
reservationSchema.index({ createdAt: -1 });

export type ReservationDoc = HydratedDocument<InferSchemaType<typeof reservationSchema>>;
export const Reservation = model('Reservation', reservationSchema);
