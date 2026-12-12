export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
export type BoardRole = 'ADMIN' | 'EDITOR' | 'VIEWER' | 'MEMBER';
export type EditorJoinMode = 'REQUEST' | 'AUTO_WORKSPACE';

export interface WorkspacePermissionContext {
  role?: WorkspaceRole | null;
  isOwner?: boolean;
}

export interface BoardPermissionContext {
  boardRole?: BoardRole | null;
  workspaceRole?: WorkspaceRole | null;
  isWorkspaceOwner?: boolean;
  isWorkspaceAdmin?: boolean;
  isWorkspaceMember?: boolean;
  isBoardMember?: boolean;
  isGuest?: boolean;
  isPublicNonMember?: boolean;
  canEdit?: boolean;
  canManageBoard?: boolean;
  canManageMembers?: boolean;
  canInviteMembers?: boolean;
  canDelete?: boolean;
  canChangeVisibility?: boolean;
  canComment?: boolean;
  canClaimEditor?: boolean;
  isArchived?: boolean;
  editor_join_mode?: EditorJoinMode;
}

// Workspace Permissions
export function canManageWorkspace(ctx?: WorkspacePermissionContext | null): boolean {
  if (!ctx) return false;
  return ctx.isOwner === true || ctx.role === 'OWNER' || ctx.role === 'ADMIN';
}

export function canCreateBoard(ctx?: WorkspacePermissionContext | null): boolean {
  if (!ctx) return false;
  return ctx.isOwner === true || ctx.role === 'OWNER' || ctx.role === 'ADMIN' || ctx.role === 'MEMBER';
}

export function isWorkspaceGuest(ctx?: WorkspacePermissionContext | null): boolean {
  if (!ctx) return false;
  return ctx.role === 'GUEST' && !ctx.isOwner;
}

export function canManageWorkspaceMembers(ctx?: WorkspacePermissionContext | null): boolean {
  if (!ctx) return false;
  return ctx.isOwner === true || ctx.role === 'OWNER' || ctx.role === 'ADMIN';
}

// Board Permissions
export function canManageBoard(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  if (ctx.canManageBoard !== undefined) return ctx.canManageBoard;
  if (ctx.canDelete !== undefined) return ctx.canDelete;
  return ctx.isWorkspaceOwner === true || ctx.isWorkspaceAdmin === true || ctx.workspaceRole === 'ADMIN' || ctx.boardRole === 'ADMIN';
}

export function canEditBoardContent(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  if (ctx.canEdit !== undefined) return ctx.canEdit;
  return (
    ctx.isWorkspaceOwner === true ||
    ctx.isWorkspaceAdmin === true ||
    ctx.workspaceRole === 'ADMIN' ||
    ctx.boardRole === 'ADMIN' ||
    ctx.boardRole === 'EDITOR' ||
    ctx.boardRole === 'MEMBER'
  );
}

export function canInviteBoardMember(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  if (ctx.isGuest === true) return false;
  if (ctx.canInviteMembers !== undefined) return ctx.canInviteMembers;
  return (
    ctx.isWorkspaceOwner === true ||
    ctx.isWorkspaceAdmin === true ||
    ctx.workspaceRole === 'ADMIN' ||
    ctx.boardRole === 'ADMIN' ||
    ctx.boardRole === 'EDITOR' ||
    ctx.boardRole === 'MEMBER'
  );
}

export function canManageBoardMembers(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  if (ctx.canManageMembers !== undefined) return ctx.canManageMembers;
  return ctx.isWorkspaceOwner === true || ctx.isWorkspaceAdmin === true || ctx.workspaceRole === 'ADMIN' || ctx.boardRole === 'ADMIN';
}

export function canViewShareModal(ctx?: BoardPermissionContext | null): boolean {
  return canManageBoardMembers(ctx) || canInviteBoardMember(ctx);
}

export function canAssignCard(ctx?: BoardPermissionContext | null): boolean {
  return canEditBoardContent(ctx);
}

export function canComment(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  if (ctx.isArchived) return false;
  if (ctx.canComment !== undefined) return Boolean(ctx.canComment);
  if (ctx.isPublicNonMember === true) return false;
  return true;
}

export function canViewBoardActivity(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isGuest && !ctx.isPublicNonMember;
}

export function canViewCardActivity(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isGuest && !ctx.isPublicNonMember;
}

export function canViewBoardAnalytics(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isGuest && !ctx.isPublicNonMember;
}

export function canUseAiTools(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isArchived && !ctx.isGuest && canEditBoardContent(ctx);
}

export function canImportExportBoard(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isArchived && !ctx.isGuest && canEditBoardContent(ctx);
}

export function canRunBoardAutomations(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isArchived && !ctx.isGuest && canEditBoardContent(ctx);
}

export function canToggleBoardFavorite(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isArchived && !ctx.isGuest && canEditBoardContent(ctx);
}

export function canViewLivePresence(ctx?: BoardPermissionContext | null): boolean {
  if (!ctx) return false;
  return !ctx.isPublicNonMember && (!ctx.isGuest || canEditBoardContent(ctx));
}

export function canClaimEditor(context: {
  editor_join_mode?: EditorJoinMode;
  boardRole?: string;
  isWorkspaceMember?: boolean;
  isGuest?: boolean;
}): boolean {
  return (
    context.boardRole === 'VIEWER' &&
    context.editor_join_mode === 'AUTO_WORKSPACE' &&
    context.isWorkspaceMember === true &&
    context.isGuest !== true
  );
}

export function canRequestEditor(context: {
  boardRole?: string;
  hasPendingEditorRequest?: boolean;
  isPublicNonMember?: boolean;
}): boolean {
  if (context.isPublicNonMember === true) return false;
  return context.boardRole === 'VIEWER' && !context.hasPendingEditorRequest;
}
