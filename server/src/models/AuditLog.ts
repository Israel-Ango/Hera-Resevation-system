import { Schema, model } from 'mongoose';

const auditSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  username: { type: String, default: null },
  role: { type: String, default: null },
  action: { type: String, required: true, index: true },
  entityType: { type: String, default: null },
  entityId: { type: Schema.Types.ObjectId, default: null },
  reference: { type: String, default: null, index: true },
  summary: { type: String, required: true, maxlength: 2000 },
  changes: { type: Schema.Types.Mixed, default: null },
  ip: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, index: true },
});

export const AuditLog = model('AuditLog', auditSchema);
