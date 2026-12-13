'use client';

import { useEffect, useId, useState } from 'react';
import { Archive, RotateCcw, Trash2, X } from 'lucide-react';
import { confirmDialog } from '@/components/ui/AppDialog';
import { apiClient } from '@/lib/api-client';
import { useModalAccessibility } from '@/lib/use-modal-accessibility';

type ArchivedItem = {
  id: string;
  title: string;
  listTitle?: string;
  cardCount?: number;
};

type Collection = 'cards' | 'lists';
type ArchiveContents = Record<Collection, ArchivedItem[]>;

export default function ArchivedItemsModal({
  boardId,
  canEdit,
  onClose,
  onChanged,
}: {
  boardId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [collection, setCollection] = useState<Collection>('cards');
  const [contents, setContents] = useState<ArchiveContents | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const titleId = useId();
  const dialogRef = useModalAccessibility(true, () => { if (!busy) onClose(); });

  useEffect(() => {
    let cancelled = false;
    apiClient<ArchiveContents>(`/boards/${boardId}/archived-items`)
      .then(result => { if (!cancelled) setContents(result.data); })
      .catch(err => { if (!cancelled) setError(err.message || 'Không thể tải các mục đã lưu trữ.'); });
    return () => { cancelled = true; };
  }, [boardId, reload]);

  async function changeItem(item: ArchivedItem, remove: boolean) {
    const isList = collection === 'lists';
    if (remove && !(await confirmDialog({
      title: isList ? 'Xóa vĩnh viễn danh sách' : 'Xóa vĩnh viễn thẻ',
      message: isList
        ? `Danh sách “${item.title}” và toàn bộ thẻ trong danh sách sẽ bị xóa vĩnh viễn, kể cả các thẻ đã lưu trữ.`
        : `Thẻ “${item.title}” sẽ bị xóa vĩnh viễn.`,
      variant: 'danger',
      confirmText: 'Xóa vĩnh viễn',
    }))) return;

    setBusy(true);
    setError('');
    try {
      await apiClient(`/${collection}/${item.id}${remove ? '' : '/restore'}`, {
        method: remove ? 'DELETE' : 'POST',
      });
      setContents(previous => previous && ({
        ...previous,
        [collection]: previous[collection].filter(entry => entry.id !== item.id),
      }));
      setReload(value => value + 1);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật mục đã lưu trữ.');
    } finally {
      setBusy(false);
    }
  }

  const items = contents?.[collection] ?? [];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4" onClick={busy ? undefined : onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={event => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-xl bg-white text-slate-900 shadow-xl dark:bg-slate-900 dark:text-slate-100"
      >
        <header className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-700">
          <h2 id={titleId} className="flex items-center gap-2 font-semibold"><Archive size={18} /> Mục đã lưu trữ</h2>
          <button type="button" aria-label="Đóng" disabled={busy} onClick={onClose} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </header>
        <div className="flex gap-2 px-4 pt-4" role="group" aria-label="Loại mục đã lưu trữ">
          {(['cards', 'lists'] as const).map(value => (
            <button key={value} type="button" aria-pressed={value === collection} disabled={busy} onClick={() => setCollection(value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${value === collection ? 'bg-slate-200 dark:bg-slate-700' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              {value === 'cards' ? 'Thẻ' : 'Danh sách'}
            </button>
          ))}
        </div>
        <div className="min-h-28 overflow-y-auto p-4 text-sm" aria-busy={busy || (!contents && !error)}>
          {error && <p role="alert" className="mb-3 text-rose-600 dark:text-rose-400">{error}</p>}
          {!contents && !error && <p role="status">Đang tải…</p>}
          {contents && items.length === 0 && <p>Chưa có {collection === 'cards' ? 'thẻ' : 'danh sách'} nào được lưu trữ riêng.</p>}
          {items.length > 0 && (
            <ul className="divide-y divide-slate-200 dark:divide-slate-700">
              {items.map(item => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{item.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.listTitle ?? `${item.cardCount} thẻ`}</p>
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button type="button" disabled={busy} onClick={() => void changeItem(item, false)}
                        className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800">
                        <RotateCcw size={14} /> Khôi phục
                      </button>
                      <button type="button" disabled={busy} onClick={() => void changeItem(item, true)}
                        className="flex items-center gap-1 rounded px-2 py-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-950">
                        <Trash2 size={14} /> Xóa vĩnh viễn
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
