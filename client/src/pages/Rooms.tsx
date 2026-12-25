import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Plus, Pencil } from 'lucide-react';
import { Button, Card, PageHeader, Spinner, ErrorState, Table, Th, Td, Badge, Modal, Field, Input, Select, Alert } from '@/components/ui';
import { useRooms } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { ROOM_CATEGORIES, type Room } from '@/lib/types';

const schema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(60),
  category: z.enum(ROOM_CATEGORIES),
  active: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(1000),
});
type Form = z.infer<typeof schema>;

export default function RoomsPage() {
  const rooms = useRooms(true);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Room | 'new' | null>(null);
  const form = useForm<Form>({ resolver: zodResolver(schema) });
  const m = useMutation({
    mutationFn: (v: Form) => (editing === 'new' ? api.post('/rooms', v) : api.patch(`/rooms/${(editing as Room).id}`, v)),
    onSuccess: () => {
      toast.success(editing === 'new' ? 'Room added.' : 'Room updated.');
      qc.invalidateQueries();
      setEditing(null);
    },
  });
  const open = (r: Room | 'new') => {
    m.reset();
    form.reset(
      r === 'new'
        ? { name: '', category: 'Deluxe Room', active: true, sortOrder: 100 }
        : { name: r.name, category: r.category, active: r.active, sortOrder: r.sortOrder },
    );
    setEditing(r);
  };

  const counts = ROOM_CATEGORIES.map((c) => ({ c, n: rooms.data?.filter((r) => r.category === c && r.active).length ?? 0 }));

  return (
    <>
      <PageHeader
        title="Rooms & suites"
        subtitle="Accommodation inventory. Deactivate a unit to stop new bookings; units are never deleted."
        actions={<Button variant="outline" onClick={() => open('new')}><Plus className="size-4" /> Add unit</Button>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {counts.map(({ c, n }) => (
          <Card key={c} className="p-4">
            <p className="text-xs uppercase tracking-wide text-ink-600/80">{c}s</p>
            <p className="text-2xl font-semibold">{n}</p>
          </Card>
        ))}
      </div>
      <Card>
        {rooms.isLoading ? <Spinner /> : rooms.error ? <ErrorState error={rooms.error} /> : (
          <Table>
            <thead>
              <tr><Th>Unit</Th><Th>Category</Th><Th>Status</Th><Th className="text-right">Display order</Th><Th className="text-right">Actions</Th></tr>
            </thead>
            <tbody>
              {rooms.data!.map((r) => (
                <tr key={r.id} className="hover:bg-ink-50/40">
                  <Td className="font-medium">{r.name}</Td>
                  <Td>{r.category}</Td>
                  <Td>{r.active ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}</Td>
                  <Td className="text-right tabular-nums">{r.sortOrder}</Td>
                  <Td className="text-right"><Button size="sm" variant="ghost" onClick={() => open(r)}><Pencil className="size-3.5" /> Edit</Button></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add accommodation unit' : `Edit ${(editing as Room | null)?.name ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={form.handleSubmit((v) => m.mutate(v))} loading={m.isPending}>Save</Button>
          </>
        }
      >
        <form className="space-y-4" onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate>
          {m.error && <Alert>{errorMessage(m.error)}</Alert>}
          <Field label="Room number or suite name" htmlFor="rm-name" required error={form.formState.errors.name?.message}>
            <Input id="rm-name" {...form.register('name')} />
          </Field>
          <Field label="Category" htmlFor="rm-cat" required>
            <Select id="rm-cat" {...form.register('category')}>{ROOM_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
          </Field>
          <Field label="Display order" htmlFor="rm-order" hint="Lower numbers appear first.">
            <Input id="rm-order" type="number" {...form.register('sortOrder')} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-ink-900" {...form.register('active')} /> Active (bookable)
          </label>
        </form>
      </Modal>
    </>
  );
}
