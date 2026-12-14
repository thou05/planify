'use client';

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  MoreHorizontal,
  Plus,
  Archive,
  Copy,
  ArrowRightLeft,
  ArrowUpDown,
  Edit2,
  X,
  Calendar,
  Layers,
  ArrowDownAZ,
  ArrowUpAZ,
  Clock,
  GripVertical,
  Gauge,
} from 'lucide-react';
import KanbanCard from './KanbanCard';

interface ListColumnProps {
  list: any;
  listShift?: number;
  isDraggingList?: boolean;
  isListDragActive?: boolean;
  onListHover?: (id: string) => void;
  boardLists: any[];
  onOpenCardDetail: (cardId: string) => void;
  onRefreshBoard: () => void;
  onToggleCardComplete?: (cardId: string, nextCompleted: boolean) => Promise<void> | void;
  onRenameList: (listId: string, newTitle: string) => Promise<void>;
  onSetListLimit: (listId: string, currentLimit: number | null) => Promise<void>;
  onArchiveList: (listId: string) => Promise<void>;
  onCopyListRequest: (list: any) => void;
  onMoveListRequest: (list: any) => void;
  onMoveAllCardsRequest: (list: any) => void;
  onSortCards: (listId: string, sortBy: 'due_date' | 'title' | 'created_at', order?: 'asc' | 'desc') => Promise<void>;
  onQuickAddCard: (listId: string, title: string) => Promise<void>;
  onQuickEditCardTitle: (cardId: string, newTitle: string) => Promise<void>;
  onMoveCardRequest: (card: any) => void;
  onCopyCardRequest: (card: any) => void;
  onArchiveCard: (cardId: string) => Promise<void>;
  onCardDragStart: (e: React.DragEvent, cardId: string, sourceListId: string) => void;
  onCardDragEnd: (e: React.DragEvent) => void;
  onCardDrop: (e: React.DragEvent, targetListId: string, targetPosition?: number) => void;
  onListDragStart: (e: React.DragEvent, listId: string) => void;
  onListDragEnd: (e: React.DragEvent) => void;
  onListDrop: (e: React.DragEvent, targetListId: string) => void;
  draggedCardId?: string | null;
  draggedSourceListId?: string | null;
  canEdit?: boolean;
  activeUserIds?: Set<string>;
}

export default function ListColumn({
  list,
  listShift = 0,
  isDraggingList = false,
  isListDragActive = false,
  onListHover,
  boardLists,
  canEdit = true,
  onOpenCardDetail,
  onRefreshBoard,
  onToggleCardComplete,
  onRenameList,
  onSetListLimit,
  onArchiveList,
  onCopyListRequest,
  onMoveListRequest,
  onMoveAllCardsRequest,
  onSortCards,
  onQuickAddCard,
  onQuickEditCardTitle,
  onMoveCardRequest,
  onCopyCardRequest,
  onArchiveCard,
  onCardDragStart,
  onCardDragEnd,
  onCardDrop,
  onListDragStart,
  onListDragEnd,
  onListDrop,
  draggedCardId = null,
  draggedSourceListId = null,
  activeUserIds,
}: ListColumnProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [isSettingLimit, setIsSettingLimit] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(list.title || '');

  // Quick Add Card state
  const [isAddingCard, setIsAddingCard] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [isSubmittingCard, setIsSubmittingCard] = useState(false);

  // Drag over & Shake error styling state
  const [isDragOverList, setIsDragOverList] = useState(false);
  const [isShakeError, setIsShakeError] = useState(false);
  const shakeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const triggerShake = () => {
    setIsShakeError(true);
    if (shakeTimeoutRef.current) clearTimeout(shakeTimeoutRef.current);
    shakeTimeoutRef.current = setTimeout(() => {
      setIsShakeError(false);
    }, 550);
  };

  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const cardInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setTitleValue(list.title || '');
  }, [list.title]);

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [isEditingTitle]);

  useEffect(() => {
    if (isAddingCard) {
      cardInputRef.current?.focus();
    }
  }, [isAddingCard]);

  const computeMenuCoords = () => {
    if (!menuButtonRef.current) return null;
    const rect = menuButtonRef.current.getBoundingClientRect();
    const menuWidth = 208; // w-52
    const padding = 8;

    let left = rect.right - menuWidth;
    if (left < padding) left = padding;
    if (left + menuWidth > window.innerWidth - padding) {
      left = Math.max(padding, window.innerWidth - menuWidth - padding);
    }

    const top = Math.min(rect.bottom + 4, window.innerHeight - 160);
    const maxHeight = Math.max(160, window.innerHeight - top - padding);
    return { top, left, maxHeight };
  };

  // Click outside, Escape, and outside scroll/resize to close menu
  useEffect(() => {
    if (!isMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsMenuOpen(false);
        setIsSortMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        setIsSortMenuOpen(false);
      }
    };

    const handleScroll = (e: Event) => {
      if (dropdownRef.current && dropdownRef.current.contains(e.target as Node)) {
        return;
      }
      setIsMenuOpen(false);
      setIsSortMenuOpen(false);
    };

    const handleResize = () => {
      const coords = computeMenuCoords();
      if (coords) setMenuCoords(coords);
      else {
        setIsMenuOpen(false);
        setIsSortMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isMenuOpen]);

  const handleSaveTitle = async () => {
    const trimmed = titleValue.trim();
    if (trimmed && trimmed !== list.title) {
      await onRenameList(list.id, trimmed);
    } else {
      setTitleValue(list.title);
    }
    setIsEditingTitle(false);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSaveTitle();
    } else if (e.key === 'Escape') {
      setTitleValue(list.title);
      setIsEditingTitle(false);
    }
  };

  const handleCreateCard = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCardTitle.trim();
    if (!trimmed) return;

    setNewCardTitle('');
    // Gọi thêm thẻ tức thì (Optimistic UI đã render ngay 0ms)
    onQuickAddCard(list.id, trimmed);
    setTimeout(() => cardInputRef.current?.focus(), 10);
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleCreateCard();
    } else if (e.key === 'Escape') {
      setIsAddingCard(false);
      setNewCardTitle('');
    }
  };

  const limit = list.limit > 0 ? list.limit : null;
  const fullList = limit === null ? list : boardLists.find((entry) => entry.id === list.id) ?? list;
  const cardCount = fullList.cards?.length ?? 0;
  const isLimitReached = limit !== null && cardCount >= limit;
  const isDropDisabled = Boolean(isLimitReached && draggedSourceListId !== null && draggedSourceListId !== list.id);

  return (
    <div data-list-slot={list.id} className="w-72 shrink-0 h-full min-h-0 flex flex-col">
    <div
      style={{ transform: `translateX(${listShift}px)`, opacity: isDraggingList ? 0.3 : 1, transitionProperty: isListDragActive ? undefined : 'none' }}
      draggable={canEdit && !isEditingTitle && !isAddingCard}
      onDragStart={(e) => {
        if (!canEdit || (e.target as HTMLElement).closest('button, input, textarea, select, a')) {
          e.preventDefault();
          return;
        }
        onListDragStart(e, list.id);
      }}
      onDragEnd={(e) => { if (e.target === e.currentTarget) onListDragEnd(e); }}
      onDragOver={(e) => {
        if (!canEdit || isDropDisabled) {
          e.dataTransfer.dropEffect = 'none';
          if (!canEdit) return;
          if (!isShakeError) {
            triggerShake();
          }
          return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setIsDragOverList(true);
        if (isListDragActive) onListHover?.(list.id);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragOverList(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOverList(false);
        if (!canEdit || isDropDisabled) {
          if (isDropDisabled) triggerShake();
          return;
        }
        // List drop or card drop to the end of list
        onListDrop(e, list.id);
        onCardDrop(e, list.id, list.cards?.length || 0);
      }}
      className={`w-72 max-h-full min-h-0 overflow-hidden kanban-list flex flex-col shrink-0 p-3 transition-[transform,opacity,background-color] duration-200 motion-reduce:transition-none cursor-default bg-[#f1f5f9] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg ${
        isShakeError
          ? '!border-rose-500 !ring-1 !ring-rose-500 !bg-rose-50/50 animate-shake'
          : isDragOverList
          ? 'ring-1 ring-[#87ceeb] bg-[#87ceeb]/10'
          : ''
      }`}
    >
      {/* List Header */}
      <div className="shrink-0 flex items-center justify-between pb-2 mb-2 px-1 border-b border-slate-200/80 dark:border-slate-700/80 group/header">
        <div className="flex items-center gap-1.5 flex-1 min-w-0 mr-2">
          {/* List Drag handle icon */}
          {canEdit && (
            <div
              className="text-slate-400 group-hover/header:text-slate-600 dark:group-hover/header:text-slate-300 cursor-grab active:cursor-grabbing p-0.5"
              title="Kéo để đổi vị trí danh sách"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </div>
          )}

          {isEditingTitle && canEdit ? (
            <input
              ref={titleInputRef}
              type="text"
              value={titleValue}
              onChange={(e) => setTitleValue(e.target.value)}
              onBlur={handleSaveTitle}
              onKeyDown={handleTitleKeyDown}
              className="w-full text-xs font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-[#87ceeb] rounded-md px-2 py-0.5 focus:outline-none"
            />
          ) : (
            <h3
              onClick={() => canEdit && setIsEditingTitle(true)}
              className={`font-bold text-xs text-slate-800 dark:text-slate-200 truncate px-1 py-0.5 rounded-sm transition-colors ${
                canEdit ? 'cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-700/60' : 'cursor-default'
              }`}
              title={canEdit ? 'Click để sửa tên danh sách' : list.title}
            >
              {list.title}
            </h3>
          )}

          {/* WIP badge */}
          <span
            className={`text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded-xs shrink-0 border ${
              isLimitReached
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 font-bold'
                : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
            }`}
            title={limit === null ? 'Số lượng thẻ' : `Giới hạn WIP: ${limit} thẻ`}
          >
            {cardCount}
            {limit === null ? '' : `/${limit}`}
          </span>
        </div>

        {/* List Actions Menu */}
        {canEdit && (
        <div ref={menuRef} className="relative shrink-0">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => {
              if (!isMenuOpen) {
                const coords = computeMenuCoords();
                if (coords) setMenuCoords(coords);
                setIsMenuOpen(true);
                setIsSortMenuOpen(false);
              } else {
                setIsMenuOpen(false);
                setIsSortMenuOpen(false);
              }
            }}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer"
            title="Tùy chọn danh sách"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {/* List Dropdown Menu (Rendered in Portal so empty/short lists never clip it) */}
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
                  maxHeight: `${menuCoords.maxHeight}px`,
                  width: '208px',
                  zIndex: 9999,
                }}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="overflow-y-auto bg-white dark:bg-slate-900 rounded-md shadow-lg border border-slate-200 dark:border-slate-800 py-1 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                  Thao tác danh sách
                </div>

                <button
                  type="button"
                  disabled={isLimitReached}
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsAddingCard(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Thêm thẻ mới</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsEditingTitle(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Sửa tên danh sách</span>
                </button>

                <button
                  type="button"
                  disabled={isSettingLimit}
                  onClick={async () => {
                    setIsMenuOpen(false);
                    setIsSettingLimit(true);
                    try {
                      await onSetListLimit(list.id, limit);
                    } finally {
                      setIsSettingLimit(false);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Gauge className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Đặt giới hạn số thẻ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onMoveListRequest(list);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Di chuyển danh sách...</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onCopyListRequest(list);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Sao chép danh sách...</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onMoveAllCardsRequest(list);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Chuyển tất cả thẻ...</span>
                </button>

                {/* Sort Submenu Trigger */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsSortMenuOpen(!isSortMenuOpen)}
                    className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Sắp xếp thẻ theo...</span>
                    </span>
                    <span className="text-[10px] text-slate-400">{isSortMenuOpen ? '▾' : '▸'}</span>
                  </button>

                  {isSortMenuOpen && (
                    <div className="pl-6 pr-2 py-1 space-y-0.5 bg-slate-50 dark:bg-slate-800/60 border-y border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onSortCards(list.id, 'due_date', 'asc');
                        }}
                        className="w-full px-2 py-1 text-left text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Calendar className="w-3 h-3 text-emerald-600" />
                        <span>Ngày hết hạn (Sớm nhất)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onSortCards(list.id, 'title', 'asc');
                        }}
                        className="w-full px-2 py-1 text-left text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ArrowDownAZ className="w-3 h-3 text-blue-600" />
                        <span>Tên thẻ (A → Z)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onSortCards(list.id, 'title', 'desc');
                        }}
                        className="w-full px-2 py-1 text-left text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ArrowUpAZ className="w-3 h-3 text-blue-600" />
                        <span>Tên thẻ (Z → A)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onSortCards(list.id, 'created_at', 'desc');
                        }}
                        className="w-full px-2 py-1 text-left text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Clock className="w-3 h-3 text-purple-600" />
                        <span>Mới nhất trước</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="h-[1px] bg-slate-100 dark:bg-slate-800 my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onArchiveList(list.id);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Lưu trữ danh sách</span>
                </button>
              </div>,
              document.body,
            )}
        </div>
        )}
      </div>

      {/* Cards Scroll Container */}
      <div data-card-scroll className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-0.5">
        {list.cards?.length > 0 ? (
          list.cards.map((card: any, idx: number) => (
            <KanbanCard
              key={card.id}
              card={card}
              index={idx}
              listId={list.id}
              listTitle={list.title}
              canEdit={canEdit}
              onOpenDetail={onOpenCardDetail}
              onCardUpdated={onRefreshBoard}
              onToggleComplete={onToggleCardComplete}
              onMoveCardRequest={onMoveCardRequest}
              onCopyCardRequest={onCopyCardRequest}
              onArchiveCard={onArchiveCard}
              onQuickEditTitle={onQuickEditCardTitle}
              onDragStart={onCardDragStart}
              onDragEnd={onCardDragEnd}
              onDropOnCard={onCardDrop}
              isDraggingCard={draggedCardId === card.id}
              isCardDragActive={draggedSourceListId !== null}
              isDropDisabled={isDropDisabled}
              onShakeError={triggerShake}
              activeUserIds={activeUserIds}
            />
          ))
        ) : (
          !isAddingCard && (
            <div className="py-6 px-3 text-center text-[11px] text-slate-400 dark:text-slate-400 bg-white/50 dark:bg-slate-900/40 rounded-md border border-dashed border-slate-200 dark:border-slate-700">
              {canEdit ? 'Kéo thẻ vào đây hoặc bấm thêm thẻ' : 'Chưa có thẻ nào'}
            </div>
          )
        )}
      </div>

      {/* Bottom Inline Add Card Section (Hidden if limit reached or cannot edit) */}
      {!isLimitReached && canEdit && (
        <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/80">
          {isAddingCard ? (
            <div className="space-y-1.5 animate-in fade-in duration-100">
              <textarea
                ref={cardInputRef}
                rows={2}
                value={newCardTitle}
                onChange={(e) => setNewCardTitle(e.target.value)}
                onKeyDown={handleCardKeyDown}
                placeholder="Nhập tiêu đề cho thẻ này..."
                className="w-full text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md p-2 focus:outline-none focus:border-[#87ceeb] resize-none dark:placeholder:text-slate-500"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCreateCard()}
                  disabled={!newCardTitle.trim() || isSubmittingCard}
                  className="px-2.5 py-1 disabled:opacity-50 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                  style={{
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-primary-contrast, #ffffff)',
                    border: '1px solid var(--color-primary-dark)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isSubmittingCard ? 'Đang thêm...' : 'Thêm thẻ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingCard(false);
                    setNewCardTitle('');
                  }}
                  className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
                  title="Hủy"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setIsAddingCard(true)}
              className="w-full py-1.5 px-2 rounded-md text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/50 dark:hover:bg-slate-700/50 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />
              <span>Thêm thẻ</span>
            </button>
          )}
        </div>
      )}
    </div>
    </div>
  );
}
