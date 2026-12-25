import { Link } from 'react-router-dom';
import { Eye, Pencil, XCircle } from 'lucide-react';
import { Table, Th, Td, StatusBadge, EmptyState } from '@/components/ui';
import { useBase, useIsAdmin } from '@/auth/AuthContext';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import type { Reservation } from '@/lib/types';

export function ReservationTable({ rows, onCancel, compact = false, empty = 'No reservations found' }: {
  rows: Reservation[];
  onCancel?: (r: Reservation) => void;
  compact?: boolean;
  empty?: string;
}) {
  const base = useBase();
  const admin = useIsAdmin();
  if (!rows.length) return <EmptyState title={empty} />;
  const canEdit = (r: Reservation) => admin || !['Cancelled', 'Checked Out'].includes(r.status);

  return (
    <Table>
      <thead>
        <tr>
          <Th>Reference</Th>
          <Th>Guest</Th>
          {!compact && <Th>Phone</Th>}
          <Th>Room</Th>
          {!compact && <Th>Category</Th>}
          <Th>Check-in</Th>
          <Th>Check-out</Th>
          <Th className="text-right">Nights</Th>
          <Th>Status</Th>
          {!compact && <Th>Created by</Th>}
          {!compact && <Th>Created</Th>}
          <Th className="text-right">Actions</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-ink-50/40">
            <Td><Link to={`${base}/reservations/${r.id}`} className="font-mono text-xs font-medium text-ink-700 hover:text-gold-700 hover:underline">{r.reference}</Link></Td>
            <Td className="font-medium">{r.guest.fullName}</Td>
            {!compact && <Td className="text-ink-700">{r.guest.phone}</Td>}
            <Td>{r.room.name}</Td>
            {!compact && <Td className="text-ink-700">{r.room.category}</Td>}
            <Td>{fmtDate(r.checkIn)}</Td>
            <Td>{fmtDate(r.checkOut)}</Td>
            <Td className="text-right tabular-nums">{r.nights}</Td>
            <Td><StatusBadge status={r.status} /></Td>
            {!compact && <Td className="text-ink-700">{r.createdBy?.name ?? '—'}</Td>}
            {!compact && <Td className="text-xs text-ink-600">{fmtDateTime(r.createdAt)}</Td>}
            <Td className="text-right">
              <div className="flex justify-end gap-1">
                <Link to={`${base}/reservations/${r.id}`} className="rounded-md p-1.5 text-ink-600 hover:bg-ink-50 hover:text-ink-900" title="View" aria-label={`View ${r.reference}`}>
                  <Eye className="size-4" />
                </Link>
                {canEdit(r) && (
                  <Link to={`${base}/reservations/${r.id}/edit`} className="rounded-md p-1.5 text-ink-600 hover:bg-ink-50 hover:text-ink-900" title="Edit" aria-label={`Edit ${r.reference}`}>
                    <Pencil className="size-4" />
                  </Link>
                )}
                {onCancel && r.status === 'Reserved' && (
                  <button onClick={() => onCancel(r)} className="rounded-md p-1.5 text-red-600 hover:bg-red-50" title="Cancel" aria-label={`Cancel ${r.reference}`}>
                    <XCircle className="size-4" />
                  </button>
                )}
              </div>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
