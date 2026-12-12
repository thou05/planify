'use client';

import { confirmDialog, alertDialog } from '@/components/ui/AppDialog';
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  Globe,
  Lock,
  Users,
  Shield,
  Trash2,
  UserPlus,
  Loader2,
  Mail,
  Link as LinkIcon,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ShieldCheck,
  Zap,
  Clock,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import CustomSelect from '@/components/ui/CustomSelect';
import {
  canManageBoard,
  canInviteBoardMember,
  canManageBoardMembers,
  BoardPermissionContext,
} from '@/lib/permissions';

interface ShareBoardModalProps {
  isOpen: boolean;
  onClose: () => void;
  board: any;
  workspaceMembers?: any[];
  currentUserId?: string;
  activeUserIds?: Set<string>;
  onUpdated: () => void;
  onMemberAdded?: (member: any) => void;
  onMemberRemoved?: (removedUserId: string) => void;
  onMemberRoleUpdated?: (targetUserId: string, newRole: 'ADMIN' | 'EDITOR' | 'VIEWER') => void;
}

export default function ShareBoardModal({
  isOpen,
  onClose,
  board,
  workspaceMembers = [],
  currentUserId,
  activeUserIds,
  onUpdated,
  onMemberAdded,
  onMemberRemoved,
  onMemberRoleUpdated,
}: ShareBoardModalProps) {
  const [activeTab, setActiveTab] = useState<'members' | 'invites'>('members');
  const [copied, setCopied] = useState(false);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);

  // Members Tab State
  const [members, setMembers] = useState<any[]>(() => board?.members || []);
  const [removingUserIds, setRemovingUserIds] = useState<Set<string>>(() => new Set());
  const pendingRemovedIdsRef = useRef<Set<string>>(new Set());
  const pendingAddedMembersRef = useRef<Map<string, any>>(new Map());
  const confirmingRemoveRef = useRef(false);
  const [selectedWsUserId, setSelectedWsUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState<'ADMIN' | 'EDITOR' | 'VIEWER'>('EDITOR');
  const [isAdding, setIsAdding] = useState(false);
  const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);
  const [currentVisibility, setCurrentVisibility] = useState<'WORKSPACE' | 'PRIVATE' | 'PUBLIC'>(
    board?.visibility || 'WORKSPACE'
  );
  const [confirmingVisibility, setConfirmingVisibility] = useState<'WORKSPACE' | 'PRIVATE' | 'PUBLIC' | null>(
    null
  );

  // Editor Join Mode State
  const [editorJoinMode, setEditorJoinMode] = useState<'REQUEST' | 'AUTO_WORKSPACE'>(
    board?.editor_join_mode || 'REQUEST'
  );
  const [isUpdatingEditorMode, setIsUpdatingEditorMode] = useState(false);

  // Editor Requests State
  const [editorRequests, setEditorRequests] = useState<any[]>([]);
  const [loadingEditorRequests, setLoadingEditorRequests] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  // Invites Tab State
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'EDITOR' | 'VIEWER'>('EDITOR');
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<any[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [latestInviteLink, setLatestInviteLink] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const isWsAdminUser = Boolean(
    board?.isWorkspaceAdmin ||
      board?.isWorkspaceOwner ||
      (currentUserId &&
        workspaceMembers.some(
          (wm) =>
            (wm.user_id === currentUserId || wm.user?.id === currentUserId) &&
            (wm.role === 'ADMIN' || wm.role === 'OWNER')
        ))
  );

  const isGuest = Boolean(
    board?.isGuest ??
      (board && !board?.isWorkspaceOwner && !isWsAdminUser && !board?.isWorkspaceMember)
  );

  const permCtx: BoardPermissionContext = {
    boardRole: board?.currentUserBoardRole || null,
    isWorkspaceOwner: Boolean(board?.isWorkspaceOwner),
    isWorkspaceAdmin: isWsAdminUser,
    isWorkspaceMember: Boolean(board?.isWorkspaceMember),
    isGuest,
    canEdit: board?.canEdit,
    canManageBoard: board?.canManageBoard,
    canManageMembers: board?.canManageMembers,
    canInviteMembers: isGuest ? false : board?.canInviteMembers,
    canDelete: board?.canDelete,
    canChangeVisibility: board?.canChangeVisibility,
  };

  const canChangeVisibility = Boolean(
    !isGuest &&
      (board?.canChangeVisibility ||
        isWsAdminUser ||
        board?.isWorkspaceOwner ||
        canManageBoard(permCtx) ||
        canManageBoardMembers(permCtx))
  );

  const canManageMembers = !isGuest && (isWsAdminUser || canManageBoardMembers(permCtx));

  const canInviteMembers = !isGuest && (isWsAdminUser || canInviteBoardMember(permCtx));

  const canManageEditorJoinMode = Boolean(
    !isGuest &&
      (isWsAdminUser ||
        board?.currentUserBoardRole === 'ADMIN' ||
        board?.isWorkspaceOwner ||
        canManageBoard(permCtx))
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const boardUrl = `${origin}/boards/${board?.id}`;

  const fetchEditorRequests = async () => {
    if (!board?.id) return;
    setLoadingEditorRequests(true);
    try {
      const res = await apiClient<any[]>(`/boards/${board.id}/editor-requests`);
      if (res.success && res.data) {
        setEditorRequests(res.data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingEditorRequests(false);
    }
  };

  const fetchPendingInvites = async () => {
    if (!board?.id || !canManageMembers) return;
    setLoadingInvites(true);
    try {
      const res = await apiClient<any[]>(`/boards/${board.id}/invites`);
      if (res.success && res.data) {
        setPendingInvites(res.data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingInvites(false);
    }
  };

  useEffect(() => {
    const incoming = (board?.members || []).filter(
      (m: any) => !pendingRemovedIdsRef.current.has(m.user_id || m.user?.id)
    );
    const incomingIds = new Set(incoming.map((m: any) => m.user_id || m.user?.id));
    const merged = [...incoming];
    pendingAddedMembersRef.current.forEach((pendingMember, uid) => {
      if (!incomingIds.has(uid) && !pendingRemovedIdsRef.current.has(uid)) {
        merged.push(pendingMember);
      }
    });
    setMembers(merged);
  }, [board?.members]);

  useEffect(() => {
    if (board?.visibility) {
      setCurrentVisibility(board.visibility);
    }
    if (board?.editor_join_mode) {
      setEditorJoinMode(board.editor_join_mode);
    }
  }, [board?.visibility, board?.editor_join_mode]);

  useEffect(() => {
    if (isOpen && board?.id) {
      setError('');
      setSuccessMsg('');
      setConfirmingVisibility(null);
      if (board.visibility) {
        setCurrentVisibility(board.visibility);
      }
      if (board.editor_join_mode) {
        setEditorJoinMode(board.editor_join_mode);
      }
      setLatestInviteLink(null);
      if (!canInviteMembers && activeTab === 'invites') {
        setActiveTab('members');
      }
      if (canManageEditorJoinMode) {
        fetchEditorRequests();
      }
      if (activeTab === 'invites' && canManageMembers) {
        fetchPendingInvites();
      }
    }
  }, [isOpen, board?.id, activeTab, canManageEditorJoinMode, canManageMembers, canInviteMembers]);

  if (!isOpen || !board || (!canManageMembers && !canInviteMembers)) return null;

  const handleCopyBoardUrl = () => {
    navigator.clipboard.writeText(boardUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyInviteLink = () => {
    if (latestInviteLink) {
      navigator.clipboard.writeText(latestInviteLink);
      setCopiedInviteLink(true);
      setTimeout(() => setCopiedInviteLink(false), 2500);
    }
  };

  const handleRequestVisibilityChange = (newVisibility: 'WORKSPACE' | 'PRIVATE' | 'PUBLIC') => {
    if (!canChangeVisibility || newVisibility === currentVisibility) return;
    setError('');
    setConfirmingVisibility(newVisibility);
  };

  const handleConfirmVisibilityChange = async () => {
    if (!canChangeVisibility || !confirmingVisibility || !board?.id) return;
    const targetVisibility = confirmingVisibility;
    const previousVisibility = currentVisibility;

    // Cập nhật state tức thì (Optimistic 0ms lag)
    setCurrentVisibility(targetVisibility);
    setConfirmingVisibility(null);
    setIsUpdatingVisibility(true);
    setError('');

    try {
      const res = await apiClient(`/boards/${board.id}`, {
        method: 'PATCH',
        data: { visibility: targetVisibility },
      });
      if (res.success) {
        onUpdated();
      } else {
        // Rollback nếu có lỗi
        setCurrentVisibility(previousVisibility);
        setError(res.message || 'Không thể cập nhật quyền hiển thị');
      }
    } catch (err: any) {
      setCurrentVisibility(previousVisibility);
      setError(err.message || 'Không thể cập nhật quyền hiển thị');
    } finally {
      setIsUpdatingVisibility(false);
    }
  };

  const handleUpdateEditorJoinMode = async (nextMode: 'REQUEST' | 'AUTO_WORKSPACE') => {
    if (!canManageEditorJoinMode || nextMode === editorJoinMode || !board?.id) return;
    const prevMode = editorJoinMode;
    setEditorJoinMode(nextMode);
    setIsUpdatingEditorMode(true);
    setError('');

    try {
      const res = await apiClient(`/boards/${board.id}`, {
        method: 'PATCH',
        data: { editor_join_mode: nextMode },
      });
      if (res.success) {
        onUpdated?.();
      } else {
        setEditorJoinMode(prevMode);
        setError(res.message || 'Không thể cập nhật chế độ tham gia biên tập');
      }
    } catch (err: any) {
      setEditorJoinMode(prevMode);
      setError(err.message || 'Không thể cập nhật chế độ tham gia biên tập');
    } finally {
      setIsUpdatingEditorMode(false);
    }
  };

  const handleApproveEditorRequest = async (targetUserId: string) => {
    if (!board?.id || !targetUserId) return;
    const matchedReq = editorRequests.find((r: any) => (r.user_id || r.user?.id) === targetUserId);
    setProcessingRequestId(targetUserId);
    setError('');
    try {
      const res = await apiClient(`/boards/${board.id}/editor-requests/${targetUserId}/approve`, {
        method: 'POST',
      });
      if (res.success) {
        setSuccessMsg(res.message || 'Đã duyệt quyền Biên tập viên thành công!');
        setEditorRequests((prev) => prev.filter((r: any) => (r.user_id || r.user?.id) !== targetUserId));
        const approvedMember = {
          id: `approved-${targetUserId}`,
          board_id: board.id,
          user_id: targetUserId,
          role: 'EDITOR' as const,
          user: matchedReq?.user || { id: targetUserId, name: 'Thành viên' },
        };
        setMembers((prev) => {
          const exists = prev.some((m) => (m.user_id || m.user?.id) === targetUserId);
          return exists
            ? prev.map((m) => ((m.user_id || m.user?.id) === targetUserId ? { ...m, role: 'EDITOR' } : m))
            : [...prev, approvedMember];
        });
        onMemberAdded?.(approvedMember);
        await fetchEditorRequests();
        onUpdated();
      } else {
        setError(res.message || 'Không thể duyệt yêu cầu');
      }
    } catch (err: any) {
      setError(err.message || 'Không thể duyệt yêu cầu');
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleRejectEditorRequest = async (targetUserId: string) => {
    if (!board?.id || !targetUserId) return;
    if (!(await confirmDialog({ title: 'Từ chối yêu cầu', message: 'Bạn có chắc muốn từ chối yêu cầu trở thành Biên tập viên này?', variant: 'danger', confirmText: 'Từ chối' }))) return;
    setProcessingRequestId(targetUserId);
    setError('');
    try {
      const res = await apiClient(`/boards/${board.id}/editor-requests/${targetUserId}/reject`, {
        method: 'POST',
      });
      if (res.success) {
        setSuccessMsg(res.message || 'Đã từ chối yêu cầu biên tập');
        await fetchEditorRequests();
      } else {
        setError(res.message || 'Không thể từ chối yêu cầu');
      }
    } catch (err: any) {
      setError(err.message || 'Không thể từ chối yêu cầu');
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWsUserId || !board?.id) return;

    const targetUserId = selectedWsUserId;
    const assignedRole: 'ADMIN' | 'EDITOR' | 'VIEWER' = canManageMembers ? selectedRole : 'EDITOR';
    const wsMember = workspaceMembers.find(
      (m: any) => (m.user_id || m.user?.id) === targetUserId
    );
    const optimisticMember = {
      id: `temp-member-${targetUserId}`,
      board_id: board.id,
      user_id: targetUserId,
      role: assignedRole,
      joined_at: new Date().toISOString(),
      user: wsMember?.user || {
        id: targetUserId,
        name: wsMember?.name || 'Thành viên',
        email: wsMember?.email,
        avatar: wsMember?.avatar,
      },
    };

    const upsertMember = (memberToUpsert: any) => {
      const uid = memberToUpsert.user_id || memberToUpsert.user?.id;
      setMembers((prev) => {
        const exists = prev.some((m) => (m.user_id || m.user?.id) === uid);
        return exists
          ? prev.map((m) => ((m.user_id || m.user?.id) === uid ? { ...m, ...memberToUpsert } : m))
          : [...prev, memberToUpsert];
      });
    };

    setIsAdding(true);
    setError('');
    pendingRemovedIdsRef.current.delete(targetUserId);
    pendingAddedMembersRef.current.set(targetUserId, optimisticMember);
    upsertMember(optimisticMember);
    onMemberAdded?.(optimisticMember);
    setSelectedWsUserId('');

    try {
      const res = await apiClient<any>(`/boards/${board.id}/members`, {
        method: 'POST',
        data: {
          userId: targetUserId,
          role: assignedRole,
        },
      });
      if (res.success !== false) {
        const serverMember = res.data?.user_id || res.data?.user ? res.data : optimisticMember;
        pendingAddedMembersRef.current.delete(targetUserId);
        upsertMember(serverMember);
        onMemberAdded?.(serverMember);
        onUpdated();
      } else {
        pendingAddedMembersRef.current.delete(targetUserId);
        setMembers((prev) => prev.filter((m) => (m.user_id || m.user?.id) !== targetUserId));
        onMemberRemoved?.(targetUserId);
        setSelectedWsUserId(targetUserId);
        setError(res.message || 'Không thể thêm thành viên');
        onUpdated();
      }
    } catch (err: any) {
      pendingAddedMembersRef.current.delete(targetUserId);
      setMembers((prev) => prev.filter((m) => (m.user_id || m.user?.id) !== targetUserId));
      onMemberRemoved?.(targetUserId);
      setSelectedWsUserId(targetUserId);
      setError(err.message || 'Không thể thêm thành viên');
      onUpdated();
    } finally {
      setIsAdding(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    setIsSendingInvite(true);
    setError('');
    setSuccessMsg('');
    setLatestInviteLink(null);

    try {
      const normalizedEmail = inviteEmail.trim().toLowerCase();
      const effectiveRole = canManageMembers
        ? workspaceMembers.length > 0 && !isInviteEmailWsMember && inviteRole === 'ADMIN'
          ? 'EDITOR'
          : inviteRole
        : 'EDITOR';
      const res = await apiClient<any>(`/boards/${board.id}/invites`, {
        method: 'POST',
        data: {
          email: normalizedEmail,
          role: effectiveRole,
        },
      });

      if (res.success && res.data) {
        const newInvite = res.data.invite;
        const token = newInvite?.token;
        if (token) {
          const link = `${origin}/invite/${token}`;
          setLatestInviteLink(link);
        }
        setSuccessMsg(res.data.message || 'Tạo lời mời thành công!');
        setInviteEmail('');
        if (canManageMembers) {
          if (newInvite?.id) {
            setPendingInvites((prev) =>
              prev.some((inv) => inv.id === newInvite.id) ? prev : [newInvite, ...prev]
            );
          }
          void fetchPendingInvites();
        }
      }
    } catch (err: any) {
      setError(err.message || 'Không thể gửi lời mời, vui lòng thử lại');
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (
      !(await confirmDialog({
        title: 'Xác nhận thu hồi lời mời',
        message: 'Bạn có chắc chắn muốn thu hồi lời mời này không? Liên kết mời sẽ không còn hiệu lực.',
        variant: 'danger',
        confirmText: 'Thu hồi',
        cancelText: 'Hủy',
      }))
    ) {
      return;
    }

    const prevInvites = pendingInvites;
    setPendingInvites((prev) => prev.filter((inv) => inv.id !== inviteId));

    try {
      const res = await apiClient(`/boards/${board.id}/invites/${inviteId}`, {
        method: 'DELETE',
      });
      if (res.success !== false) {
        void fetchPendingInvites();
      } else {
        setPendingInvites(prevInvites);
        void alertDialog({
          title: 'Không thể thu hồi lời mời',
          message: res.message || 'Không thể thu hồi lời mời',
          variant: 'error',
        });
      }
    } catch (err: any) {
      setPendingInvites(prevInvites);
      void alertDialog({
        title: 'Không thể thu hồi lời mời',
        message: err?.message || 'Không thể thu hồi lời mời',
        variant: 'error',
      });
    }
  };

  const handleUpdateRole = async (targetUserId: string, newRole: 'ADMIN' | 'EDITOR' | 'VIEWER') => {
    if (!targetUserId || !board?.id) return;
    const prevMembers = members;
    setMembers((prev) =>
      prev.map((item) =>
        (item.user_id || item.user?.id) === targetUserId ? { ...item, role: newRole } : item
      )
    );

    try {
      const res = await apiClient(`/boards/${board.id}/members/${targetUserId}`, {
        method: 'PATCH',
        data: { role: newRole },
      });
      if (res.success !== false) {
        onMemberRoleUpdated?.(targetUserId, newRole);
        onUpdated();
      } else {
        setMembers(prevMembers);
        void alertDialog({
          title: 'Không thể đổi vai trò',
          message: res.message || 'Không thể đổi vai trò',
          variant: 'error',
        });
      }
    } catch (err: any) {
      setMembers(prevMembers);
      void alertDialog({
        title: 'Không thể đổi vai trò',
        message: err?.message || 'Không thể đổi vai trò',
        variant: 'error',
      });
    }
  };

  const handleRemoveMember = async (member: any) => {
    const targetUserId = member.user_id || member.user?.id;
    if (!targetUserId || !board?.id) return;
    if (confirmingRemoveRef.current || pendingRemovedIdsRef.current.has(targetUserId)) return;

    const memberName = member.user?.name || member.user?.email || 'thành viên này';
    confirmingRemoveRef.current = true;
    let confirmed = false;
    try {
      confirmed = await confirmDialog({
        title: 'Xác nhận xóa thành viên',
        message: (
          <span>
            Bạn có chắc chắn muốn xóa{' '}
            <strong className="font-semibold text-slate-900 dark:text-slate-100">{memberName}</strong> khỏi bảng này không? Thành viên sẽ mất quyền truy cập và bị gỡ khỏi tất cả các thẻ đang được phân công trên bảng.
          </span>
        ),
        variant: 'danger',
        confirmText: 'Xác nhận xóa',
        cancelText: 'Hủy',
      });
    } finally {
      confirmingRemoveRef.current = false;
    }
    if (!confirmed) return;

    const restoreMember = () => {
      pendingRemovedIdsRef.current.delete(targetUserId);
      setMembers((prev) => {
        const exists = prev.some((item) => (item.user_id || item.user?.id) === targetUserId);
        return exists ? prev : [...prev, member];
      });
      onUpdated();
    };

    pendingRemovedIdsRef.current.add(targetUserId);
    setRemovingUserIds((prev) => {
      const next = new Set(prev);
      next.add(targetUserId);
      return next;
    });
    setError('');
    setMembers((prev) => prev.filter((item) => (item.user_id || item.user?.id) !== targetUserId));
    onMemberRemoved?.(targetUserId);

    try {
      const res = await apiClient(`/boards/${board.id}/members/${targetUserId}`, {
        method: 'DELETE',
      });
      if (res.success !== false) {
        pendingRemovedIdsRef.current.delete(targetUserId);
        onUpdated();
      } else {
        restoreMember();
        void alertDialog({
          title: 'Không thể xóa thành viên',
          message: res.message || 'Không thể xóa thành viên khỏi bảng.',
          variant: 'error',
        });
      }
    } catch (err: any) {
      restoreMember();
      void alertDialog({
        title: 'Không thể xóa thành viên',
        message: err?.message || 'Không thể xóa thành viên khỏi bảng.',
        variant: 'error',
      });
    } finally {
      pendingRemovedIdsRef.current.delete(targetUserId);
      setRemovingUserIds((prev) => {
        const next = new Set(prev);
        next.delete(targetUserId);
        return next;
      });
    }
  };

  const existingBoardUserIds = new Set(
    members.map((m: any) => m.user_id || m.user?.id).filter(Boolean)
  );
  const availableWsMembers = workspaceMembers.filter(
    (m: any) => !existingBoardUserIds.has(m.user_id || m.user?.id) && m.role !== 'GUEST'
  );

  const normalizedInviteEmail = inviteEmail.trim().toLowerCase();
  const isInviteEmailWsMember = Boolean(
    normalizedInviteEmail &&
      workspaceMembers.some(
        (wm: any) =>
          wm.role !== 'GUEST' &&
          (wm.user?.email || wm.email || '').toLowerCase() === normalizedInviteEmail
      )
  );
  const allowInviteAsAdmin =
    canManageMembers &&
    (workspaceMembers.length === 0 || !normalizedInviteEmail.includes('@') || isInviteEmailWsMember);

  return (
    <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-900/40 dark:bg-black/65 backdrop-blur-xs animate-fade-in">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-6 sm:p-7 relative shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className="w-9 h-9 rounded-md bg-[#f28d8d] flex items-center justify-center text-white shadow-2xs">
            <Share2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Chia sẻ & Quyền truy cập</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Bảng: {board.name}</p>
          </div>
        </div>

        {/* Tab Buttons */}
        <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 mb-4">
          <button
            type="button"
            onClick={() => setActiveTab('members')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'members'
                ? 'bg-[#f28d8d] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Thành viên ({members.length})</span>
            {canManageEditorJoinMode && editorRequests.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-xs bg-amber-500 text-white text-[10px] font-mono leading-none">
                {editorRequests.length}
              </span>
            )}
          </button>

          {canInviteMembers && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('invites');
                if (canManageMembers) {
                  fetchPendingInvites();
                }
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 relative ${
                activeTab === 'invites'
                  ? 'bg-[#f28d8d] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Mời qua Email / Liên kết</span>
              {canManageMembers && pendingInvites.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-xs bg-red-600 text-white text-[10px] font-mono leading-none">
                  {pendingInvites.length}
                </span>
              )}
            </button>
          )}
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-md bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800 text-red-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Scrollable Container */}
        <div className="overflow-y-auto space-y-5 flex-1 pr-1">
          {/* TAB 1: MEMBERS */}
          {activeTab === 'members' && (
            <>
              {/* Copy Direct Board URL */}
              <div className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Liên kết trực tiếp tới Board</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={boardUrl}
                    className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md select-all font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                  />
                  <button
                    onClick={handleCopyBoardUrl}
                    className="px-3 py-1.5 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-2xs"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                  </button>
                </div>
              </div>

              {/* Visibility Setting (Admin only) */}
              {canChangeVisibility && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Quyền hiển thị (Visibility)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={isUpdatingVisibility}
                      onClick={() => handleRequestVisibilityChange('WORKSPACE')}
                      className={`p-2.5 rounded-md text-left border transition-all cursor-pointer ${
                        currentVisibility === 'WORKSPACE'
                          ? 'bg-[#ffc0cb]/20 dark:bg-rose-950/40 border-[#f28d8d] text-[#d86969] dark:text-[#f28d8d] ring-1 ring-[#f28d8d]/30 font-semibold'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-0.5">
                        <div className="flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" />
                          <span>Không gian</span>
                        </div>
                        {currentVisibility === 'WORKSPACE' && <Check className="w-3.5 h-3.5 text-[#d86969] dark:text-[#f28d8d]" />}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        Mọi thành viên Workspace
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isUpdatingVisibility}
                      onClick={() => handleRequestVisibilityChange('PRIVATE')}
                      className={`p-2.5 rounded-md text-left border transition-all cursor-pointer ${
                        currentVisibility === 'PRIVATE'
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 ring-1 ring-rose-200 dark:ring-rose-800 font-semibold'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-0.5">
                        <div className="flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>Riêng tư</span>
                        </div>
                        {currentVisibility === 'PRIVATE' && <Check className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        Chỉ thành viên Board
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isUpdatingVisibility}
                      onClick={() => handleRequestVisibilityChange('PUBLIC')}
                      className={`p-2.5 rounded-md text-left border transition-all cursor-pointer ${
                        currentVisibility === 'PUBLIC'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-800 font-semibold'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-0.5">
                        <div className="flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Công khai</span>
                        </div>
                        {currentVisibility === 'PUBLIC' && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        Bất kỳ ai có liên kết
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* Editor Join Mode Setting (Admin only) */}
              {canManageEditorJoinMode && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Chế độ tham gia Biên tập (Editor Join Mode)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isUpdatingEditorMode}
                      onClick={() => handleUpdateEditorJoinMode('REQUEST')}
                      className={`p-2.5 rounded-md text-left border transition-all cursor-pointer ${
                        editorJoinMode === 'REQUEST'
                          ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 ring-1 ring-blue-200 dark:ring-blue-800 font-semibold'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-0.5">
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Yêu cầu phê duyệt (Mặc định)</span>
                        </div>
                        {editorJoinMode === 'REQUEST' && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        Người xem gửi yêu cầu và đợi Quản trị viên duyệt để làm Biên tập viên
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isUpdatingEditorMode}
                      onClick={() => handleUpdateEditorJoinMode('AUTO_WORKSPACE')}
                      className={`p-2.5 rounded-md text-left border transition-all cursor-pointer ${
                        editorJoinMode === 'AUTO_WORKSPACE'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-800 font-semibold'
                          : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold mb-0.5">
                        <div className="flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Tự động duyệt cho Workspace</span>
                        </div>
                        {editorJoinMode === 'AUTO_WORKSPACE' && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        Thành viên Workspace tự động chuyển lên Biên tập viên ngay lập tức
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* Add Member from Workspace */}
              {canInviteMembers && availableWsMembers.length > 0 && (
                <form onSubmit={handleAddMember} className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                    Thêm trực tiếp thành viên từ Không gian làm việc
                  </span>
                  <div className="flex gap-2 items-center">
                    <div className="flex-1 min-w-0">
                      <CustomSelect
                        value={selectedWsUserId}
                        onChange={(val) => setSelectedWsUserId(val)}
                        options={availableWsMembers.map((m: any) => ({
                          value: m.user_id,
                          label: m.user?.name || 'Thành viên',
                          extra: m.user?.email ? `(${m.user.email})` : undefined,
                        }))}
                        placeholder="-- Chọn thành viên Workspace --"
                        size="sm"
                      />
                    </div>

                    {canManageMembers ? (
                      <div className="w-32 shrink-0">
                        <CustomSelect
                          value={selectedRole}
                          onChange={(val) => setSelectedRole(val as any)}
                          options={[
                            { value: 'EDITOR', label: 'Biên tập' },
                            { value: 'VIEWER', label: 'Chỉ xem' },
                            { value: 'ADMIN', label: 'Admin' },
                          ]}
                          size="sm"
                        />
                      </div>
                    ) : (
                      <span className="w-28 px-2.5 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center">
                        Biên tập
                      </span>
                    )}

                    <button
                      type="submit"
                      disabled={isAdding || !selectedWsUserId}
                      className="px-3.5 py-1.5 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 transition-colors shadow-2xs h-8"
                    >
                      {isAdding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Thêm'}
                    </button>
                  </div>
                </form>
              )}

              {/* Pending Editor Requests Section */}
              {canManageEditorJoinMode && editorRequests.length > 0 && (
                <div className="p-3.5 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      Yêu cầu cấp quyền Biên tập viên đang chờ duyệt ({editorRequests.length})
                    </span>
                    {loadingEditorRequests && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 dark:text-amber-400" />}
                  </div>

                  <div className="space-y-2">
                    {editorRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-3 shadow-2xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {req.user?.avatar ? (
                            <img src={req.user.avatar} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-xs font-bold shrink-0">
                              {req.user?.name?.charAt(0) || '?'}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {req.user?.name || req.user?.email || 'Người dùng'}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {req.user?.email} {req.note ? `• "${req.note}"` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={processingRequestId === req.user_id}
                            onClick={() => handleApproveEditorRequest(req.user_id)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {processingRequestId === req.user_id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              'Duyệt làm Editor'
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={processingRequestId === req.user_id}
                            onClick={() => handleRejectEditorRequest(req.user_id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-950/40 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            Từ chối
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Members List in Board */}
              <div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Thành viên trong Board ({members.length})
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                  {members.map((m: any) => {
                    const memberUserId = m.user_id || m.user?.id;
                    const isSelf = memberUserId === currentUserId;
                    const canEditRole = canManageMembers && !isSelf;
                    const isRemovingThis = removingUserIds.has(memberUserId);
                    const isMemberGuest = m.isGuest === true;
                    const memberRoleOptions = isMemberGuest
                      ? [
                          { value: 'EDITOR', label: 'Biên tập' },
                          { value: 'VIEWER', label: 'Chỉ xem' },
                        ]
                      : [
                          { value: 'ADMIN', label: 'Quản trị viên' },
                          { value: 'EDITOR', label: 'Biên tập' },
                          { value: 'VIEWER', label: 'Chỉ xem' },
                        ];

                    return (
                      <div key={m.id || memberUserId} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="relative w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 font-bold text-xs shrink-0">
                            {m.user?.avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={m.user.avatar} alt="avatar" className="w-full h-full rounded-full object-cover" />
                            ) : (
                              <span>{m.user?.name?.charAt(0).toUpperCase() || 'U'}</span>
                            )}
                            {activeUserIds?.has(m.user_id || m.user?.id) && (
                              <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border-2 border-white dark:border-slate-900"></span>
                              </span>
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span>{m.user?.name}</span>
                              {isSelf && <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">(Bạn)</span>}
                              {activeUserIds?.has(m.user_id || m.user?.id) ? (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1 shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                  Đang online
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">Ngoại tuyến</span>
                              )}
                            </div>
                            {m.user?.email && (canManageMembers || !isGuest) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.user.email}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {canEditRole ? (
                            <div className="w-36">
                              <CustomSelect
                                value={m.role === 'MEMBER' ? 'EDITOR' : m.role}
                                onChange={(val) => handleUpdateRole(memberUserId, val as any)}
                                options={memberRoleOptions}
                                size="sm"
                              />
                            </div>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold border border-slate-200 dark:border-slate-700">
                              {m.role === 'ADMIN' ? 'Quản trị viên' : m.role === 'VIEWER' ? 'Chỉ xem' : 'Biên tập viên'}
                            </span>
                          )}

                          {canEditRole && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRemoveMember(m);
                              }}
                              disabled={isRemovingThis}
                              className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-950/40 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                              title="Xóa khỏi Board"
                            >
                              {isRemovingThis ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: INVITES VIA EMAIL / LINK */}
          {activeTab === 'invites' && canInviteMembers && (
            <div className="space-y-5">
              {/* Send Invite Form */}
              <form onSubmit={handleSendInvite} className="p-4 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                  <span>Gửi lời mời tham gia Bảng qua email</span>
                </span>

                <div className="flex flex-col sm:flex-row gap-2 items-center">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => {
                      const nextEmail = e.target.value;
                      setInviteEmail(nextEmail);
                      const nextNorm = nextEmail.trim().toLowerCase();
                      if (
                        workspaceMembers.length > 0 &&
                        nextNorm.includes('@') &&
                        inviteRole === 'ADMIN' &&
                        !workspaceMembers.some(
                          (wm: any) =>
                            wm.role !== 'GUEST' &&
                            (wm.user?.email || wm.email || '').toLowerCase() === nextNorm
                        )
                      ) {
                        setInviteRole('EDITOR');
                      }
                    }}
                    placeholder="Nhập email đồng nghiệp..."
                    className="w-full sm:flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md placeholder:text-slate-400 dark:placeholder:text-slate-500 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                  />

                  {canManageMembers ? (
                    <div className="w-full sm:w-40 shrink-0">
                      <CustomSelect
                        value={allowInviteAsAdmin ? inviteRole : inviteRole === 'ADMIN' ? 'EDITOR' : inviteRole}
                        onChange={(val) => setInviteRole(val as any)}
                        options={
                          allowInviteAsAdmin
                            ? [
                                { value: 'EDITOR', label: 'Biên tập viên' },
                                { value: 'VIEWER', label: 'Chỉ xem' },
                                { value: 'ADMIN', label: 'Quản trị viên' },
                              ]
                            : [
                                { value: 'EDITOR', label: 'Biên tập viên' },
                                { value: 'VIEWER', label: 'Chỉ xem' },
                              ]
                        }
                        size="sm"
                      />
                    </div>
                  ) : (
                    <span className="w-full sm:w-36 px-3 py-2 text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center">
                      Biên tập viên
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={isSendingInvite || !inviteEmail.trim()}
                    className="w-full sm:w-auto px-4 py-2 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 transition-colors shadow-2xs h-9"
                  >
                    {isSendingInvite ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Mail className="w-3.5 h-3.5" />
                    )}
                    <span>Tạo lời mời</span>
                  </button>
                </div>
                {canManageMembers && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lưu ý: Người ngoài Không gian làm việc (Khách) chỉ có thể được mời với vai trò{' '}
                    <strong className="font-semibold text-slate-700 dark:text-slate-300">Biên tập viên</strong> hoặc{' '}
                    <strong className="font-semibold text-slate-700 dark:text-slate-300">Chỉ xem</strong>.
                  </p>
                )}
              </form>

              {/* Display Generated Invite Link */}
              {latestInviteLink && (
                <div className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 animate-fade-in">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                    <LinkIcon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                    <span>Liên kết mời tham gia Board vừa tạo (có hiệu lực 7 ngày):</span>
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={latestInviteLink}
                      className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md font-mono select-all text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#87ceeb] focus:ring-1 focus:ring-[#87ceeb]/40"
                    />
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="px-3.5 py-1.5 bg-[#f28d8d] hover:bg-[#e57a7a] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-2xs"
                    >
                      {copiedInviteLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedInviteLink ? 'Đã chép' : 'Sao chép'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Pending Invites List (Admin only) */}
              {canManageMembers && (
                <div>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Lời mời đang chờ ({pendingInvites.length})
                  </div>

                  {loadingInvites ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-slate-700 dark:text-slate-300" />
                      <span>Đang tải danh sách lời mời...</span>
                    </div>
                  ) : pendingInvites.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      Chưa có lời mời đang chờ nào cho Bảng này.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                      {pendingInvites.map((inv: any) => (
                        <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                              <span>{inv.email}</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold font-mono">
                                {inv.role}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                              <span>Mời bởi: {inv.inviter?.name || 'Admin'}</span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                Hạn: {new Date(inv.expired_at).toLocaleDateString('vi-VN')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const link = `${origin}/invite/${inv.token}`;
                                navigator.clipboard.writeText(link);
                                void alertDialog({ message: 'Đã sao chép liên kết mời!', variant: 'success' });
                              }}
                              className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                              title="Sao chép liên kết"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="px-2.5 py-1 rounded-md border border-red-300 dark:border-rose-700 text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-950/40 text-xs font-semibold cursor-pointer transition-colors"
                            >
                              Thu hồi
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal for Visibility Change */}
      {confirmingVisibility && canChangeVisibility && (
        <div className="fixed inset-0 z-80 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 p-5 sm:p-6 relative animate-in zoom-in-95 duration-150 space-y-4">
            <button
              type="button"
              onClick={() => setConfirmingVisibility(null)}
              className="absolute top-3.5 right-3.5 p-1 rounded-md text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                  confirmingVisibility === 'PRIVATE'
                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                    : confirmingVisibility === 'PUBLIC'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                    : 'bg-[#ffc0cb]/30 dark:bg-rose-950/40 text-[#d86969] dark:text-[#f28d8d]'
                }`}
              >
                {confirmingVisibility === 'PRIVATE' ? (
                  <Lock className="w-5 h-5" />
                ) : confirmingVisibility === 'PUBLIC' ? (
                  <Globe className="w-5 h-5" />
                ) : (
                  <Users className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {confirmingVisibility === 'PRIVATE'
                    ? 'Đổi sang Riêng tư (Private)?'
                    : confirmingVisibility === 'PUBLIC'
                    ? 'Đổi sang Công khai (Public)?'
                    : 'Đổi sang Không gian làm việc?'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                  Xác nhận thay đổi quyền hiển thị của Bảng
                </p>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {confirmingVisibility === 'PRIVATE' && (
                <span>
                  Chỉ những thành viên <strong>được mời trực tiếp</strong> vào Bảng mới có thể xem và truy cập. Các thành viên khác trong Workspace sẽ không thể thấy hoặc mở bảng này nữa.
                </span>
              )}
              {confirmingVisibility === 'PUBLIC' && (
                <span>
                  Bất kỳ ai có đường liên kết đều có thể <strong>xem nội dung</strong> của Bảng này (chế độ chỉ xem đối với người ngoài). Hãy đảm bảo Bảng không chứa dữ liệu nhạy cảm.
                </span>
              )}
              {confirmingVisibility === 'WORKSPACE' && (
                <span>
                  <strong>Mọi thành viên</strong> trong Không gian làm việc này đều có quyền tìm thấy, xem và làm việc trên Bảng này.
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmingVisibility(null)}
                disabled={isUpdatingVisibility}
                className="px-3 py-1.5 rounded-md text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isUpdatingVisibility}
                onClick={handleConfirmVisibilityChange}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                  confirmingVisibility === 'PRIVATE'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : confirmingVisibility === 'PUBLIC'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-[#f28d8d] hover:bg-[#e57a7a]'
                }`}
              >
                {isUpdatingVisibility && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>
                  {confirmingVisibility === 'PRIVATE'
                    ? 'Chuyển sang Riêng tư'
                    : confirmingVisibility === 'PUBLIC'
                    ? 'Chuyển sang Công khai'
                    : 'Chuyển sang Không gian'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
