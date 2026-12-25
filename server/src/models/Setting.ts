import { Schema, model } from 'mongoose';

const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    hotelName: { type: String, default: 'Hera Hospitality', maxlength: 100 },
    timezone: { type: String, default: 'Africa/Lagos' },
    checkInTime: { type: String, default: '14:00' },
    checkOutTime: { type: String, default: '12:00' },
    // When true, a guest may check in on the same day another guest checks out of that room.
    allowSameDayTurnover: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Setting = model('Setting', settingSchema);

export async function getSettings() {
  const s = await Setting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global' } },
    { upsert: true, new: true },
  );
  return s!;
}

export function publicSettings(s: Awaited<ReturnType<typeof getSettings>>) {
  return {
    hotelName: s.hotelName,
    timezone: s.timezone,
    checkInTime: s.checkInTime,
    checkOutTime: s.checkOutTime,
    allowSameDayTurnover: s.allowSameDayTurnover,
  };
}
