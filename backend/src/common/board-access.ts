import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../integrations/supabase/supabase.service';

export interface BoardAccessContext {
  board: {
    id: string;
    name?: string;
    description?: string | null;
    workspace_id: string | null;
    visibility: 'PRIVATE' | 'WORKSPACE' | 'PUBLIC' | string;
    is_archived?: boolean;
    workspace?: { owner_id?: string } | null;
  };
  isWorkspaceOwner: boolean;
  isWorkspaceAdmin: boolean;
  isWorkspaceMember: boolean;
  isBoardMember: boolean;
  isGuest: boolean;
  isPublicNonMember: boolean;
  boardRole: 'ADMIN' | 'EDITOR' | 'VIEWER';
  canRead: boolean;
  canEdit: boolean;
  canManageBoard: boolean;
}

export async function resolveBoardAccessContext(
  db: SupabaseService,
  boardId: string,
  userId: string,
): Promise<BoardAccessContext> {
  const { data: board, error } = await db
    .from('boards')
    .select('id, name, description, workspace_id, visibility, is_archived, workspace:workspaces(owner_id)')
    .eq('id', boardId)
    .maybeSingle();

  if (error || !board) {
    throw new NotFoundException('Không tìm thấy bảng');
  }

  const workspaceObj = Array.isArray(board.workspace) ? board.workspace[0] : board.workspace;
  const isWorkspaceOwner = Boolean(
    board.workspace_id && (workspaceObj as any)?.owner_id === userId,
  );

  const [{ data: boardMember }, { data: wsMember }] = await Promise.all([
    db
      .from('board_members')
      .select('id, role')
      .eq('board_id', boardId)
      .eq('user_id', userId)
      .maybeSingle(),
    board.workspace_id
      ? db
          .from('workspace_members')
          .select('id, role')
          .eq('workspace_id', board.workspace_id)
          .eq('user_id', userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const isWorkspaceAdmin = Boolean(
    isWorkspaceOwner || wsMember?.role === 'ADMIN' || wsMember?.role === 'OWNER',
  );
  const isWorkspaceMember = Boolean(
    isWorkspaceOwner || isWorkspaceAdmin || (wsMember && wsMember.role !== 'GUEST'),
  );
  const isBoardMember = Boolean(boardMember);
  const isGuest = !isWorkspaceOwner && !isWorkspaceAdmin && !isWorkspaceMember;
  const isPublicNonMember = !isBoardMember && !isWorkspaceMember;

  const rawBoardRole = boardMember?.role;
  const canManageBoard = Boolean(
    isWorkspaceOwner || isWorkspaceAdmin || (!isGuest && rawBoardRole === 'ADMIN'),
  );

  let boardRole: 'ADMIN' | 'EDITOR' | 'VIEWER' = 'VIEWER';
  if (canManageBoard) {
    boardRole = 'ADMIN';
  } else if (
    rawBoardRole === 'ADMIN' ||
    rawBoardRole === 'EDITOR' ||
    rawBoardRole === 'MEMBER'
  ) {
    boardRole = 'EDITOR';
  }

  const canRead = Boolean(
    isWorkspaceOwner ||
      isWorkspaceAdmin ||
      isBoardMember ||
      (isWorkspaceMember && board.visibility !== 'PRIVATE') ||
      board.visibility === 'PUBLIC',
  );

  const canEdit = Boolean(
    canManageBoard ||
      (isBoardMember && ['ADMIN', 'EDITOR', 'MEMBER'].includes(rawBoardRole || '')),
  );

  return {
    board: {
      id: board.id,
      name: board.name,
      description: board.description,
      workspace_id: board.workspace_id,
      visibility: board.visibility,
      is_archived: board.is_archived,
      workspace: workspaceObj || null,
    },
    isWorkspaceOwner,
    isWorkspaceAdmin,
    isWorkspaceMember,
    isBoardMember,
    isGuest,
    isPublicNonMember,
    boardRole,
    canRead,
    canEdit,
    canManageBoard,
  };
}

export async function assertBoardRead(db: SupabaseService, boardId: string, userId: string) {
  const { data: board, error } = await db.from('boards').select('id, visibility, workspace_id, workspace:workspaces(owner_id)').eq('id', boardId).maybeSingle();
  if (error || !board) throw new NotFoundException('Không tìm thấy bảng');
  if ((board.workspace as any)?.owner_id === userId || board.visibility === 'PUBLIC') return;
  const { data: member } = await db.from('board_members').select('id').eq('board_id', boardId).eq('user_id', userId).maybeSingle();
  if (member) return;
  if (board.workspace_id) {
    const { data: ws } = await db.from('workspace_members').select('role').eq('workspace_id', board.workspace_id).eq('user_id', userId).maybeSingle();
    if (ws && (ws.role === 'ADMIN' || ws.role === 'OWNER')) return;
    if (ws && ws.role !== 'GUEST' && board.visibility !== 'PRIVATE') return;
  }
  throw new ForbiddenException('Bạn không có quyền truy cập bảng này');
}

export async function assertBoardWritable(db: SupabaseService, boardId: string) {
  const { data: board, error } = await db.from('boards').select('id, is_archived').eq('id', boardId).maybeSingle();
  if (error || !board) throw new NotFoundException('Không tìm thấy bảng');
  if (board.is_archived) throw new ForbiddenException('Bảng đã lưu trữ. Hãy khôi phục bảng trước khi chỉnh sửa.');
}
