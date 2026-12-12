import { assertBoardRead, resolveBoardAccessContext } from '../../common/board-access';
import { Injectable, Logger, ForbiddenException, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import { CreateActivityDto } from './dto/create-activity.dto';

export interface ActivityTargetMeta {
  card_id?: string;
  card_title?: string;
  board_id?: string;
  board_name?: string;
  list_title?: string;
}

export interface ActivityLogItem {
  id: string;
  workspace_id: string;
  user_id: string;
  action: string;
  target_type: string;
  created_at: string;
  user?: {
    id: string;
    name: string;
    avatar?: string | null;
    email?: string;
  } | null;
  workspace?: {
    id: string;
    name: string;
  } | null;
  target_meta?: ActivityTargetMeta;
}

@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Enrich activity items with board and card metadata for direct navigation
   */
  private async enrichActivitiesWithMetadata(
    activities: ActivityLogItem[],
  ): Promise<ActivityLogItem[]> {
    if (!activities || activities.length === 0) return [];

    try {
      const cardIds: string[] = [];
      const boardIds: string[] = [];

      for (const act of activities) {
        if (act.target_type?.startsWith('card:')) {
          const cId = act.target_type.replace('card:', '').trim();
          if (cId && !cardIds.includes(cId)) cardIds.push(cId);
        } else if (act.target_type?.startsWith('board:')) {
          const bId = act.target_type.replace('board:', '').trim();
          if (bId && !boardIds.includes(bId)) boardIds.push(bId);
        }
      }

      const cardMap = new Map<string, any>();
      if (cardIds.length > 0) {
        const { data: cards } = await this.supabase
          .from('cards')
          .select('id, title, list:lists(id, title, board_id, board:boards(id, name))')
          .in('id', cardIds);

        if (cards) {
          for (const c of cards as any[]) {
            cardMap.set(c.id, c);
          }
        }
      }

      const boardMap = new Map<string, any>();
      if (boardIds.length > 0) {
        const { data: boards } = await this.supabase
          .from('boards')
          .select('id, name')
          .in('id', boardIds);

        if (boards) {
          for (const b of boards as any[]) {
            boardMap.set(b.id, b);
          }
        }
      }

      for (const act of activities) {
        if (act.target_type?.startsWith('card:')) {
          const cId = act.target_type.replace('card:', '').trim();
          const cardData = cardMap.get(cId);
          if (cardData) {
            act.target_meta = {
              card_id: cardData.id,
              card_title: cardData.title,
              list_title: cardData.list?.title,
              board_id: cardData.list?.board_id || cardData.list?.board?.id,
              board_name: cardData.list?.board?.name,
            };
          } else {
            act.target_meta = { card_id: cId };
          }
        } else if (act.target_type?.startsWith('board:')) {
          const bId = act.target_type.replace('board:', '').trim();
          const boardData = boardMap.get(bId);
          if (boardData) {
            act.target_meta = {
              board_id: boardData.id,
              board_name: boardData.name,
            };
          } else {
            act.target_meta = { board_id: bId };
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`Error enriching activities metadata: ${err.message}`);
    }

    return activities;
  }

  /**
   * Log an activity safely without throwing errors that could interrupt main flows
   */
  async logActivity(dto: {
    workspaceId: string;
    userId: string;
    action: string;
    targetType: string;
  }): Promise<void> {
    try {
      if (!dto.workspaceId || !dto.userId || !dto.action || !dto.targetType) {
        return;
      }

      await this.supabase.from('activity_logs').insert({
        workspace_id: dto.workspaceId,
        user_id: dto.userId,
        action: dto.action.slice(0, 100),
        target_type: dto.targetType.slice(0, 50),
      });
    } catch (err: any) {
      this.logger.warn(`Failed to log activity: ${err.message}`);
    }
  }

  /**
   * Get all activities related to a single Card
   */
  async getCardActivities(cardId: string, userId?: string, limit = 15, page = 1): Promise<ActivityLogItem[]> {
    if (userId) {
      const { data: card, error: cError } = await this.supabase
        .from('cards')
        .select('id, list_id, lists:lists(id, board_id, boards:boards(id))')
        .eq('id', cardId)
        .maybeSingle();

      if (cError || !card) {
        throw new NotFoundException('Không tìm thấy Thẻ');
      }

      const listData = card.lists as any;
      const boardId = listData?.board_id || listData?.boards?.id;
      if (!boardId) {
        throw new NotFoundException('Không tìm thấy Bảng chứa Thẻ này');
      }
      const access = await resolveBoardAccessContext(this.supabase, boardId, userId);
      if (access.isGuest || access.isPublicNonMember) {
        throw new ForbiddenException(
          'Khách (Guest) hoặc người dùng ngoài không có quyền xem lịch sử hoạt động của Thẻ này',
        );
      }
      if (!access.canRead) {
        throw new ForbiddenException('Bạn không có quyền truy cập lịch sử hoạt động của Thẻ này');
      }
    }

    const safeLimit = Math.min(Math.max(1, Number(limit) || 15), 50);
    const safePage = Math.max(1, Number(page) || 1);
    const from = (safePage - 1) * safeLimit;
    const to = from + safeLimit - 1;

    const { data, error } = await this.supabase
      .from('activity_logs')
      .select(`
        id,
        workspace_id,
        user_id,
        action,
        target_type,
        created_at,
        user:users (id, name, avatar)
      `)
      .eq('target_type', `card:${cardId}`)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      this.logger.error(`Error fetching card activities: ${error.message}`);
      return [];
    }

    const items = (data as unknown as ActivityLogItem[]) || [];
    return this.enrichActivitiesWithMetadata(items);
  }

  private isSensitiveBoardAdminActivity(item: ActivityLogItem): boolean {
    const rawAction = String(item?.action || '');
    const rawDetail = String((item as any)?.detail || '');
    const upper = rawAction.toUpperCase();
    const lower = rawAction.toLowerCase();

    if (
      rawDetail.includes('@') ||
      (item?.target_type?.startsWith('board:') && rawAction.includes('@')) ||
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(rawAction)
    ) {
      return true;
    }

    const sensitiveTokens = [
      'MEMBER_',
      'INVITE',
      'VISIBILITY',
      'EDITOR_REQUEST',
      'ROLE',
      'AUTOMATION',
      'CUSTOM_FIELD',
      'BOARD_UPDATED',
      'BOARD_ARCHIVED',
    ];
    if (sensitiveTokens.some((token) => upper.includes(token))) {
      return true;
    }

    if (item?.target_type?.startsWith('board:')) {
      const sensitiveVietnamesePhrases = [
        'thành viên',
        'lời mời',
        'vai trò',
        'quyền biên tập viên',
        'biên tập viên',
        'tự động hóa',
        'trường tùy chỉnh',
        'cập nhật thông tin bảng',
        'lưu trữ bảng',
        'khôi phục bảng',
        'quyền hiển thị',
      ];
      if (sensitiveVietnamesePhrases.some((phrase) => lower.includes(phrase))) {
        return true;
      }
    }

    return false;
  }

  private async verifyBoardActivityAccess(boardId: string, userId: string): Promise<{ canEdit: boolean }> {
    const access = await resolveBoardAccessContext(this.supabase, boardId, userId);

    // Chỉ thành viên chính thức Workspace có quyền đọc bảng mới được xem lịch sử hoạt động Bảng
    if (access.isGuest || access.isPublicNonMember) {
      throw new ForbiddenException(
        'Khách (Guest) hoặc người dùng ngoài không có quyền xem lịch sử hoạt động của Bảng này',
      );
    }

    if (!access.canRead) {
      throw new ForbiddenException('Bảng này ở chế độ Riêng tư (Private), bạn không có quyền truy cập');
    }

    return { canEdit: access.canEdit };
  }

  /**
   * Get all activities for a Board, including the board itself AND all cards in that board
   */
  async getBoardActivities(boardId: string, userId?: string, limit = 15, page = 1): Promise<ActivityLogItem[]> {
    try {
      let canEdit = true;
      if (userId) {
        const access = await this.verifyBoardActivityAccess(boardId, userId);
        canEdit = access.canEdit;
      }

      const safeLimit = Math.min(Math.max(1, Number(limit) || 15), 50);
      const safePage = Math.max(1, Number(page) || 1);
      const from = (safePage - 1) * safeLimit;
      const to = from + safeLimit - 1;

      // 1. Fetch all card IDs for this board
      const { data: lists } = await this.supabase
        .from('lists')
        .select('id, cards (id)')
        .eq('board_id', boardId);

      const targetTypes: string[] = [`board:${boardId}`];
      if (lists) {
        for (const list of lists) {
          if (Array.isArray((list as any).cards)) {
            for (const card of (list as any).cards) {
              if (card?.id) {
                targetTypes.push(`card:${card.id}`);
              }
            }
          }
        }
      }

      // 2. Query activities with these target types
      const queryFrom = canEdit ? from : 0;
      const queryTo = canEdit ? to : Math.min(to + 100, 299);

      const { data, error } = await this.supabase
        .from('activity_logs')
        .select(`
          id,
          workspace_id,
          user_id,
          action,
          target_type,
          created_at,
          user:users (id, name, avatar)
        `)
        .in('target_type', targetTypes)
        .order('created_at', { ascending: false })
        .range(queryFrom, queryTo);

      if (error) {
        this.logger.error(`Error fetching board activities: ${error.message}`);
        return [];
      }

      let items = (data as unknown as ActivityLogItem[]) || [];
      if (!canEdit) {
        items = items
          .filter((item) => !this.isSensitiveBoardAdminActivity(item))
          .slice(from, to + 1);
      }

      return this.enrichActivitiesWithMetadata(items);
    } catch (err: any) {
      if (err instanceof ForbiddenException || err instanceof NotFoundException) {
        throw err;
      }
      this.logger.error(`Exception fetching board activities: ${err.message}`);
      return [];
    }
  }

  /**
   * Get all activities in a Workspace (includes workspace actions, board actions, and card actions)
   */
  async getWorkspaceActivities(workspaceId: string, userId?: string, limit = 15, page = 1): Promise<ActivityLogItem[]> {
    if (userId) {
      const { data: ws, error: wsError } = await this.supabase
        .from('workspaces')
        .select('id, owner_id')
        .eq('id', workspaceId)
        .maybeSingle();

      if (wsError || !ws) {
        throw new NotFoundException('Không tìm thấy Không gian làm việc');
      }

      if (ws.owner_id !== userId) {
        const { data: member } = await this.supabase
          .from('workspace_members')
          .select('id, role')
          .eq('workspace_id', workspaceId)
          .eq('user_id', userId)
          .maybeSingle();

        if (!member || member.role === 'GUEST') {
          throw new ForbiddenException('Khách (Guest) hoặc người dùng ngoài không có quyền truy cập hoạt động của Không gian làm việc này');
        }
      }
    }

    const { data: candidateBoards } = await this.supabase.from('boards').select('id').eq('workspace_id', workspaceId);
    const allowedTargets: string[] = [];
    for (const candidate of candidateBoards || []) {
      try {
        await assertBoardRead(this.supabase, candidate.id, userId!);
        allowedTargets.push(`board:${candidate.id}`);
        const { data: lists } = await this.supabase.from('lists').select('cards(id)').eq('board_id', candidate.id);
        for (const list of lists || []) for (const card of (list as any).cards || []) allowedTargets.push(`card:${card.id}`);
      } catch (error) { if (!(error instanceof ForbiddenException)) throw error; }
    }
    allowedTargets.push(`workspace:${workspaceId}`);
    const safeLimit = Math.min(Math.max(1, Number(limit) || 15), 50);
    const safePage = Math.max(1, Number(page) || 1);
    const from = (safePage - 1) * safeLimit;
    const to = from + safeLimit - 1;

    const { data, error } = await this.supabase
      .from('activity_logs')
      .select(`
        id,
        workspace_id,
        user_id,
        action,
        target_type,
        created_at,
        user:users (id, name, avatar)
      `)
      .eq('workspace_id', workspaceId)
      .in('target_type', allowedTargets)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      this.logger.error(`Error fetching workspace activities: ${error.message}`);
      return [];
    }

    const items = (data as unknown as ActivityLogItem[]) || [];
    return this.enrichActivitiesWithMetadata(items);
  }

  /**
   * Get all personal activities performed by the current user across all workspaces/boards/cards
   */
  async getMyActivities(userId: string, limit = 15, page = 1): Promise<ActivityLogItem[]> {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 15), 50);
    const safePage = Math.max(1, Number(page) || 1);
    const from = (safePage - 1) * safeLimit;
    const to = from + safeLimit - 1;
    const queryTo = Math.min(to + 100, 299);

    const { data, error } = await this.supabase
      .from('activity_logs')
      .select(`
        id,
        workspace_id,
        user_id,
        action,
        target_type,
        created_at,
        user:users (id, name, avatar),
        workspace:workspaces (id, name)
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(0, queryTo);

    if (error) {
      this.logger.error(`Error fetching personal activities: ${error.message}`);
      return [];
    }

    const rawItems = (data as unknown as ActivityLogItem[]) || [];
    if (rawItems.length === 0) {
      return [];
    }

    // Kiểm tra quyền truy cập hiện tại của user đối với các workspace & board xuất hiện trong items
    const workspaceIdSet = new Set<string>();
    const cardIds: string[] = [];
    const directBoardIds = new Set<string>();

    for (const item of rawItems) {
      if (item.workspace_id) workspaceIdSet.add(item.workspace_id);
      if (item.target_type?.startsWith('workspace:')) {
        const wId = item.target_type.replace('workspace:', '').trim();
        if (wId) workspaceIdSet.add(wId);
      } else if (item.target_type?.startsWith('board:')) {
        const bId = item.target_type.replace('board:', '').trim();
        if (bId) directBoardIds.add(bId);
      } else if (item.target_type?.startsWith('card:')) {
        const cId = item.target_type.replace('card:', '').trim();
        if (cId && !cardIds.includes(cId)) cardIds.push(cId);
      }
    }

    const cardToBoardId = new Map<string, string>();
    const allBoardIdSet = new Set<string>(directBoardIds);

    if (cardIds.length > 0) {
      const { data: cards } = await this.supabase
        .from('cards')
        .select('id, list:lists(board_id)')
        .in('id', cardIds);

      for (const c of (cards as any[]) || []) {
        const bId = c.list?.board_id;
        if (bId) {
          cardToBoardId.set(c.id, bId);
          allBoardIdSet.add(bId);
        }
      }
    }

    const allBoardIds = Array.from(allBoardIdSet);
    const boardRecords = new Map<string, { id: string; visibility: string; workspace_id: string | null }>();
    const boardMemberSet = new Set<string>();

    if (allBoardIds.length > 0) {
      const [{ data: boards }, { data: boardMembers }] = await Promise.all([
        this.supabase
          .from('boards')
          .select('id, visibility, workspace_id')
          .in('id', allBoardIds),
        this.supabase
          .from('board_members')
          .select('board_id')
          .eq('user_id', userId)
          .in('board_id', allBoardIds),
      ]);

      for (const b of (boards as any[]) || []) {
        boardRecords.set(b.id, b);
        if (b.workspace_id) workspaceIdSet.add(b.workspace_id);
      }
      for (const bm of (boardMembers as any[]) || []) {
        if (bm.board_id) boardMemberSet.add(bm.board_id);
      }
    }

    const allWorkspaceIds = Array.from(workspaceIdSet);
    const regularWorkspaceSet = new Set<string>();
    const adminWorkspaceSet = new Set<string>();

    if (allWorkspaceIds.length > 0) {
      const [{ data: ownedWorkspaces }, { data: wsMembers }] = await Promise.all([
        this.supabase
          .from('workspaces')
          .select('id, owner_id')
          .in('id', allWorkspaceIds)
          .eq('owner_id', userId),
        this.supabase
          .from('workspace_members')
          .select('workspace_id, role')
          .eq('user_id', userId)
          .in('workspace_id', allWorkspaceIds),
      ]);

      for (const w of (ownedWorkspaces as any[]) || []) {
        regularWorkspaceSet.add(w.id);
        adminWorkspaceSet.add(w.id);
      }
      for (const wm of (wsMembers as any[]) || []) {
        if (wm.role === 'OWNER' || wm.role === 'ADMIN') {
          regularWorkspaceSet.add(wm.workspace_id);
          adminWorkspaceSet.add(wm.workspace_id);
        } else if (wm.role && wm.role !== 'GUEST') {
          regularWorkspaceSet.add(wm.workspace_id);
        }
      }
    }

    const canReadBoardId = (boardId: string): boolean => {
      const b = boardRecords.get(boardId);
      if (!b) return false;
      if (b.workspace_id && adminWorkspaceSet.has(b.workspace_id)) return true;
      if (boardMemberSet.has(b.id)) return true;
      if (b.visibility === 'PUBLIC') return true;
      if (b.workspace_id && regularWorkspaceSet.has(b.workspace_id) && b.visibility !== 'PRIVATE') {
        return true;
      }
      return false;
    };

    const filteredItems: ActivityLogItem[] = [];
    for (const item of rawItems) {
      const hasWorkspaceAccess = Boolean(
        item.workspace_id && regularWorkspaceSet.has(item.workspace_id),
      );

      if (item.target_type?.startsWith('card:')) {
        const cId = item.target_type.replace('card:', '').trim();
        const bId = cardToBoardId.get(cId);
        if (bId) {
          if (!canReadBoardId(bId)) continue;
        } else if (!hasWorkspaceAccess) {
          continue;
        }
      } else if (item.target_type?.startsWith('board:')) {
        const bId = item.target_type.replace('board:', '').trim();
        if (boardRecords.has(bId)) {
          if (!canReadBoardId(bId)) continue;
        } else if (!hasWorkspaceAccess) {
          continue;
        }
      } else if (item.target_type?.startsWith('workspace:')) {
        const wId = item.target_type.replace('workspace:', '').trim() || item.workspace_id;
        if (!wId || !regularWorkspaceSet.has(wId)) continue;
      } else if (item.workspace_id && !hasWorkspaceAccess) {
        continue;
      }

      if (!hasWorkspaceAccess) {
        item.workspace = null;
      }

      filteredItems.push(item);
    }

    const pagedItems = filteredItems.slice(from, to + 1);
    return this.enrichActivitiesWithMetadata(pagedItems);
  }
}
