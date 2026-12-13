'use client';

import { alertDialog } from '@/components/ui/AppDialog';
import { getContrastTextColor } from '@/lib/color-utils';
import { apiClient } from '@/lib/api-client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CheckSquare,
  MessageSquare,
  MoreHorizontal,
  Copy,
  Link as LinkIcon,
  ArrowRightLeft,
  Archive,
  Edit2,
  Check,
  Paperclip,
  Hash,
  Star,
  Percent,
  DollarSign,
  ListFilter,
  FileText,
  FileArchive,
  FileCode,
  File,
} from 'lucide-react';

const isImageFile = (filename?: string | null, url?: string | null) => {
  const name = (filename || '').toLowerCase();
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return true;
  if (url?.startsWith('data:image/')) return true;
  if (url && /\.(jpg|jpeg|png|webp|gif|svg)(\?|$)/i.test(url)) return true;
  return false;
};

const getDocIcon = (filename?: string | null, url?: string | null) => {
  const name = (filename || '').toLowerCase();
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['pdf'].includes(ext)) {
    return <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />;
  }
  if (['doc', 'docx', 'txt', 'rtf'].includes(ext)) {
    return <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
  }
  if (['xls', 'xlsx', 'csv'].includes(ext)) {
    return <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  }
  if (['zip', 'rar', '7z'].includes(ext)) {
    return <FileArchive className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
  }
  if (['js', 'ts', 'tsx', 'jsx', 'json', 'py', 'java', 'html', 'css'].includes(ext)) {
    return <FileCode className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
  }
  return <File className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
};

const formatFileSize = (bytes?: number | null) => {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

interface KanbanCardProps {
  card: any;
  index: number;
  listId: string;
  listTitle: string;
  onOpenDetail: (cardId: string) => void;
  onCardUpdated: () => void;
  onToggleComplete?: (cardId: string, nextCompleted: boolean) => Promise<void> | void;
  onMoveCardRequest: (card: any) => void;
  onCopyCardRequest: (card: any) => void;
  onArchiveCard: (cardId: string) => void;
  onQuickEditTitle: (cardId: string, newTitle: string) => void;
  onDragStart: (e: React.DragEvent, cardId: string, sourceListId: string) => void;
  onDragEnd: (e: React.DragEvent) => void;
  onDropOnCard?: (e: React.DragEvent, targetListId: string, targetIndex: number) => void;
  isDropDisabled?: boolean;
  isDraggingCard?: boolean;
  isCardDragActive?: boolean;
  onShakeError?: () => void;
  canEdit?: boolean;
  activeUserIds?: Set<string>;
}

export default function KanbanCard({
  card,
  index,
  listId,
  listTitle,
  onOpenDetail,
  onCardUpdated,
  onToggleComplete,
  onMoveCardRequest,
  onCopyCardRequest,
  onArchiveCard,
  onQuickEditTitle,
  onDragStart,
  onDragEnd,
  onDropOnCard,
  isDropDisabled = false,
  isDraggingCard = false,
  isCardDragActive = false,
  onShakeError,
  canEdit = true,
  activeUserIds,
}: KanbanCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(card.title || '');
  const [copySuccess, setCopySuccess] = useState(false);
  const [dropPosition, setDropPosition] = useState<'top' | 'bottom' | null>(null);
  useEffect(() => { if (!isCardDragActive || isDraggingCard) setDropPosition(null); }, [isCardDragActive, isDraggingCard]);
  const [mounted, setMounted] = useState(false);
  const [isCoverError, setIsCoverError] = useState(false);
  const [isTogglingComplete, setIsTogglingComplete] = useState(false);

  const isCardDone = Boolean(card.is_due_date_completed || card.status === 'DONE' || card.status === 'COMPLETED');

  const handleToggleCardComplete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!canEdit || isTogglingComplete) return;

    const nextVal = !isCardDone;
    if (onToggleComplete) {
      onToggleComplete(card.id, nextVal);
      return;
    }

    try {
      setIsTogglingComplete(true);
      await apiClient(`/cards/${card.id}`, {
        method: 'PATCH',
        data: { is_due_date_completed: nextVal },
      });
      onCardUpdated();
    } catch (err: any) {
      void alertDialog({ message: err.message || 'Không thể cập nhật trạng thái hoàn thành của thẻ', variant: 'error' });
    } finally {
      setIsTogglingComplete(false);
    }
  };

  const coverImage = card.attachments?.find((att: any) => isImageFile(att.file_name, att.file_url));
  const firstDocAttachment = card.attachments?.find((att: any) => !isImageFile(att.file_name, att.file_url));

  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsCoverError(false);
  }, [card.id, coverImage?.file_url]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setTitleValue(card.title || '');
  }, [card.title]);

  useEffect(() => {
    if (isEditingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditingTitle]);

  // Handle outside click & window scroll to close menu
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setIsMenuOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      if (isMenuOpen) {
        setIsMenuOpen(false);
      }
    };

    if (isMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      window.addEventListener('scroll', handleScrollOrResize, true);
      window.addEventListener('resize', handleScrollOrResize);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isMenuOpen]);

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isMenuOpen) {
      if (buttonRef.current) {
        const rect = buttonRef.current.getBoundingClientRect();
        const menuHeight = 200; // Estimated height for boundary check
        const menuWidth = 180;
        const spaceBelow = window.innerHeight - rect.bottom;

        let placement: 'top' | 'bottom' = 'bottom';
        let top = rect.bottom + 6;

        // If not enough space below and enough space above, pop upwards
        if (spaceBelow < menuHeight && rect.top > menuHeight) {
          placement = 'top';
          top = rect.top - 6; // With translateY(-100%), bottom edge will be exactly 6px above button
        }

        // Align right edge of menu with button
        let left = rect.right - menuWidth;
        if (left < 10) left = 10;
        if (left + menuWidth > window.innerWidth - 10) {
          left = window.innerWidth - menuWidth - 10;
        }

        setMenuCoords({ top, left, placement });
        setIsMenuOpen(true);
      }
    } else {
      setIsMenuOpen(false);
    }
  };

  const handleSaveTitle = () => {
    const trimmed = titleValue.trim();
    if (trimmed && trimmed !== card.title) {
      onQuickEditTitle(card.id, trimmed);
    } else {
      setTitleValue(card.title);
    }
    setIsEditingTitle(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSaveTitle();
    } else if (e.key === 'Escape') {
      setTitleValue(card.title);
      setIsEditingTitle(false);
    }
  };

  const handleCopyLink = (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}${window.location.pathname}?cardId=${card.id}`;
    navigator.clipboard.writeText(url);
    setCopySuccess(true);
    setIsMenuOpen(false);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  // Due date status styling
  const getDueDateStatus = () => {
    if (!card.due_date) return null;
    if (card.is_due_date_completed) {
      return {
        label: 'Đã xong',
        className:
          'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
      };
    }
    const due = new Date(card.due_date).getTime();
    const now = Date.now();
    const diffHours = (due - now) / (1000 * 60 * 60);

    if (diffHours < 0) {
      return {
        label: 'Quá hạn',
        className:
          'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60 font-bold',
      };
    }
    if (diffHours <= 24) {
      return {
        label: 'Gần đến hạn',
        className:
          'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 font-semibold',
      };
    }
    return {
      label: null,
      className:
        'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    };
  };

  const dueDateStatus = getDueDateStatus();

  // Checklist counts
  const totalChecklistItems = card.checklists?.reduce(
    (acc: number, cl: any) => acc + (cl.items?.length || 0),
    0
  ) || 0;
  const completedChecklistItems = card.checklists?.reduce(
    (acc: number, cl: any) =>
      acc + (cl.items?.filter((it: any) => it.is_completed)?.length || 0),
    0
  ) || 0;

  // Handle Drag Over relative to card height (top half vs bottom half)
  const handleCardDragOver = (e: React.DragEvent) => {
    if (isDraggingCard || !isCardDragActive || !canEdit || isMenuOpen || isEditingTitle) return;
    if (e.dataTransfer.getData('application/x-planify-card') === card.id) return;
    if (isDropDisabled) {
      e.dataTransfer.dropEffect = 'none';
      onShakeError?.();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    if (e.clientY < midY) {
      setDropPosition('top');
    } else {
      setDropPosition('bottom');
    }
  };

  const handleCardDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    e.stopPropagation();
    setDropPosition(null);
  };

  const handleCardDrop = (e: React.DragEvent) => {
    if (isDraggingCard || !isCardDragActive || !canEdit || isMenuOpen || isEditingTitle) return;
    e.preventDefault();
    e.stopPropagation();
    setDropPosition(null);

    if (isDropDisabled) {
      onShakeError?.();
      return;
    }

    const targetIdx = dropPosition === 'bottom' ? index + 1 : index;
    if (onDropOnCard) {
      onDropOnCard(e, listId, targetIdx);
    }
  };

  return (
    <div onDragOver={handleCardDragOver} onDragLeave={handleCardDragLeave} onDrop={handleCardDrop} className="relative transition-[padding] duration-150 motion-reduce:transition-none" style={{ paddingTop: dropPosition === 'top' ? 48 : 0, paddingBottom: dropPosition === 'bottom' ? 48 : 0 }}>
      {/* Top drop insertion indicator line */}
      {dropPosition === 'top' && (
        <div className="absolute -top-1 left-0 right-0 h-0.5 bg-[#87ceeb] rounded-xs z-20" />
      )}

      <div
        data-kanban-card={card.id}
        ref={cardRef}
        draggable={canEdit && !isEditingTitle && !isMenuOpen}
        onDragStart={(e) => {
          if (!canEdit || isMenuOpen) {
            e.preventDefault();
            return;
          }
          if ((e.target as HTMLElement).closest('button, input, textarea, select, a')) { e.preventDefault(); return; }
          onDragStart(e, card.id, listId);
        }}
        onDragEnd={(e) => {
          setDropPosition(null);
          onDragEnd(e);
        }}
        onClick={() => {
          if (!isEditingTitle && !isMenuOpen) onOpenDetail(card.id);
        }}
        className={`kanban-card group relative p-3 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 transition-colors duration-150 cursor-pointer select-none active:cursor-grabbing overflow-hidden ${
          dropPosition ? 'ring-1 ring-[#87ceeb]' : ''
        } ${isMenuOpen ? '!z-30 ring-1 ring-slate-400' : ''}`}
      >
        {/* Trello-like Card Cover Image */}
        {coverImage && !isCoverError && (
          <div className="-mx-3 -mt-3 mb-2.5 max-h-44 w-[calc(100%+1.5rem)] overflow-hidden bg-slate-100/90 dark:bg-slate-800/90 border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-center relative">
            <img draggable={false}
              src={coverImage.file_url}
              alt={coverImage.file_name || 'Ảnh bìa thẻ'}
              onError={() => setIsCoverError(true)}
              className="max-h-44 w-full object-contain select-none"
              loading="lazy"
            />
          </div>
        )}

        {/* Labels preview */}
        {card.card_labels?.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {card.card_labels.map((cl: any, idx: number) => (
              <span
                key={cl.label?.id || cl.label_id || `${card.id}-label-${idx}`}
                className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold tracking-wide shadow-2xs"
                style={{
                  backgroundColor: cl.label?.color || '#3b82f6',
                  color: getContrastTextColor(cl.label?.color || '#3b82f6'),
                }}
              >
                {cl.label?.name}
              </span>
            ))}
          </div>
        )}

        {/* Card Header & Title */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-1.5 flex-1 min-w-0">
            {/* Completion Radio Button */}
            <button
              type="button"
              disabled={!canEdit || isTogglingComplete}
              onClick={handleToggleCardComplete}
              className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-all ${
                !canEdit
                  ? isCardDone
                    ? 'bg-emerald-600 text-white cursor-default'
                    : 'border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 cursor-default'
                  : isCardDone
                    ? 'bg-emerald-600 text-white shadow-2xs hover:bg-emerald-700 cursor-pointer'
                    : 'border-2 border-slate-300 dark:border-slate-600 hover:border-slate-500 bg-white/90 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer'
              } ${isTogglingComplete ? 'opacity-60 cursor-wait' : ''}`}
              title={
                !canEdit
                  ? isCardDone ? 'Đã hoàn tất' : 'Chưa hoàn tất'
                  : isCardDone ? 'Đánh dấu chưa hoàn tất' : 'Đánh dấu đã hoàn thành'
              }
            >
              {isCardDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </button>

            {isEditingTitle && canEdit ? (
              <input
                ref={inputRef}
                type="text"
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                onBlur={handleSaveTitle}
                onKeyDown={handleKeyDown}
                onClick={(e) => e.stopPropagation()}
                className="w-full text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-[#87ceeb] rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-[#87ceeb]/40"
              />
            ) : (
              <h4
                className={`text-xs font-semibold leading-snug break-words flex-1 transition-colors ${
                  isCardDone
                    ? 'line-through text-slate-400 dark:text-slate-500'
                    : 'text-slate-900 dark:text-slate-100 group-hover:text-[var(--color-primary)]'
                }`}
              >
                {card.title}
              </h4>
            )}
          </div>

          {/* Quick Menu Trigger Button */}
          {canEdit && (
            <div
              className="relative shrink-0"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                ref={buttonRef}
                onClick={handleToggleMenu}
                className={`p-1 rounded transition-colors cursor-pointer ${
                  isMenuOpen
                    ? 'opacity-100 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Tùy chọn thẻ"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Description Snippet */}
        {card.description && !isEditingTitle && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
            {card.description}
          </p>
        )}

        {/* File attachment preview chip (when no cover image) */}
        {!coverImage && firstDocAttachment && (
          <div className="mt-2 flex items-center gap-1.5 p-1.5 rounded-md bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 max-w-full hover:bg-slate-100/80 dark:hover:bg-slate-800 transition-colors">
            <div className="shrink-0">
              {getDocIcon(firstDocAttachment.file_name, firstDocAttachment.file_url)}
            </div>
            <span className="truncate font-medium flex-1 text-[11px]" title={firstDocAttachment.file_name}>
              {firstDocAttachment.file_name || 'Tệp đính kèm'}
            </span>
            {firstDocAttachment.file_size ? (
              <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0 font-mono">
                {formatFileSize(firstDocAttachment.file_size)}
              </span>
            ) : null}
          </div>
        )}

        {/* Custom Field Badges */}
        {card.custom_field_values && card.custom_field_values.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {card.custom_field_values.map((cf: any) => {
              if (cf.value === null || cf.value === undefined || cf.value === '') return null;
              const fName = cf.field?.name || 'Trường';
              const fType = cf.field?.field_type || 'TEXT';

              if (fType === 'CHECKBOX') {
                if (cf.value !== 'true' && cf.value !== true) return null;
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                    title={`${fName}: Đã kích hoạt`}
                  >
                    <Check className="w-2.5 h-2.5" />
                    <span>{fName}</span>
                  </span>
                );
              }

              if (fType === 'RATING') {
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60"
                    title={`${fName}: ${cf.value}/5 sao`}
                  >
                    <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500" />
                    <span>{cf.value}/5</span>
                  </span>
                );
              }

              if (fType === 'PERCENT') {
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800/60"
                    title={`${fName}: ${cf.value}%`}
                  >
                    <Percent className="w-2.5 h-2.5 text-cyan-600 dark:text-cyan-400" />
                    <span>{cf.value}%</span>
                  </span>
                );
              }

              if (fType === 'CURRENCY') {
                const num = Number(cf.value);
                const formatted = !isNaN(num) ? `${num.toLocaleString('vi-VN')} ₫` : cf.value;
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                    title={`${fName}: ${formatted}`}
                  >
                    <DollarSign className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{formatted}</span>
                  </span>
                );
              }

              if (fType === 'DROPDOWN') {
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-semibold bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800/60"
                    title={`${fName}: ${cf.value}`}
                  >
                    <ListFilter className="w-2.5 h-2.5 text-orange-500 dark:text-orange-400" />
                    <span className="truncate max-w-[100px]">{cf.value}</span>
                  </span>
                );
              }

              if (fType === 'NUMBER') {
                return (
                  <span
                    key={cf.id || cf.field_id}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                    title={`${fName}: ${cf.value}`}
                  >
                    <Hash className="w-2.5 h-2.5 text-slate-500 dark:text-slate-400" />
                    <span>{fName}: {cf.value}</span>
                  </span>
                );
              }

              return (
                <span
                  key={cf.id || cf.field_id}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 max-w-[130px] truncate"
                  title={`${fName}: ${cf.value}`}
                >
                  <span className="font-semibold shrink-0">{fName}:</span>
                  <span className="truncate">{cf.value}</span>
                </span>
              );
            })}
          </div>
        )}

        {/* Card Footer Badges */}
        <div className="mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            {/* Due date badge */}
            {card.due_date && (
              <span
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-xs border font-medium ${
                  dueDateStatus?.className ||
                  'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title={`Hạn chót: ${new Date(card.due_date).toLocaleString('vi-VN')}`}
              >
                <Calendar className="w-3 h-3 shrink-0" />
                <span>
                  {new Date(card.due_date).toLocaleDateString('vi-VN', {
                    month: 'numeric',
                    day: 'numeric',
                  })}
                </span>
                {dueDateStatus?.label && (
                  <span className="font-semibold text-[9px] uppercase tracking-wider">
                    ({dueDateStatus.label})
                  </span>
                )}
              </span>
            )}

            {/* Checklist badge */}
            {totalChecklistItems > 0 && (
              <span
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-xs border font-medium ${
                  completedChecklistItems === totalChecklistItems
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <CheckSquare className="w-3 h-3 shrink-0" />
                <span>
                  {completedChecklistItems}/{totalChecklistItems}
                </span>
              </span>
            )}

            {/* Comments count */}
            {(card.comments?.length > 0 || card._count?.comments > 0) && (
              <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
                <MessageSquare className="w-3 h-3 shrink-0" />
                <span>{card.comments?.length || card._count?.comments}</span>
              </span>
            )}

            {/* Attachments count */}
            {(card.attachments?.length > 0 || card._count?.attachments > 0) && (
              <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium" title="Tệp đính kèm">
                <Paperclip className="w-3 h-3 shrink-0" />
                <span>{card.attachments?.length || card._count?.attachments}</span>
              </span>
            )}
          </div>

          {/* Card Assignee avatar */}
          {card.card_assignees?.length > 0 && (
            <div className="flex items-center -space-x-1.5 ml-auto">
              {card.card_assignees.slice(0, 3).map((ca: any, idx: number) => {
                const uId = ca.user?.id || ca.user_id || ca.board_member?.user?.id || ca.board_member?.user_id;
                const isOnline = activeUserIds?.has(uId);
                const uName = ca.user?.name || ca.board_member?.user?.name || 'Thành viên';
                const uAvatar = ca.user?.avatar || ca.board_member?.user?.avatar;
                const firstLetter = uName.charAt(0).toUpperCase();

                return (
                  <div
                    key={ca.id || uId || `${card.id}-assignee-${idx}`}
                    className="relative shrink-0"
                    title={`${uName}${isOnline ? ' (🟢 Đang hoạt động)' : ''}`}
                  >
                    {uAvatar ? (
                      <img draggable={false}
                        src={uAvatar}
                        alt={uName}
                        className="w-5 h-5 rounded-full object-cover border border-white dark:border-slate-900 shrink-0"
                      />
                    ) : (
                      <div
                        className="w-5 h-5 rounded-full border border-white dark:border-slate-900 text-white flex items-center justify-center text-[9px] font-bold shrink-0"
                        style={{ backgroundColor: 'var(--color-primary)' }}
                      >
                        {firstLetter}
                      </div>
                    )}
                    {isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 flex h-2 w-2 z-10">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 border border-white dark:border-slate-900"></span>
                      </span>
                    )}
                  </div>
                );
              })}

              {card.card_assignees.length > 3 && (
                <div
                  className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 border border-white dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[8px] font-bold shrink-0"
                  title={`+${card.card_assignees.length - 3} thành viên khác`}
                >
                  +{card.card_assignees.length - 3}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Copy link feedback toast overlay */}
        {copySuccess && (
          <div
            className="absolute inset-0 rounded-md flex items-center justify-center gap-1.5 text-xs font-semibold z-20 animate-in fade-in duration-150 shadow-md"
            style={{
              backgroundColor: 'var(--color-primary)',
              color: 'var(--color-primary-contrast, #ffffff)',
            }}
          >
            <Check className="w-4 h-4" />
            <span>Đã sao chép liên kết thẻ!</span>
          </div>
        )}
      </div>

      {/* Bottom drop insertion indicator line */}
      {dropPosition === 'bottom' && (
        <div className="absolute -bottom-1 left-0 right-0 h-0.5 bg-[#87ceeb] rounded-xs z-20" />
      )}

      {/* PORTAL FLOATING MENU: Perfectly aligned whether popping above or below */}
      {mounted &&
        isMenuOpen &&
        menuCoords &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: `${menuCoords.top}px`,
              left: `${menuCoords.left}px`,
              transform: menuCoords.placement === 'top' ? 'translateY(-100%)' : 'none',
              width: '180px',
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-md shadow-md border border-slate-200 dark:border-slate-800 py-1 animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(false);
                setIsEditingTitle(true);
              }}
              className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Sửa tiêu đề nhanh</span>
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(false);
                onMoveCardRequest(card);
              }}
              className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Di chuyển thẻ...</span>
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(false);
                onCopyCardRequest(card);
              }}
              className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Sao chép thẻ...</span>
            </button>

            <button
              onClick={handleCopyLink}
              className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
            >
              <LinkIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Sao chép liên kết</span>
            </button>

            <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(false);
                onArchiveCard(card.id);
              }}
              className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Lưu trữ thẻ</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
